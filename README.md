# Ecossistema Comercial do Museu Unicap

Sistema comercial omnichannel e torre de controle analítica previstos no documento Ecossistema Museu Unicap.docx.

## Decisões confirmadas

- Cloudflare Workers para backend e integrações.
- Cloudflare D1 para dados relacionais.
- Cloudflare R2 para arquivos.
- Todo o escopo do Word será desenvolvido em entregas incrementais.

## Primeira versão

### Equipe e caixa

A migração `0003_team_and_cash.sql` adiciona contas individuais e revoga as sessões antigas. O primeiro login válido com `ADMIN_EMAIL` e `ADMIN_PASSWORD`, quando ainda não existe usuário, cria o administrador inicial. Depois disso, os acessos são consultados no D1; alterar os secrets não altera a senha de uma conta existente. O administrador cadastra a equipe em Usuários. Cada usuário pode alterar a própria senha pelo botão com seu nome no cabeçalho.

- Administrador: usuários e todas as operações da gestão.
- Gestor: catálogo, estoque, atendimento, caixas e cancelamentos; sem administração de usuários.
- Atendente: seus próprios caixas e vendas, catálogo para atendimento; sem custos internos, estoque administrativo ou cancelamentos.

As senhas usam PBKDF2 SHA256 com salt individual. Mudanças de perfil, senha ou situação revogam as sessões do usuário. O último administrador ativo não pode ser desativado ou rebaixado pela aplicação.

O caixa é individual por operador. Uma venda exige caixa aberto e fica vinculada a ele. O saldo esperado em dinheiro é o fundo inicial mais vendas em dinheiro e suprimentos, menos sangrias. Pix e cartões externos aparecem em totais separados. O fechamento registra valor esperado, dinheiro contado, diferença, justificativa e resumo por meio de pagamento. O fechamento não pode ser editado ou reaberto. Cancelamentos de vendas vinculadas a caixas fechados são bloqueados; devoluções posteriores e sua conciliação serão uma entrega específica.

No ambiente local foi registrada uma abertura e um fechamento de homologação com saldo zero, identificados na observação do caixa. As verificações automatizadas usam bancos isolados em memória.

O botão Explorar o museu agora aproxima a câmera através da entrada e enquadra a escultura com rotação. Há controles de retorno, pausa e acesso à loja, respeitando movimento reduzido e navegação de histórico.

### Importação e relatórios

Administradores e gestores podem importar o catálogo em **Excel .xlsx ou CSV**, com modelos disponíveis na própria tela. Cada arquivo aceita até 200 produtos e 2 MB. Use códigos como texto para preservar zeros iniciais, valores em reais, e a primeira aba do Excel sem fórmulas. O CSV deve usar UTF-8.

A prévia mostra erros por linha e distingue produtos novos de atualizações pelo código. A confirmação grava todas as linhas em uma única transação, com validade de 30 minutos e proteção contra repetição e alterações concorrentes. Atualizações preservam fotos e saldo de estoque; estoque inicial vale somente para produtos novos. Os demais campos cadastrais são substituídos pelos valores importados, inclusive descrição vazia.

Relatórios exportam Excel e CSV: vendas, itens vendidos, catálogo e estoque atual, caixas, movimentações de estoque, sangrias e suprimentos e solicitações comerciais. Os períodos incluem os dias inicial e final no horário de Fortaleza. Estoque é uma fotografia atual, sem filtro de período. Cada consulta aceita até 10 mil linhas e solicita reduzir o período se exceder. Os arquivos mantêm valores numéricos no Excel, e o CSV neutraliza textos que poderiam ser interpretados como fórmulas. O acesso é restrito a administradores e gestores.

A migração `0004_catalog_imports.sql` adiciona as prévias de importação. Execute `npm run db:local` ao atualizar o ambiente local. O leitor de Excel é carregado apenas ao usar uma operação com XLSX.

Em 6 de novembro de 2026, a entrada pública foi refeita como pavilhão procedural com Three.js e câmera por rolagem. O módulo 3D é carregado separadamente e tem fallback estático. A loja fica em `/loja` e a equipe em `/gestao`.

