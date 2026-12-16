# Desenvolvimento do Ecossistema Comercial do Museu Unicap

O projeto contempla todo o escopo de Ecossistema Museu Unicap.docx. A execução será incremental para validar a operação com a equipe sem retirar funcionalidades do resultado final. Cloudflare Workers, D1 e R2 são decisões confirmadas. Linguagem, framework de interface, autenticação e fornecedores externos continuam sujeitos à avaliação de facilidade de implementação e manutenção.

## Arquitetura confirmada

- Workers executa a API, regras de negócio, recebimento de webhooks e tarefas agendadas.
- D1 armazena dados relacionais da operação. Atualizações concorrentes de estoque, vagas e pagamentos devem preservar consistência e ser verificadas em testes de integração.
- R2 armazena fotos, publicações autorizadas, arquivos de exportação e backups. Arquivos públicos e documentos privados devem ter acesso separado.
- Interface web responsiva para cliente, atendente, administração e gestão. Tablets acessam o PDV pelo navegador.
- Um backend compartilhado atende todos os canais. Preço, disponibilidade e estado do pedido são validados no servidor.
- Ambientes de desenvolvimento, homologação e produção com dados e credenciais separados.
- Monitoramento de erros, consumo de franquias e falhas de integrações desde as primeiras entregas.

## Entregas e dependências

| Ordem | Entrega | Conteúdo | Critério de conclusão |
| --- | --- | --- | --- |
| 1 | Definição operacional | Jornadas, perfis, dados obrigatórios, regras de estoque, vagas, cancelamento, entrega e fechamento | Regras e telas principais validadas pelo responsável do museu |
| 2 | Fundação | Configuração Cloudflare, ambientes, autenticação, permissões, auditoria, migrações e recuperação de backup | Usuários acessam somente funções permitidas e uma restauração é demonstrada |
| 3 | Catálogo e estoque | Categorias, fornecedores, custos, preços, fotos, variantes, importação, inventário e movimentações | Estoque inicial conciliado e movimentações rastreáveis |
| 4 | PDV e caixa | Venda no tablet, itens, descontos autorizados, métodos de pagamento, cancelamento e fechamento | Equipe executa atendimento completo e fechamento em homologação |
| 5 | Pagamentos integrados | Pix dinâmico, checkout de cartão, parcelamento, webhooks, estorno e conciliação | Confirmação validada no servidor; repetição de evento não duplica efeitos |
| 6 | Loja online | Vitrine, busca, carrinho, checkout, retirada ou entrega, acompanhamento e integração com portal | Compra completa atualiza o mesmo estoque do PDV |
| 7 | Serviços e ingressos | Oficinas, cursos, visitas especializadas, sessões VR, agenda, capacidade, inscrições e check-in | Compra reserva vaga e ingresso válido permite uma única entrada |
| 8 | Fiscal e operação financeira | Integração fiscal conforme definição institucional, documentos, taxas, liquidação, despesas e devoluções | Fluxo financeiro e emissão aplicável homologados com a instituição |
| 9 | Canais e comunicação | Integração com portal, catálogo Instagram e rastreamento de origem | Fluxos permitidos pelas contas e provedores homologados; origem preservada no pedido |
| 10 | Torre de controle | Modelo dimensional, Power BI, DRE, margem, curva ABC, ocupação e desempenho por canal | Indicadores conciliados com pedidos, pagamentos e despesas de referência |
| 11 | Implantação | Testes de concorrência, falhas e recuperação, treinamento, manuais e acompanhamento | Equipe realiza os fluxos críticos e responsáveis recebem a operação |

Autenticação e autorização antecedem os painéis internos. Estoque e reservas antecedem o checkout público. Validação de pagamentos antecede a emissão de ingressos pagos. Os dados dos indicadores são capturados desde a primeira venda, mesmo antes da entrega do Power BI.

## Catálogo previsto no Word

Serviços: oficinas de modelagem e réplicas 3D, cursos de extensão, visitas técnicas guiadas especializadas e experiências com realidade virtual.

Produtos: réplicas de fósseis e peças arqueológicas, ecobags, camisetas, papelaria, publicações, catálogos e kits científicos infantis.

Produtos têm saldo físico, custo e movimentações. Serviços têm sessões ou turmas, datas, capacidade e reservas. Certificação dos cursos depende do processo institucional da Unicap. A comercialização de experiências VR não equivale ao desenvolvimento de conteúdo VR, que precisa de definição própria caso seja necessário.

## Regras críticas

