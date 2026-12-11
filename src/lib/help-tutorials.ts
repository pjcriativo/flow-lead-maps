export type HelpTutorial = {
  titulo: string;
  comoFunciona: string;
  comoConfigurar: readonly string[];
  atencao?: string;
};

export const HELP_TUTORIALS = {
  home_visao_geral: {
    titulo: "Painel Executivo (Home)",
    comoFunciona:
      "Resume em tempo real os leads capturados, oportunidades no funil, mensagens enviadas e metas da sua organização.",
    comoConfigurar: [
      "Use o botão 'Nova campanha' para iniciar uma prospecção rápida.",
      "Acompanhe os 4 indicadores do topo para identificar gargalos no funil.",
      "Clique em qualquer lead recente para abrir os detalhes ou avançar no Pipeline.",
    ],
  },
  leads_central: {
    titulo: "Central de Leads",
    comoFunciona:
      "Reúne todos os contatos capturados no Google Maps, Instagram, cadastro manual ou planilhas importadas.",
    comoConfigurar: [
      "Use 'Importar' para subir uma planilha CSV/TXT ou puxar leads de uma lista interna.",
      "Marque os checkboxes na tabela para atribuir responsável, adicionar à lista ou disparar WhatsApp.",
      "Use os filtros de canal, status, lista e score para segmentar quem abordar primeiro.",
    ],
  },
  leads_importar: {
    titulo: "Importar Planilha ou Puxar Lista Interna",
    comoFunciona:
      "Permite importar contatos de um arquivo CSV/TXT externo ou puxar leads de uma lista interna já existente para trabalhar na Central.",
    comoConfigurar: [
      "Na aba 'Planilha CSV / TXT': baixe o modelo CSV, selecione seu arquivo (ou cole os dados) e confira se a coluna 'Empresa / Nome *' está mapeada.",
      "Na aba 'Puxar Lista Interna': escolha uma lista existente (ex: DENTISTA EM CURITIBA) para filtrar ou copiar os leads com opt-in.",
      "Mantenha o opt-in WhatsApp marcado se os contatos tiverem autorização para receber mensagens.",
    ],
    atencao: "Se usar CSV, a primeira linha precisa ser o cabeçalho das colunas (ex: Empresa;WhatsApp;E-mail).",
  },
  leads_disparo_lote: {
    titulo: "Disparo WhatsApp com Rodízio",
    comoFunciona:
      "Cria uma campanha oficial a partir dos leads selecionados e distribui os envios automaticamente entre seus chips de disparo conectados.",
    comoConfigurar: [
      "Conecte ao menos 1 chip com função 'Disparo' em Gestão > WhatsApp > Conexão.",
      "Selecione os leads na tabela e clique em 'Enviar mensagem'.",
      "Escreva a mensagem usando variáveis ({nome}, {empresa}) e confirme o opt-in para liberar a fila.",
    ],
  },
  listas_gestao: {
    titulo: "Minhas Listas",
    comoFunciona:
      "Organiza seus leads em segmentos (por nicho, cidade ou campanha) com métricas de contato e criação direta de campanhas.",
    comoConfigurar: [
      "Clique em 'Nova lista' para criar um agrupamento manual ou gere listas pelo Google Maps.",
      "Abra uma lista para ver estratégia, oferta, leads e campanhas vinculadas.",
      "Use 'Abrir na Central de Leads' para filtrar e disparar mensagens para a lista.",
    ],
  },
  pipeline_visao: {
    titulo: "Pipeline de Vendas (Kanban e Lista)",
    comoFunciona:
      "Acompanha cada oportunidade desde Novo até Ganho, permitindo gerenciar no quadro Kanban ou em tabela com ações em massa.",
    comoConfigurar: [
      "No modo 'Kanban': arraste os cards entre as etapas para atualizar o status.",
      "No modo 'Lista': marque vários leads e use 'Mover etapa', 'Trocar responsável' ou 'Excluir' de uma vez.",
      "Clique em qualquer oportunidade para abrir o histórico, notas e propostas.",
    ],
  },
  pipeline_lista_massa: {
    titulo: "Ações em Massa no Pipeline",
    comoFunciona:
      "Permite organizar dezenas de leads antigos de uma só vez sem precisar arrastar card por card no Kanban.",
    comoConfigurar: [
      "Marque o checkbox no topo da tabela para selecionar todos os visíveis (ou marque individualmente).",
      "Clique em 'Mover etapa' para avançar ou arquivar os selecionados.",
      "Use 'Trocar responsável' para distribuir para sua equipe ou 'Excluir' para limpar leads de teste.",
    ],
  },
  maps_busca: {
    titulo: "Prospecção no Google Maps",
    comoFunciona:
      "Busca empresas reais por segmento e localização, extraindo telefone, WhatsApp, endereço, site e nota para uma nova lista.",
    comoConfigurar: [
      "Passo 1 (Esquerda): digite o nicho ou escolha uma categoria do catálogo e dê um nome para a lista.",
      "Passo 2 (Centro): selecione Estado (UF), Cidade e ajuste o raio no mapa.",
      "Passo 3 (Direita): defina a quantidade de leads, os filtros e clique em 'Iniciar busca'.",
    ],
  },
  agentes_orquestrador: {
    titulo: "Agentes & Automações de IA",
    comoFunciona:
      "Centraliza o CEO de IA (Orquestrador) e os 7 agentes especializados para prospectar, qualificar, gerar propostas e agendar reuniões.",
    comoConfigurar: [
      "Clique em 'Configurar CEO' para definir metas, tom de voz e regras da operação.",
      "Use 'Gerenciar equipe' para ativar/pausar cada agente especialista e ajustar suas skills.",
      "Acompanhe o 'Plano semanal de prospecção' para monitorar as metas diárias de execução.",
    ],
  },
  propostas_central: {
    titulo: "Propostas Comerciais",
    comoFunciona:
      "Gerencia propostas comerciais criadas manualmente, por IA ou pelo fluxo automático de campanhas.",
    comoConfigurar: [
      "Escolha entre 'Criar manual', 'Criar com IA' ou 'Automação do agente' nos cards superiores.",
      "Use os filtros de status para acompanhar rascunhos, aprovadas e enviadas.",
      "Clique em uma proposta na tabela para visualizar, editar ou aprovar o envio.",
    ],
  },
  contratos_central: {
    titulo: "Gestão de Contratos",
    comoFunciona:
      "Controla contratos ativos, em assinatura, renovações e receita recorrente prevista da sua operação.",
    comoConfigurar: [
      "Use 'Novo contrato' para criar um documento do zero ou a partir da Biblioteca de Modelos.",
      "Acompanhe vencimentos e status pelos indicadores do topo e gráficos de receita.",
      "Acesse 'Assinaturas e acordos' no menu do módulo para acompanhar pendências de assinatura.",
    ],
  },
  campanhas_central: {
    titulo: "Campanhas (WhatsApp & E-mail)",
    comoFunciona:
      "Central unificada para gerenciar campanhas de WhatsApp (com SDR Autônomo e rodízio de chips) e campanhas de E-mail.",
    comoConfigurar: [
      "Use as abas 'Todas', 'WhatsApp' e 'E-mail' para filtrar por canal.",
      "Clique em 'Prospecção Automática IA (WhatsApp)' para prospectar no Maps ou disparar para uma lista com SDR Autônomo.",
      "Para e-mail, clique em 'Nova campanha' para abrir o Estúdio de Campanhas.",
    ],
  },
  sdr_autonomo: {
    titulo: "Ative o SDR Autônomo",
    comoFunciona:
      "O SDR Autônomo faz a prospecção, envia a abordagem inicial pelo rodízio de chips, responde o lead e conduz toda a qualificação automaticamente.",
    comoConfigurar: [
      "Ative o botão 'Ativar' e clique em 'Configurar SDR & Timer' para definir tom de voz, oferta e roteiro.",
      "Quando o lead responder, ele entra automaticamente em 'Qualificação' no Kanban.",
      "O vendedor recebe um aviso no WhatsApp e acompanha em modo observador — entrando só se quiser assumir.",
    ],
  },
  sdr_roteiro: {
    titulo: "Roteiro de Qualificação & Objeções",
    comoFunciona:
      "Define as perguntas-chave que o SDR Autônomo deve fazer e como responder dúvidas ou objeções antes de encaminhar para proposta.",
    comoConfigurar: [
      "Descreva sua oferta em 1 ou 2 frases claras.",
      "Liste de 2 a 3 perguntas de qualificação (ex: decisor, urgência, porte).",
      "Informe como o SDR deve contornar objeções comuns (preço, prazo, concorrência).",
    ],
  },
  timer_rodizio: {
    titulo: "Timer & Cadência do Rodízio de Chips",
    comoFunciona:
      "Controla o intervalo de tempo entre cada disparo no WhatsApp e o teto diário por chip. Você tem autonomia total para escolher o ritmo.",
    comoConfigurar: [
      "Recomendação anti-bloqueio: 3 a 5 minutos entre envios e até 40 envios/dia por chip.",
      "Você pode selecionar um preset rápido (30s, 1m, 3m, 5m, 10m) ou digitar o intervalo desejado.",
      "Ritmos mais agressivos exibem um alerta educativo, mas ficam liberados sob sua decisão.",
    ],
  },
  chips_selecao: {
    titulo: "Seleção de Chips & Contingência",
    comoFunciona:
      "Permite escolher exatamente quais chips conectados entram no rodízio desta campanha, protegendo números comerciais sensíveis.",
    comoConfigurar: [
      "Deixe todos selecionados para rodízio completo ou marque apenas o chip de teste/prospecção.",
      "Se algum chip cair ou atingir o teto diário, o motor redireciona automaticamente para outro chip saudável selecionado.",
    ],
  },
  notificacao_vendedores: {
    titulo: "Notificação WhatsApp para Vendedores",
    comoFunciona:
      "Assim que o lead responde, o WhatsApp Oficial da Empresa envia um alerta no WhatsApp do vendedor responsável sem interromper o SDR Autônomo.",
    comoConfigurar: [
      "Cadastre o WhatsApp de cada vendedor em 'Vendedores & Alertas' (suporta rodízio automático entre vários vendedores).",
      "Escolha 'Rodízio automático (Round-Robin)' ou um vendedor fixo para a campanha.",
      "O vendedor acompanha a conversa em modo observador e assume manualmente apenas se desejar.",
    ],
  },
  financeiro_central: {
    titulo: "Gestão Financeira",
    comoFunciona:
      "Consolida receitas, despesas, inadimplência e fluxo de caixa vinculados aos seus contratos e vendas.",
    comoConfigurar: [
      "Cadastre lançamentos de receita ou despesa pelos botões do cabeçalho.",
      "Filtre por período e status (recebido, pendente, em atraso) para conciliar cobranças.",
    ],
  },
} as const satisfies Record<string, HelpTutorial>;

export type HelpTutorialId = keyof typeof HELP_TUTORIALS;
