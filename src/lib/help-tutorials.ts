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
    titulo: "Campanhas (E-mail & Produção)",
    comoFunciona:
      "Orquestra campanhas de e-mail com geração de site/proposta sob demanda e acompanhamento de entregas.",
    comoConfigurar: [
      "Clique em 'Nova campanha' e selecione uma lista de leads.",
      "No Estúdio de Campanhas, personalize o template e a assinatura antes de aprovar.",
      "Use 'Gestão e Produção' para revisar prévias e liberar o envio com segurança.",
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