1. Dinheiro é armazenado em centavos inteiros. Itens vendidos preservam preço, custo aplicável e desconto históricos.
2. Pedido, pagamento, entrega, ingresso e documento fiscal possuem estados próprios; pagamento confirmado não significa entrega realizada ou documento emitido.
3. Estoque disponível considera reservas ativas. Reservas possuem vencimento e liberação controlada.
4. Operações simultâneas não podem vender a última unidade ou vaga duas vezes. A disponibilidade deve ser confirmada atomicamente no backend.
5. Webhooks têm autenticidade validada, eventos persistidos e processamento idempotente. Retorno do navegador não confirma pagamento.
6. Pagamento recebido após expiração exige tratamento definido, como revalidação de disponibilidade ou encaminhamento para estorno.
7. Cancelamentos e devoluções preservam histórico. Reposição de estoque depende da devolução física e das condições do item.
8. Ingressos usam identificadores imprevisíveis e validação no servidor. Check-in simultâneo não permite reutilização.
9. Permissões são verificadas no servidor. Alterações de preço, estoque, desconto, cancelamento e check-in registram o responsável.
10. O lançamento inicial pressupõe conexão para operações transacionais. Contingência sem internet precisa de decisão explícita antes de prometer venda ou check-in offline.
11. Backup inclui exportação recuperável, retenção definida e teste de restauração. Cópia no mesmo provedor não substitui avaliar recuperação em outra conta ou destino.
12. Dados pessoais têm acesso restrito, finalidade definida e retenção acordada com a instituição. Dados de cartão ficam no provedor de pagamentos.

## Modelagem de dados

### Operação

Grupos de entidades a detalhar nas migrações:

- Usuários, perfis, permissões, sessões e auditoria.
- Clientes, contatos e endereços quando necessários.
- Categorias, itens de catálogo, variantes, fornecedores, preços, custos e mídias.
- Locais de estoque, saldos, movimentações, inventários e reservas.
- Pedidos, itens de pedido, descontos, canais e histórico de estados.
- Pagamentos, tentativas, eventos do provedor, estornos, taxas e liquidações.
- Caixas, sessões de caixa e movimentos financeiros.
- Serviços, turmas ou sessões, capacidade, inscrições, ingressos e check-ins.
- Retiradas, entregas, documentos fiscais, despesas e configurações institucionais.
- Eventos de integração, falhas, novas tentativas e exportações.

### Análise

Preservar as entidades do Word: F_Vendas, F_Itens_Venda, D_Catalogo_Itens, D_Canais_Venda, D_Formas_Pagamento, D_Calendario e D_Clientes. Definir a granularidade antes da implementação: uma venda por pedido, um item por linha do pedido e pagamentos separados para permitir múltiplos meios sem duplicar receita.

Acrescentar fatos de pagamentos e estornos, despesas, ocupação e movimentações de estoque conforme necessidade. BI deve receber dados por exportação ou API autenticada, sem credencial administrativa do D1 no navegador.

Receita, recebimentos e liquidação são medidas diferentes. A DRE depende de despesas, custos, tributos aplicáveis e critérios acordados com o financeiro. Comparação de vendas por canal não será chamada de taxa de conversão sem captura também do denominador de visitas ou oportunidades.

## Integrações e decisões externas

| Dependência | Decisão necessária | Quando resolver |
| --- | --- | --- |
| Gateway | Conta recebedora, Pix, taxas, cartão, parcelamento, estorno, sandbox e segurança de webhook | Iniciar na definição operacional |
| Maquininha | Integração disponível no equipamento ou registro e conciliação de pagamento externo | Antes de concluir o PDV |
| Fiscal | Responsável institucional, natureza das operações, emissor e acesso de homologação | Iniciar na definição operacional |
| Portal Unicap | Subdomínio, identidade visual, link ou incorporação e eventual autenticação institucional | Antes da loja pública |
| Instagram | Conta habilitada, elegibilidade, acesso ao catálogo e recursos disponíveis | Antes da integração do canal |
| Power BI | Licenças existentes, compartilhamento privado e mecanismo de atualização | Antes da entrega analítica |
| Atendimento | Política de retirada, entrega, cancelamento, reembolso e falta de internet | Antes de fechar os fluxos de venda |
| Conteúdo | Fotos, textos, preços, custos, saldo inicial, agenda e responsáveis | Ao longo do catálogo e serviços |

Credenciamento e decisões institucionais podem avançar enquanto o software é desenvolvido com dados fictícios e ambientes de teste. Integrações reais só são consideradas concluídas após homologação com os respectivos fornecedores.

## Custos e gratuidade

A meta é manter a infraestrutura nas franquias gratuitas de Workers, D1 e R2, monitorando uso. Isso não elimina eventuais taxas de pagamentos, domínio, equipamento, emissão fiscal, comunicação ou licenças Power BI. R2 tem cobrança de excedentes; quotas de outros serviços podem interromper operações. Definir alertas e procedimento de contingência antes da produção.

