# Dados de demonstração publicados

Em 29/11/2026 foram adicionados, pela API autenticada da aplicação, oito produtos e seis atividades na Cloudflare. Produtos em D1, fotografias em R2. Registros existentes preservados. Publicação final: d50d74d1-3a35-4732-bd1f-d532db7b3116.

## Catálogo

SKU prefixado DEMO-2026-, descrições identificadas como demonstração. Oito itens, 215 unidades de estoque fictício: amonite, ametista, cerâmica, ecobag, camiseta, caderno, lápis e prancha educativa. Valores e custos fictícios. Fotografias reais ilustrativas de Wikimedia Commons e Unsplash, com fonte, autoria e licença em data/demo/catalog.json e na página pública /creditos-demonstracao.html. Imagens não representam produtos oficiais ou acervo da Unicap.

## Agenda

Seis sessões com títulos [DEMO]: três visitas em dezembro, oficina de férias em janeiro, curso e VR. Datas, valores e vagas fictícios. Interface não oferece inscrições reais para esses exemplos. Não foram criados participantes, vendas, despesas, pagamentos, caixas ou usuários.

## Verificação

Compilação passou. Consulta direta ao D1 confirmou oito produtos com imagem, 215 unidades e seis sessões. O script conferiu download das oito imagens pelo Worker. Navegador confirmou oito fotos carregadas e seis cartões, aviso de demonstração e seleção com total correto. Sessão administrativa usada pelo script foi encerrada.

## Reutilizar e retirar

scripts/seed-demonstration.mjs usa data/demo/catalog.json, lê a credencial privada somente em memória e registra comprovante em artifacts/demo/production-receipt.json. Não imprimir credenciais. Reexecução procura os SKUs e títulos e preserva cadastros e estoques já existentes; não duplica nem repõe saldos. Alterar o conteúdo requer edição pela gestão. Dados são de produção para apresentação, não um banco separado. Para encerrar a demonstração, inativar os oito produtos e retirar de publicação as seis atividades no painel, preservando histórico; nenhuma exclusão automática foi implementada.
