# Preparação da publicação e backup remoto

## Situação em 9 de novembro de 2026

- Conta autorizada: **EcoSistema**, `c2556f5457f42fc5264fb5f1cb5ce211`.
- Autenticação verificada pelo Wrangler.
- D1 criado nessa conta: `museu-unicap`, ID `638ca95c-db27-4fa2-ad7a-0a544cbc5495`.
- Sete migrações aplicadas. A base de produção é nova; usuários, vendas e demais dados locais não foram copiados automaticamente.
- SQL do D1 remoto exportado e reconstruído localmente: integridade e vínculos verificados, 21 tabelas e nenhuma foto referenciada. Arquivos em `.backups/remote-d1/`.
- Time Travel consultado com sucesso; não foi executada restauração sobre o banco remoto.
- Compilação aprovada e simulação do pacote de publicação concluída, sem disponibilizar o site.
- **R2 não habilitado**: a API retornou código 10042. Buckets e envio do backup criptografado ainda não puderam ser concluídos.
- Quatro testes focados em criptografia, validação de arquivos/SQL, recuperação isolada e proteção da publicação passaram. A interface e o código comercial não foram alterados.

## Configurações separadas

`wrangler.jsonc` permanece voltado ao desenvolvimento local existente. Produção usa `wrangler.production.jsonc` e os comandos `npm run cf:prod -- ...`, que fixam a conta EcoSistema. `npm run db:remote` e `npm run deploy` agora usam essa configuração; não publicam mais acidentalmente na conta anterior. Os pagamentos continuam explicitamente desativados.

Nenhum Worker foi publicado nesta preparação. Simulação não cria URL pública e não comprova que os buckets existem.

## Habilitar R2 e preparar buckets