Referências oficiais para revalidar antes do provisionamento:

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/r2/pricing/
- https://learn.microsoft.com/en-us/power-bi/fundamentals/service-features-license-type

## Primeiro ciclo de implementação

1. Confirmar os fluxos de balcão e compra online e registrar as regras ainda abertas.
2. Escolher interface e autenticação considerando compatibilidade com Workers e manutenção pela equipe.
3. Criar a estrutura executável, ambientes de homologação e migrações iniciais.
4. Entregar um fluxo completo de usuário autorizado, produto, entrada de estoque, venda e consulta do saldo.
5. Verificar concorrência, permissões, cancelamento e rastreabilidade antes de expandir o checkout.

As 16 semanas do Word são uma referência a reestimar com disponibilidade de equipe, volume do catálogo e prazos institucionais. A conclusão do projeto depende de todas as entregas desta matriz, não apenas da primeira versão operacional.

## Avanço do desenvolvimento

Em 5 de novembro de 2026 foi implementada a primeira base executável: API TypeScript em Workers, configuração D1 e R2, migração de catálogo e vendas, login administrativo, interface responsiva, fotos, estoque, PDV com pagamento conferido pela equipe, histórico e cancelamento integral. A conta alvo é a informada pelo responsável no painel Cloudflare.

A base inclui auditoria, proteção de origem, sessões, validação de preço no servidor e restrições transacionais de estoque. A identificação real do banco e a publicação dependem da autenticação Cloudflare. Ainda faltam usuários individuais, fechamento de caixa e recuperação de backup para concluir a fundação operacional completa.

O próximo ciclo deve entregar equipe e caixa, preservando a separação entre venda, pagamento externo registrado e posterior integração automática com o gateway.


### Continuidade: agenda e ingressos gratuitos

Implementados localmente: sessões por tipo, datas e capacidade, publicação da agenda, inscrições gratuitas, ingresso individual com código imprevisível, check-in atômico e auditoria, cancelamento e exportação de participantes. Atividades pagas permanecem bloqueadas para inscrição até conclusão e homologação da integração de pagamento. Certificação de cursos e conteúdo VR não são emitidos/produzidos por este módulo. A etapa 7 está parcialmente concluída; a compra de ingresso pago ainda depende da etapa 5.


### Continuidade: controle financeiro e despesas

Implementados localmente: cadastro de despesas, competência/vencimento, edição com proteção de versão, cancelamento com motivo, baixa integral manual, auditoria e exportações por três bases de data. A visão gerencial separa despesas, pagamentos registrados e vendas brutas. Não há conciliação ou pagamento bancário automático, liquidação do provedor, anexos, baixas parciais, estorno de baixa, integração fiscal ou DRE completa nesta entrega. Esses pontos continuam pendentes da etapa financeira/fiscal e das definições institucionais.


### Continuidade: indicadores operacionais

Implementado painel local com filtro de até 366 dias para vendas por canal, ticket médio, despesas por competência e pagamento, evolução temporal, ranking de produtos, ocupação ponderada e presença nas sessões encerradas. Gráficos SVG próprios e tabelas acessíveis preservam o visual. O painel não equivale à etapa completa de BI: Power BI, modelo dimensional, DRE, margem, despesas/taxas conciliadas e fechamento de períodos permanecem pendentes.


### Continuidade: backup e recuperação local

Criada cópia dos bancos e arquivos locais, manifesto de integridade e recuperação em pasta isolada. Foram verificadas estrutura, contagens, integridade, chaves estrangeiras e leitura do D1 recuperado pela aplicação. Sessões são revogadas apenas na cópia restaurada. O código da aplicação e a interface não foram alterados nesta etapa. A fundação ainda depende da política institucional de retenção, cópia externa e restauração dos recursos Cloudflare remotos para ser considerada concluída em produção.


### Preparação remota na conta EcoSistema

Conta alterada somente na configuração de produção para `c2556f5457f42fc5264fb5f1cb5ce211`, preservando o desenvolvimento local. D1 `638ca95c-db27-4fa2-ad7a-0a544cbc5495` criado e migrado; exportação SQL remota reconstruída localmente e Time Travel consultado. Rotina de cópia criptografada para R2 e pacote de publicação preparados, com testes focados e dry-run. R2 ainda retorna erro de habilitação 10042: responsável precisa ativar o produto e avaliar suas condições de cobrança. Sem envio confirmado do arquivo ao R2, sem credencial administrativa de produção e sem publicação de Worker nesta etapa. Detalhes em PUBLICACAO_CLOUDFLARE.md.