O catálogo público mostra somente produtos ativos e suas informações comerciais; custos e dados internos continuam restritos. A seleção de produtos é salva na sessão do navegador. Orçamentos e interesses de compra são persistidos em `commercial_requests` pela migração `0002` e consultados na seção Solicitações da gestão. Não há envio automático de e-mail, cobrança, reserva de estoque ou confirmação automática de compra nesses formulários. O checkout online está preparado em módulo separado, aguardando configuração e homologação da conta recebedora.

O pacote Three.js é carregado apenas na página que contém a cena arquitetônica. A loja e os formulários funcionam sem esperar o carregamento da cena. Redução de movimento, fallback WebGL, pausa por visibilidade e descarte dos recursos da cena estão implementados.

A base usa TypeScript, interface web com Vite e API nativa de Workers. A interface responsiva atende computador e tablet, sem instalar aplicativos no dispositivo do atendente.

Funcionalidades implementadas:

- Login administrativo com sessão de oito horas em cookie HttpOnly, proteção de origem e limitação de tentativas.
- Painel com vendas do dia, ticket médio e alertas de estoque no horário de Fortaleza.
- Cadastro e edição de produtos, categorias, códigos, preços, custos e estoque mínimo.
- Foto opcional no cadastro e na edição de produto, com prévia antes de salvar. PNG, JPEG e WebP de até 5 MB, armazenados no R2. Produtos podem ser criados inativos.
- Entradas e ajustes de estoque com motivo e responsável.
- PDV com carrinho, conferência de pagamento externo e baixa de estoque.
- Histórico, detalhamento e cancelamento integral com confirmação de devolução dos itens.
- Proteção contra repetição da mesma venda e estoque negativo, inclusive no banco.
- Importação de catálogo com modelos, prévia, validação e confirmação atômica.
- Sete relatórios com filtros e exportação em Excel e CSV.
- Registro de auditoria e limpeza agendada de sessões expiradas.

O pagamento nesta versão é registrado manualmente após conferência pela equipe. O cancelamento não executa estorno no banco ou na maquininha. O detalhamento da venda é um registro interno e não substitui documento fiscal.

## Executar no computador

Requisito: Node.js 22.16 ou mais recente. Recomendado: Node.js 24 LTS.

```powershell
npm install
npm run setup:local
npm run db:local
npm run dev
```

Abra http://127.0.0.1:8787. O arquivo local `.dev.vars` contém e-mail e senha gerados pelo setup; ele é ignorado pelo Git. O setup preserva credenciais existentes. Consulte o arquivo no editor para obter seu acesso.

Para atualizar a interface durante o desenvolvimento, mantenha o Worker em execução e use `npm run dev:ui` em outro terminal. O Vite encaminha `/api` para o Worker local. A URL do Vite é impressa no terminal.

## Verificação necessária

```powershell
npm run build
npm test
```

Vinte e dois cenários verificam acesso e origem, catálogo e solicitações públicas, idempotência e cancelamento, disputa pelo último estoque com rollback completo, alterações de preço e ajustes inválidos, permissões e revogação de sessões, fechamento de caixa, reserva online concorrente, confirmação assinada e idempotente de pagamentos, expiração e resposta incerta do provedor, fidelidade e segurança do CSV, importação atômica e relatórios com limites de período no horário de Fortaleza. Os testes exercitam a API com SQLite em memória e não acessam produção; a implantação também precisa de uma conferência básica no runtime real do Workers. A importação de um Excel real e os downloads Excel/CSV foram conferidos pela interface local, com remoção posterior do produto temporário.

## Publicar na conta Cloudflare

A produção foi preparada para a conta **EcoSistema** (`c2556f5457f42fc5264fb5f1cb5ce211`) em `wrangler.production.jsonc`. O banco D1 já foi criado e recebeu as sete migrações. O R2 já foi habilitado pelo responsável e os buckets privados de arquivos e backups foram criados. Site publicado e verificado: https://museu-unicap.museu-unicap-ecossistema.workers.dev.

