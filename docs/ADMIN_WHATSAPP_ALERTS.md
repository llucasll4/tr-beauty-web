# Alertas de WhatsApp para Thalita — preparação (não ativado)

A fila separada registra uma mensagem por pedido de reserva, cancelamento pela cliente ou reagendamento. O reagendamento conserva o horário anterior e novo e substitui os dois eventos internos de cancelamento/criação. Alterações feitas pela administradora não geram avisos a ela. Os avisos não dependem da preferência de WhatsApp da cliente. Nenhum telefone de cliente é enviado; somente primeiro nome, serviço e data/hora (Brasília). A decisão de aprovação continua no painel. Não há cobrança ou novo fluxo de reserva.

## Dependências de ativação

- Thalita confirma qual número receberá os avisos e autoriza recebê-los.
- Configurar um remetente habilitado na API oficial WhatsApp Business Platform (Meta ou provedor oficial compatível); não usar o próprio número destinatário como remetente. Não migrar/desconectar o WhatsApp Business atual.
- Aprovar templates transacionais pt_BR no WhatsApp Manager; categoria e custos dependem da aprovação do provedor. Os nomes abaixo são sugestões; os parâmetros de corpo são posicionais.

1. tr_admin_novo_pedido: "Novo pedido de agendamento. Cliente: {{1}}. Serviço: {{2}}. Horário: {{3}}. Confira o painel em https://trbeautyconcept.com.br/app."
2. tr_admin_cancelamento: "Cancelamento feito pela cliente {{1}}. Serviço: {{2}}. Horário anterior: {{3}}. Confira a agenda em https://trbeautyconcept.com.br/app."
3. tr_admin_reagendamento: "Pedido de reagendamento de {{1}}. Serviço: {{2}}. Horário anterior: {{3}}. Novo horário: {{4}}. Confira o painel em https://trbeautyconcept.com.br/app."

## Backend (somente após aprovação dos testes e configuração)

Aplicar a migração em supabase/pending/admin_whatsapp_alerts.sql. Implantar a função admin-whatsapp-alerts protegida por secret próprio (verify_jwt=false apenas nessa função; o header x-tr-admin-wa-secret é obrigatório). Guardar ADMIN_WA_ACCESS_TOKEN, ADMIN_WA_PHONE_NUMBER_ID, ADMIN_WA_GRAPH_VERSION, ADMIN_WA_RECIPIENT (DDI+DDD+número), ADMIN_WA_TEMPLATE_BOOKING, ADMIN_WA_TEMPLATE_CANCEL, ADMIN_WA_TEMPLATE_RESCHEDULE, ADMIN_WA_CRON_SECRET, ADMIN_WA_START_AT (ISO8601, instante da ativação) em Edge Functions > Secrets. Não enviar credenciais pelo chat, navegador ou GitHub. ADMIN_WA_ENABLED=false inicialmente.

Agendar via pg_cron + pg_net, em job separado a cada minuto, usando URL e secret no Vault, conforme https://supabase.com/docs/guides/functions/schedule-functions. Não alterar o cron de emails atual. Ajustar custos e cotas do provedor antes de ligar. Ativar ADMIN_WA_ENABLED=true somente após autorização do destinatário e configuração válida. Eventos anteriores ao instante de ativação não são enviados.

Testar os três eventos com cliente fictícia e destinatário autorizado. A fila é acessível somente ao backend; verificar status e falhas sem expor informações pessoais. Sent significa aceitação pelo provedor, não leitura/entrega comprovada. Falhas e envios ambíguos não são repetidos automaticamente para evitar duplicidade. Revisar manualmente registros processing/failed e alertas internos. A fila atual de notificações de clientes fica intacta.
