# Backup e recuperação local

A cópia e a restauração isolada foram verificadas em 9 de novembro de 2026. A base em uso foi preservada. Este procedimento cobre o ambiente deste computador; não cria backup dos recursos da conta Cloudflare.

## Criar uma cópia

No terminal da pasta do projeto, execute:

```powershell
npm run backup:local
```

O comando informa a pasta criada em `.backups/snapshots/`. Cada execução cria uma pasta nova. O manifesto só é gravado depois de concluir os arquivos. Se houver movimento nos dados durante a cópia, o procedimento recusa a cópia incompleta; feche a operação local e repita. Não há exclusão automática das cópias anteriores.

A cópia inclui bancos SQLite usados pelo D1 local, metadados do R2 local e seus arquivos. A API de backup do SQLite inclui os dados confirmados que ainda estejam no WAL; arquivos temporários WAL/SHM não são copiados diretamente. O manifesto registra hashes SHA-256 dos arquivos, estrutura e contagem de linhas das tabelas.

Não são copiados `.dev.vars`, tokens do Wrangler, código-fonte, dependências nem recursos remotos. Guarde separadamente o código e as configurações necessários. A cópia contém dados privados, inclusive usuários, hashes de senha e arquivos; mantenha acesso restrito. `.backups` é ignorada pelo Git, não é servida pelo site e não deve ser compartilhada em repositório público. Não há criptografia, cópia externa ou envio automático para a nuvem nesta entrega.

## Conferir a recuperação

Use a pasta exata informada ao criar a cópia:

```powershell
npm run backup:verify -- ".backups/snapshots/NOME-DA-PASTA"
```

O comando valida manifesto e arquivos, copia para uma pasta nova em `.backups/restores/`, compara estrutura e contagens, verifica integridade e chaves estrangeiras e gera `verification.json`. Sessões e tentativas de login são removidas **somente da cópia restaurada**; os usuários e seus hashes de senha permanecem. A restauração não troca nem apaga a base em uso.

Nenhum comando aceita restaurar por cima de uma base existente. Cópias incompletas, adulteradas ou caminhos fora de `.backups` são rejeitados. Hashes detectam mudanças acidentais, mas não equivalem a uma assinatura independente se alguém puder alterar também o manifesto. Use somente cópias de origem conhecida.

## Conferência com a aplicação

Para uma conferência adicional, use a mesma versão do projeto e do Wrangler da criação da cópia. O formato dos arquivos locais é específico do ambiente de desenvolvimento. Após `backup:verify`, a pasta de restauração é informada no terminal. Uma prévia isolada pode ser iniciada na porta 8788:

```powershell
node scripts/cloudflare.mjs dev --persist-to ".backups/restores/NOME-DA-PASTA/state" --port 8788 --inspector-port 9231 --ip 127.0.0.1
```

Use o endereço local `http://127.0.0.1:8788`. A base original permanece em `.wrangler/state`, normalmente na porta 8787. Para encerrar a prévia isolada, pressione Ctrl+C no terminal correspondente. Nunca aponte `--persist-to` para uma pasta de cópia original em `snapshots`.

Na conferência desta entrega, a aplicação recuperada respondeu com sucesso à verificação de funcionamento e às consultas públicas de produtos e atividades. O R2 atual não possui fotos; a preservação de arquivos binários foi verificada com um arquivo de teste isolado. Revalidar fotos reais na homologação operacional. A cópia real teve três bancos locais verificados, com estrutura e contagens preservadas.

## Limites antes da produção

Ainda falta definir retenção, armazenamento externo protegido, responsáveis e procedimento de recuperação da conta Cloudflare, incluindo D1 remoto e objetos R2 remotos. Arquivo salvo neste computador não protege contra perda do computador. A retomada operacional exige conferir integrações, reservas e pagamentos ocorridos depois da data da cópia; não reutilizar automaticamente uma cópia antiga como verdade financeira atual.

As verificações automatizadas deste módulo usam duas situações: preservação/restauração sem tocar a origem e rejeição de arquivos adulterados ou manifesto inválido. Não foi necessário alterar a interface ou repetir os testes comerciais sem mudanças.