Use `npm run cf:prod -- ...` para operar nessa conta. `npm run db:remote` também aponta para produção; o ambiente local continua separado. `npm run prepare:publish` compila e simula o pacote sem publicar. A publicação efetiva por `npm run deploy` exige o arquivo privado `.production-secrets.json`, baseado no exemplo, e recursos R2 existentes. Não envie senhas pelo chat.

A rotina `npm run backup:remote` foi preparada para exportar SQL, copiar as fotos referenciadas no catálogo e enviar um pacote criptografado a um bucket privado separado, com conferência após download. O primeiro pacote já foi enviado ao R2, baixado e validado; a recuperação isolada do pacote foi conferida. A chave local deve ser guardada separadamente e não é enviada à nuvem. A exportação D1 real foi conferida em restauração local; nenhuma restauração foi executada sobre o banco remoto.

O [guia de publicação e backup remoto](docs/PUBLICACAO_CLOUDFLARE.md) registra o estado real, comandos, proteção das credenciais e limitações. Quatro testes novos passaram; a compilação e a simulação de publicação também passaram. Não houve mudança na interface ou no fluxo comercial.

## Planejamento

O [plano de desenvolvimento](docs/PLANO_DE_DESENVOLVIMENTO.md) contém módulos, dependências, critérios de conclusão, regras críticas, modelagem e decisões institucionais necessárias.

## Estado atual

Fluxos comerciais implementados e compiláveis. Conta EcoSistema autenticada e D1 criado/migrado. Publicação aguarda habilitação do R2, buckets, backup enviado/conferido e credenciais administrativas exclusivas. Produção publicada e verificada em https://museu-unicap.museu-unicap-ecossistema.workers.dev.

Importação de catálogo e exportações implementadas localmente. Checkout e integração inicial com Mercado Pago preparados, ainda sem credenciais ou homologação externa. Em seguida avançam serviços e ingressos, fiscal e canais, e Power BI, conforme o plano.

Ainda dependem de conclusão/homologação: ativação de pagamentos reais, conciliação financeira e estornos pela aplicação, entrega por transportadora, documento fiscal, serviços e ingressos, integrações institucionais, BI e backup automatizado com restauração homologada. Esta versão é para validação local; a liberação operacional depende das etapas correspondentes.

## Checkout online (preparado, não ativado)

A loja mantém o visual e acrescenta resumo, nome/e-mail, confirmação de retirada no museu e encaminhamento ao Checkout Pro do Mercado Pago. Esta é a opção técnica inicial; nenhuma conta foi aberta ou contratada. O pagamento fica desativado quando faltam configurações. Taxas do provedor são independentes da hospedagem Cloudflare e devem ser avaliadas pela instituição.

A migração `0005_online_orders.sql` cria pedidos e reservas no mesmo saldo disponível do PDV. Preços e custos vêm do servidor; preço alterado exige atualizar a seleção. A reserva de 30 minutos é atômica e devolvida uma única vez na expiração. O agendamento verifica expirações a cada cinco minutos; consultas ao checkout e à gestão também as processam. A preferência e o vencimento do pagamento recebem o mesmo prazo, sujeito à homologação dos meios habilitados no provedor.

O botão Meu pedido usa um acesso aleatório guardado somente na sessão do navegador, com hash no banco. O código do pedido isoladamente não permite consultar dados. Trocar de navegador ou encerrar a sessão pode exigir atendimento da equipe. O retorno do provedor nunca confirma pagamento. A confirmação verifica HMAC da notificação e consulta o pagamento na API oficial; conta recebedora, ambiente, moeda e valor precisam corresponder. Eventos verificados são persistidos. Repetições não fazem nova baixa. Pagamentos após liberação, divergência de valor, múltiplos pagamentos, estornos e contestações vão para conferência e bloqueiam entrega automática. Estorno não repõe estoque automaticamente, pois o produto pode já ter sido retirado.

Pedidos online têm tela própria na gestão para administradores/gestores e registro de retirada somente após pagamento confirmado. Há relatórios separados de pedidos e reservas online. O painel de vendas/caixa e seu relatório continuam referentes ao canal presencial: não some pedidos pendentes nem registros de teste como receita. Os valores online são brutos, sem tarifas. As reservas online complementam o histórico de movimentações presencial.