O responsável precisa habilitar R2 em [EcoSistema / R2](https://dash.cloudflare.com/c2556f5457f42fc5264fb5f1cb5ce211/r2). A ativação é uma assinatura do produto e pode exigir forma de pagamento. Há franquia gratuita; uso excedente pode gerar cobrança. Não foi ativado plano pago ou assinatura pelo agente.

Após habilitar, liste os buckets antes de criar:

```powershell
npm run cf:prod -- r2 bucket list
```

Se ainda não existirem, criar os buckets **privados**:

```powershell
npm run cf:prod -- r2 bucket create museu-unicap-arquivos
npm run cf:prod -- r2 bucket create museu-unicap-backups
```

Não habilitar acesso público ou domínio `r2.dev` no bucket de backups. O bucket de arquivos é acessado pelo Worker conforme as permissões da aplicação.

## Criar e conferir o backup remoto

Use Node.js 24.10 ou mais recente para a rotina remota.

```powershell
npm run backup:remote
```

A rotina exporta o SQL do D1 remoto e baixa cada foto referenciada por `products.image_key` nesse snapshot. Se faltar uma foto, a rotina falha. Arquivos órfãos do R2, código-fonte, segredos de configuração e conteúdo de outros produtos Cloudflare não estão no escopo. Faça a cópia em uma janela sem alterações de catálogo; a exportação D1 também pode indisponibilizar consultas brevemente.

O pacote é comprimido e cifrado com AES-256-GCM. A chave de 32 bytes é criada em `.backup-secrets/remote-backup.key` e não é enviada ao R2. Ela precisa ser guardada separadamente: sem a chave, o pacote não pode ser recuperado. A pasta é ignorada pelo Git, assim como `.backups` e `.production-secrets.json`. As cópias SQL e imagens intermediárias locais não são criptografadas e devem permanecer sob acesso restrito.

O arquivo cifrado vai para `museu-unicap-backups`, prefixo `museum/`. Depois do envio, é baixado novamente, comparado por SHA-256, decifrado e conferido. Só então é gravado `verification.json` com `verified: true`. Não considerar cópia concluída se o comando terminar com erro. Não há rotina automática de agendamento ou remoção: retenção e monitoramento de uso precisam ser definidos antes de agendar cópias. Há limites locais de tamanho; a rotina aborta em vez de omitir arquivos.

Para conferir um pacote baixado/local, mantendo a chave original:

```powershell
npm run backup:remote:verify -- ".backups/remote/NOME-DA-PASTA/backup.enc"
```

A recuperação gera SQLite e imagens em uma pasta nova de `.backups/remote-restores/`, sem restaurar por cima do D1 remoto. A cópia de SQLite tem sessões e tentativas de login removidas. As fotos são extraídas com nomes locais seguros e mapeadas ao nome original e ao tipo de imagem em `verification.json`. Uma restauração real do D1 e R2 remotos exige procedimento próprio, conferência das operações posteriores ao backup e autorização específica; esta rotina não troca dados de produção.

Time Travel é proteção adicional: o prazo documentado é de sete dias no plano gratuito e trinta no plano pago. Não substitui cópia externa independente da conta. Nesta entrega foi consultado o marcador do banco, sem restauração remota. Fontes: [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) e [R2](https://developers.cloudflare.com/r2/get-started/).

## Preparar o acesso administrativo

O cadastro recomendado é pelo terminal local, sem mostrar a senha:

```powershell
npm run setup:production
```

O comando pede e-mail e duas entradas de senha com digitação oculta, valida o acesso e cria `.production-secrets.json` sem sobrescrever um arquivo existente. No Windows, restringe as permissões do arquivo ao usuário atual. Não informe senha como argumento de comando nem envie o conteúdo pelo chat. Guarde a senha no seu gerenciador de senhas.

Como alternativa manual, copiar `.production-secrets.example.json` para `.production-secrets.json` e preencher somente:

- `ADMIN_EMAIL`: e-mail do administrador escolhido pela instituição.
- `ADMIN_PASSWORD`: senha de produção, sem tamanho mínimo e não vazia.

Não usar a senha local. Não enviar senha ou tokens pelo chat nem versionar o arquivo. O comando de publicação rejeita arquivo ausente, campos vazios, conta incorreta, banco marcador, segredos extras e ativação prematura de pagamentos. A credencial é enviada junto com a versão pelo parâmetro de arquivo de segredos do Wrangler, não como argumento com o valor da senha. Serve ao primeiro login; depois, os acessos são gerenciados pela aplicação.

## Publicar somente quando a preparação estiver concluída

Simulação, sem publicar:

```powershell
npm run prepare:publish
```

Depois de ativar R2, conferir os buckets, verificar o backup e preparar a credencial institucional, a publicação efetiva será uma etapa separada:

```powershell
npm run deploy
```

O script usa a conta EcoSistema e inclui o arquivo privado de segredos. A URL retornada pelo Wrangler deverá ser registrada e conferida: loja, login, permissões, fotos e operações essenciais. Não cadastrar pagamentos reais nem dados operacionais antes dessa conferência. A autenticação no provedor Mercado Pago, políticas institucionais, integração fiscal, retenção e recuperação independente continuam sendo etapas próprias.


## Atualização: R2 habilitado e backup confirmado

Em 9 de novembro de 2026, o responsável habilitou R2 na conta EcoSistema. Foram criados `museu-unicap-arquivos` e `museu-unicap-backups` em armazenamento Standard. O pacote remoto foi enviado ao bucket de backups, baixado novamente, comparado por hash e decifrado com sucesso. Também foi executada a recuperação isolada do pacote baixado. O primeiro snapshot contém a base de produção inicial, sem fotos referenciadas. A chave `.backup-secrets/remote-backup.key` deve ser guardada separadamente; não a publique nem a envie pelo chat.

O bloqueio de R2 descrito no estado inicial acima foi resolvido. Falta preencher o acesso administrativo exclusivo em `.production-secrets.json` e realizar a publicação efetiva em uma etapa autorizada. Nenhum Worker foi publicado. Pagamentos reais permanecem desativados.


Atualização do cadastro: conforme solicitado, o cadastro e o primeiro login do administrador de produção aceitam senha não vazia sem tamanho mínimo. A confirmação continua obrigatória e a digitação permanece oculta.


## Publicação efetivada

Em 9 de novembro de 2026, o responsável cadastrou o acesso localmente e autorizou a publicação. A versão `9d3654f8-6b0b-493b-b16e-f97e212f8737` está ativa em https://museu-unicap.museu-unicap-ecossistema.workers.dev. O cadastro inicial administrativo foi validado no D1 de produção pelo login e as credenciais não foram exibidas. HTTPS e APIs passaram na conferência, incluindo bloqueio sem login e acesso autenticado aos indicadores e ao financeiro. A sessão de teste foi encerrada. A breve espera inicial do HTTPS foi resolvida, sem reduzir a verificação TLS. Os pagamentos seguem desativados. O estado pendente descrito nas seções históricas acima foi superado.
