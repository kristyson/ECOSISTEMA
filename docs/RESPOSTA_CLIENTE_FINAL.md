# Ajustes da resposta do cliente

Fonte: Museu_Unicap_Informacoes_para_finalizar_o_site.docx. Aplicado em 29/11/2026. Versão Cloudflare: 3d4577d0-d9f4-49a9-ae1e-ef47912a076c.

## Aplicado

- Preservados visual, loja, informações institucionais e agenda existentes.
- Loja: itens educativos dos laboratórios de pesquisa do Museu, jogos, peças táteis, camisas e papelaria. Nenhum cadastro fictício criado.
- Visitas durante o ano para rede pública (gratuita), rede privada (R$ 10 por participante) e UNICAP/Liceu (gratuita), com 10 a 40 participantes.
- Oficina Férias no Museu da UNICAP em janeiro/julho, R$ 200 e capacidade 20. Interface apresenta preço por participante; confirmar unidade na aprovação final, pois a resposta informa somente preço e vagas.
- Formulário de solicitação com responsável, e-mail, instituição, participantes, data, horário e observações. API valida data real, mínimo de cinco dias de antecedência no calendário de Fortaleza, capacidade e meses da oficina. A antecedência foi aplicada também à oficina.
- Solicitações aparecem no painel com identificação de agendamento. Não são reservas nem ingressos confirmados; não inventadas datas ou sessões. Confirmação pela equipe no e-mail informado e após pagamento, quando aplicável. Não há envio automático de e-mail.
- Compra com retirada ou entrega em Recife e Região Metropolitana por aplicativo de materiais, como Uber Flash, paga pelo cliente. Endereço/cidade exigido no servidor para entrega. Não há contratação automática do aplicativo ou cálculo de frete.
- Usuários: cadastro assistido para Roberta Pinto (roberta.richard@unicap.br, Coordenação), Danilo Paiva (danilo.lucio@unicap.br, Assessoria), Rebecka Borges (rebecka.borges@unicap.br, Museóloga). Todos autorizados no documento a cancelar vendas e ajustar estoque. Dados visíveis apenas ao administrador por API protegida. Perfil Gestor sugerido; não concedido acesso automaticamente e nenhuma senha inventada.

## Pendências do cliente

- Cadastrar privadamente as senhas dos três acessos no painel.
- Catálogo detalhado, fotos e logos autorizados, preços, custos e saldos reais.
- Regras de cancelamento/troca e emissor fiscal.
- Responsável, canal e prazo de atendimento; contatos de domínio, comunicação, financeiro e LGPD.
- Datas e horários específicos das turmas e visitas.
- Aprovação final por Roberta R Pinto. Data de lançamento não preenchida.
- Escolha sobre a cena 3D não veio marcada: preservada com aviso ilustrativo existente, aguardando decisão.
- Correções de endereço, horários e contatos vieram em branco: não substituídas por suposições.

## Validação

Compilação e dois testes focados passaram: gravação de solicitação na API com SQLite, limites de participantes, datas e antecedência, oficina sazonal, entrega e proteção da equipe. Nenhuma transação, conta ou alteração de estoque realizada em produção. A ferramenta de navegador não iniciou por referência ao antigo diretório removido; conferência visual desta versão pendente.