Para configurar depois da aprovação institucional, use secrets do Worker (ou `.dev.vars` somente local):

- `PAYMENTS_MODE`: `disabled` (padrão), `test` ou `live`.
- `PUBLIC_BASE_URL`: origem pública HTTPS desta aplicação.
- `MP_ACCESS_TOKEN`: credencial privada da conta/aplicação do Mercado Pago.
- `MP_WEBHOOK_SECRET`: assinatura secreta configurada no painel do provedor.
- `MP_COLLECTOR_ID`: ID da conta recebedora; a resposta da preferência e os pagamentos precisam corresponder.

Configure o evento **Pagamentos / payment** no provedor, URL `https://SEU-DOMINIO/api/payments/mercadopago`. Não colocar credenciais no frontend, em chats ou em arquivos compartilhados. Não foi feito deploy nem configurada uma conta nesta entrega.

Se a criação da preferência tiver resposta incerta, o pedido fica reservado sem gerar outra preferência no mesmo identificador. A equipe deve pesquisar a referência externa (UUID do pedido) no Mercado Pago; a reserva expira normalmente. Não há tentativa automática de nova cobrança. Conferências de reembolso, pagamento duplicado e conciliação são realizadas no painel do provedor nesta versão. Não há botão de pagamento simulado na aplicação.

Validação local: compilação e 13 testes passaram, com respostas do provedor controladas nos três cenários novos. Ainda é necessário homologar com credenciais oficiais, URL HTTPS e notificações reais: Pix, cartão aprovado/recusado, expiração, retorno e reembolso. Não é uma integração já liberada para receber dinheiro real. Documentação de referência: [preferência](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/create-payment-preference), [webhooks](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/additional-content/notifications/webhooks) e [vencimento](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/additional-settings/expiration-date).

## Agenda, inscrições gratuitas e entrada de visitantes

A migração `0006_experiences.sql` acrescenta sessões de oficinas, cursos, visitas especializadas e VR. A gestão permite cadastrar título, descrição, local, início/término, capacidade, preço e situação. Horários digitados usam Fortaleza. Rascunhos não aparecem na agenda pública; publicada abre inscrições gratuitas; encerrada bloqueia novas inscrições e mantém check-in; cancelada invalida os ingressos ainda não utilizados e não pode ser reaberta. Atividades pagas podem ser cadastradas, mas não emitem ingressos nem recebem inscrições por este módulo até integração com pagamento homologado.

Cada inscrição gratuita ocupa uma vaga e emite ingresso individual. O limite é verificado no banco, inclusive quando duas solicitações disputam a última vaga. O mesmo e-mail não pode ter duas inscrições ativas na mesma sessão. Repetir o mesmo pedido com os mesmos dados não cria outra inscrição. Cancelar uma inscrição ainda não usada libera a vaga; check-ins já efetuados preservam ocupação e histórico. Havendo inscrições, título, tipo, local, preço e datas não podem ser alterados. É possível ajustar descrição, aumentar capacidade ou encerrar/cancelar a atividade.

O participante consulta o ingresso pelo código aleatório de 256 bits, cujo hash é armazenado no banco. O código pode ser salvo em arquivo de texto; a cópia no navegador existe somente durante a sessão. Não há envio automático por e-mail ou leitor de QR nesta entrega. O arquivo é um ingresso de consulta, não um certificado de curso ou documento fiscal. O código é conferido online na entrada, juntamente com situação e horário da atividade.

Administradores e gestores administram a agenda e inscrições. Atendentes acessam somente a tela de entrada de visitantes, sem listagem geral de participantes. Check-in abre uma hora antes do início e encerra no término. A atualização é atômica: apenas uma das tentativas simultâneas entra. O responsável e horário são registrados em auditoria. Cancelamentos e alterações da agenda também registram o responsável. O relatório **Inscrições e entradas** exporta os participantes pelo período de início da atividade, sem incluir códigos de ingresso.

Verificações: três cenários novos cobrem disputa por vaga, repetição, cancelamento, check-in único, horário, permissões, rascunhos e bloqueio de ingresso pago. A suíte totaliza 16 testes. Ainda são necessárias a homologação institucional de agenda/regras, certificação dos cursos e conclusão do vínculo entre pagamento e emissão de ingresso pago.

## Financeiro e despesas

A migração `0007_finance.sql` acrescenta despesas com descrição, categoria, fornecedor/favorecido, referência de documento, observações, valor em centavos, competência e vencimento. O módulo **Financeiro e despesas** é restrito a administradores e gestores, no frontend e na API. Atendentes não consultam nem alteram os lançamentos financeiros.

Despesas iniciam em aberto. É possível editar enquanto estão abertas ou cancelar com motivo, preservando histórico e excluindo o valor dos totais de despesas. A baixa integral registra a data, meio de pagamento, referência e usuário após confirmação de pagamento realizado externamente. Nenhum dinheiro é transferido e o caixa do atendente não é alterado. Não há pagamento parcial, anexos de comprovantes, agendamento bancário, estorno da baixa ou edição de despesa já paga/cancelada nesta entrega. Conferir os dados antes da confirmação.

Criação e baixa possuem proteção contra repetição. Atualizações usam versão para impedir que uma ação sobrescreva alteração concorrente. Cadastro, edição, pagamento e cancelamento geram auditoria atômica com a alteração. Valores precisam ser inteiros em centavos, maiores que zero; datas são verificadas e pagamentos futuros são rejeitados.

O período é inclusivo. Os cartões distinguem: despesas em aberto e pagas pela competência (sem canceladas); pagamentos pela data de baixa informada; contas em aberto pelo vencimento; pendências com vencimento anterior ao fim do período, incluindo anteriores à data inicial. Esse último valor é a pendência atual relativa à data escolhida, não uma reconstrução histórica do saldo. Os cartões de vendas presenciais e pedidos online usam suas datas de criação e a situação atual; online considera somente pagamentos de produção confirmados. Não representam liquidação bancária, lucro ou DRE, e não descontam tarifas. A seleção de competência/vencimento/pagamento altera somente a lista; os cartões mantêm suas próprias bases de data indicadas.

A lista mostra até 200 registros e informa se houver mais, enquanto os totais incluem todos. Em **Relatórios**, há exportações completas em Excel e CSV por competência, vencimento ou pagamento registrado, com os limites gerais de 10 mil linhas. Canceladas permanecem identificadas nas exportações de competência e vencimento. O relatório por pagamento inclui somente baixas registradas e identifica o responsável. Datas de dia inteiro usam filtros de calendário, sem perder o primeiro dia por conversão de fuso.

Verificação: compilação aprovada e 19 testes passando. Três cenários novos verificam cálculos por data, centavos, idempotência e concorrência de baixa, histórico, cancelamentos, exportações inclusivas, validação e restrição por perfil. Cadastro e baixa de uma despesa temporária de R$ 125,75 também foram conferidos pela interface local e o registro foi removido em seguida. Nenhum pagamento externo foi realizado.

## Painel de indicadores

A seção **Indicadores** é restrita a administradores e gestores. O período inclui os dois dias no horário de Fortaleza, com limite de 366 dias. A API reúne os indicadores em uma consulta de lote consistente, sem gravar nem alterar dados. Não requer nova migração nem biblioteca de gráficos.

- Vendas brutas: vendas presenciais não canceladas mais pedidos online pagos de produção, pela data de criação. Pedidos em teste, pendentes ou em conferência não entram no total. Ticket médio é o valor bruto dividido pela quantidade de vendas/pedidos válidos, não pela quantidade de itens.
- Despesas: valor em aberto e pago por competência, excluindo canceladas. Pagamentos usam a data da baixa manual; a pagar usa vencimentos do período. Vendas e despesas têm bases explícitas; não há saldo bancário, lucro ou DRE calculados.
- Evolução: dias sem movimento aparecem como zero. Os gráficos usam dias para até 62 dias e agrupam por mês em períodos maiores, sem incluir dias fora do filtro; a tabela acessível mantém todos os valores diários. Vendas usam criação e despesas usam competência.
- Produtos: dez primeiros por quantidade, somando os dois canais válidos, com preço histórico dos itens; o nome exibido é uma das descrições históricas do produto. Não se calcula margem nem se confunde receita bruta com liquidação.
- Ocupação: inscrições ativas, incluindo entradas registradas, divididas pela capacidade total das sessões publicadas/encerradas que começam no período. É uma média ponderada pela capacidade; rascunhos, sessões canceladas e inscrições canceladas são excluídos.
- Presença: entradas registradas divididas pelas inscrições ativas somente em sessões cujo término já ocorreu. Sessões futuras não são tratadas como faltas. Sem denominador, o painel mostra “—”.

Há detalhamento por canal, categoria de despesa, tipo de atividade e sessão. A lista limita a 200 sessões e avisa quando excede; os indicadores incluem todas. O ranking mostra os dez primeiros produtos por definição. Exportações detalhadas continuam em Relatórios.

Validação: compilação aprovada e 22 testes passando. Os três cenários novos verificam soma dos canais e preços históricos, limites de dias em Fortaleza, zero para dias vazios, ocupação ponderada, presença de sessões encerradas, exclusões e permissões. O painel reflete a situação atual dos registros: mudanças posteriores de status podem alterar indicadores de períodos anteriores. Não é um retrato contábil fechado ou uma integração Power BI.

## Backup e recuperação local

Foram adicionados `npm run backup:local` e `npm run backup:verify -- PASTA`. A cópia inclui dados D1 e arquivos/metadados R2 locais, com hashes e conferência de estrutura, contagens, integridade e vínculos. A recuperação sempre cria uma base isolada; a aplicação atual permanece intacta. Sessões e tentativas de login são limpas somente nessa base recuperada. `.backups/` é ignorada pelo Git e contém dados privados.

A cópia real foi recuperada e consultada por uma segunda instância local da aplicação. Os dois testes novos passaram; os 22 testes comerciais existentes não foram repetidos porque não houve mudança no código da aplicação. O ambiente de produção, backup remoto, criptografia, retenção e cópia externa ainda precisam ser definidos. Consulte o [guia de recuperação local](docs/RECUPERACAO_LOCAL.md).


## Publicação confirmada

Site: [Museu Unicap](https://museu-unicap.museu-unicap-ecossistema.workers.dev). Área da equipe: [/gestao](https://museu-unicap.museu-unicap-ecossistema.workers.dev/gestao). Versão Cloudflare `9d3654f8-6b0b-493b-b16e-f97e212f8737`, publicada em 9 de novembro de 2026. HTTPS, páginas inicial/loja/gestão, APIs públicas, login, indicadores e financeiro autenticados foram conferidos; sem login, indicadores retornam 401. A sessão usada na conferência foi encerrada. A produção inicia sem catálogo e sem agenda de homologação. Pagamentos reais continuam desativados.

### Cadastro com foto — 10/11/2026

Prévia de foto e seleção de situação no novo produto publicadas na versão `e28aeb58-3bd1-48fb-9377-954ac35e9f20`. Teste direcionado de cadastro inativo, envio de imagem e restrição de acesso passou; compilação passou. Cadastro pelo navegador em produção confirmado: SKU `TEST-FOTO-20261110`, inativo e sem estoque. Consulta direta ao D1 confirmou o registro e a chave da foto no R2; a foto foi reaberta após recarregar a página. A imagem inicial de homologação era JPEG com extensão PNG e foi corretamente rejeitada; enviado o JPEG com extensão correta pela edição, a gravação concluiu sem erro.

### Seleção da loja e rolagem — 10/11/2026

Publicado na versão `d851f6c1-f286-4ee0-a015-9cc1ea59eb63`: selecionar novamente abre a revisão sem somar itens; quantidades ajustadas com +/− e limite de estoque, fotos e total no resumo, barra de revisão e formulário de solicitação com itens preenchidos e observações opcionais. Com pagamento desativado, a ação principal encaminha para atendimento, sem cobrança. Removidos contador de capítulos e botão de pausa da entrada; indicação de rolagem centralizada com animação discreta e respeito a movimento reduzido. Compilação passou. Navegador em produção conferiu adicionar, reabrir sem duplicar, aumentar/diminuir, cálculo de total e acesso ao formulário; nenhuma solicitação ou pagamento foi enviado.
