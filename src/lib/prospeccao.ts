// Máquina de prospecção: regras PURAS compartilhadas pelo navegador, pelo orquestrador (Edge),
// pelo worker de envio e pelos testes. Sem imports, sem rede, sem banco.

export const FUSO = "America/Sao_Paulo";
export const TETO_ABSOLUTO_CHIP = 40; // mesmo teto operacional do rodízio (WA_TETO_DIARIO_CHIP)

// ---------------------------------------------------------------------------
// Serviços
// ---------------------------------------------------------------------------
export type PrecoModo = "preco" | "faixa" | "nao_mencionar";

export type Servico = {
  id: string;
  nome: string;
  paraQuem: string;
  problema: string;
  entrega: string;
  precoModo: PrecoModo;
  precoTexto: string;
  provas: string;
  nichos: string[];
  /** Site ou landing page: só estes mostram redesign e priorizam quem não tem site. */
  ehSite: boolean;
};

export function descricaoDoServico(s: Servico): string {
  return [
    `Serviço oferecido: ${s.nome}.`,
    s.paraQuem.trim() ? `Para quem: ${s.paraQuem.trim()}.` : null,
    s.problema.trim() ? `Problema que resolve: ${s.problema.trim()}.` : null,
    s.entrega.trim() ? `Entrega: ${s.entrega.trim()}.` : null,
    s.provas.trim() ? `Provas e diferenciais: ${s.provas.trim()}.` : null,
    s.precoModo === "nao_mencionar" || !s.precoTexto.trim()
      ? "Preço: não mencione valor nenhum; quem fala de preço é o vendedor."
      : `Preço cadastrado (única fonte de valores): ${s.precoTexto.trim()}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Canvas: nós do fluxo. Só existe campo editável que o orquestrador realmente executa.
// ---------------------------------------------------------------------------
export type NoTipo =
  | "agenda"
  | "buscar"
  | "filtrar"
  | "lista"
  | "abordar"
  | "esperar"
  | "qualificar"
  | "decisao"
  | "agendar"
  | "followup"
  | "recuperacao"
  | "transferir"
  | "devolver"
  | "pipeline"
  | "encerrar";

export type Regras = {
  raioKm: number;
  buscarContatosNoSite: boolean;
  exigirWhatsapp: boolean;
  apenasSemSite: boolean;
  notaMinima: number;
  mensagem: string;
  perguntas: string[];
  followupAtivo: boolean;
  followupTentativas: number;
  followupIntervaloDias: number;
  followupMensagem: string;
  recuperacaoAtiva: boolean;
  recuperacaoDias: number;
  recuperacaoMensagem: string;
  maxRespostas: number;
  exigirSite: boolean;
  exigirInstagram: boolean;
  /** 0 = quem já foi abordado nunca mais entra. */
  descansoDias: number;
  qualificarAtivo: boolean;
  agendarAtivo: boolean;
  /** Ramificação da decisão: quando há interesse, a IA segue ou o vendedor assume. */
  aoInteresse: "ia" | "vendedor";
};

export type CampoRegra = {
  chave: keyof Regras;
  rotulo: string;
  tipo: "numero" | "sim_nao" | "texto" | "lista" | "escolha";
  min?: number;
  max?: number;
  opcoes?: { valor: string; rotulo: string }[];
};

export type DefinicaoNo = {
  tipo: NoTipo;
  titulo: string;
  explicacao: string;
  campos: CampoRegra[];
  /** Onde a regra é configurada ou por que ela é fixa. */
  nota?: string;
  /** Etapa que pode ser retirada do fluxo: a chave liga e desliga a execução. */
  opcional?: "qualificarAtivo" | "agendarAtivo" | "followupAtivo" | "recuperacaoAtiva";
  /** Ramificações depois do nó, escritas a partir das regras atuais. */
  ramos?: (r: Regras) => { se: string; entao: string }[];
};

export const NOS: DefinicaoNo[] = [
  {
    tipo: "agenda",
    titulo: "Agenda semanal",
    explicacao: "Dia, nicho, cidade, quantidade, serviço, janela e vendedor.",
    campos: [],
    nota: "Configurada em Minha semana.",
  },
  {
    tipo: "buscar",
    titulo: "Buscar no Google Maps",
    explicacao: "No horário da janela, busca o nicho na cidade do dia, em fonte sem custo.",
    campos: [
      { chave: "raioKm", rotulo: "Raio em km (0 = o da cidade)", tipo: "numero", min: 0, max: 50 },
      { chave: "buscarContatosNoSite", rotulo: "Procurar contato no site", tipo: "sim_nao" },
    ],
  },
  {
    tipo: "filtrar",
    titulo: "Filtrar e pontuar",
    explicacao:
      "Descarta duplicado, descadastrado, quem já foi abordado e quem não passa nas regras.",
    campos: [
      { chave: "exigirWhatsapp", rotulo: "Exigir WhatsApp ou telefone", tipo: "sim_nao" },
      { chave: "apenasSemSite", rotulo: "Só empresas sem site", tipo: "sim_nao" },
      { chave: "exigirSite", rotulo: "Só empresas com site", tipo: "sim_nao" },
      { chave: "exigirInstagram", rotulo: "Só empresas com Instagram", tipo: "sim_nao" },
      {
        chave: "descansoDias",
        rotulo: "Dias de descanso de quem não respondeu (0 = nunca repetir)",
        tipo: "numero",
        min: 0,
        max: 365,
      },
      {
        chave: "notaMinima",
        rotulo: "Nota mínima (quando a fonte informa)",
        tipo: "numero",
        min: 0,
        max: 5,
      },
    ],
  },
  {
    tipo: "lista",
    titulo: "Criar lista do dia",
    explicacao: "Lista nomeada por data, nicho e serviço, com a origem registrada.",
    campos: [],
    nota: "Automático.",
  },
  {
    tipo: "abordar",
    titulo: "Abordar no WhatsApp",
    explicacao: "Primeira mensagem curta, sem link, com saída fácil, no ritmo seguro.",
    campos: [{ chave: "mensagem", rotulo: "Primeira mensagem", tipo: "texto" }],
    nota: "Só recebe quem tem autorização registrada. Ritmo e chips ficam na simulação.",
  },
  {
    tipo: "esperar",
    titulo: "Esperar resposta",
    explicacao: "Quem responde segue para a qualificação; quem não responde vai ao follow-up.",
    campos: [],
    nota: "O prazo é o intervalo do follow-up.",
    ramos: (r) => [
      { se: "Respondeu", entao: r.qualificarAtivo ? "Qualificar" : "Decisão" },
      {
        se: "Não respondeu",
        entao: r.followupAtivo
          ? `Follow-up em ${r.followupIntervaloDias} dia(s)`
          : r.recuperacaoAtiva
            ? `Recuperação em ${r.recuperacaoDias} dias`
            : "Encerrar",
      },
    ],
  },
  {
    tipo: "qualificar",
    titulo: "Qualificar",
    explicacao: "Até 3 perguntas essenciais; lê texto, áudio e imagem.",
    campos: [{ chave: "perguntas", rotulo: "Perguntas (uma por linha, até 3)", tipo: "lista" }],
    opcional: "qualificarAtivo",
  },
  {
    tipo: "decisao",
    titulo: "Decisão",
    explicacao: "Interessado, sem interesse, proposta, preço, pergunta específica ou parar.",
    campos: [
      {
        chave: "aoInteresse",
        rotulo: "Quando houver interesse",
        tipo: "escolha",
        opcoes: [
          { valor: "ia", rotulo: "A IA confirma, avisa o vendedor e segue" },
          { valor: "vendedor", rotulo: "Transferir em silêncio para o vendedor" },
        ],
      },
    ],
    nota: "Regra fixa: parar descadastra; sem interesse encerra sem descadastrar.",
    ramos: (r) => [
      {
        se: "Interessado",
        entao: r.aoInteresse === "vendedor" ? "Vendedor" : r.agendarAtivo ? "Agendar" : "Avisar",
      },
      { se: "Preço ou pergunta específica", entao: "Vendedor" },
      { se: "Sem interesse", entao: "Encerrar" },
      { se: "Pediu para parar", entao: "Descadastrar" },
    ],
  },
  {
    tipo: "agendar",
    titulo: "Agendar",
    explicacao: "Oferece até 3 horários livres da agenda interna e programa os lembretes.",
    campos: [],
    nota: "A disponibilidade do vendedor fica na Agenda. Sem este nó, quem combina horário é o vendedor.",
    opcional: "agendarAtivo",
  },
  {
    tipo: "followup",
    titulo: "Follow-up",
    explicacao: "Retoma quem não respondeu. Para na primeira resposta.",
    opcional: "followupAtivo",
    campos: [
      { chave: "followupTentativas", rotulo: "Tentativas", tipo: "numero", min: 1, max: 2 },
      {
        chave: "followupIntervaloDias",
        rotulo: "Dias entre tentativas",
        tipo: "numero",
        min: 1,
        max: 15,
      },
      { chave: "followupMensagem", rotulo: "Mensagem de follow-up", tipo: "texto" },
    ],
  },
  {
    tipo: "recuperacao",
    titulo: "Recuperação",
    explicacao: "Uma última retomada depois de um período longo sem resposta.",
    opcional: "recuperacaoAtiva",
    campos: [
      {
        chave: "recuperacaoDias",
        rotulo: "Dias depois do primeiro contato",
        tipo: "numero",
        min: 15,
        max: 90,
      },
      { chave: "recuperacaoMensagem", rotulo: "Mensagem de recuperação", tipo: "texto" },
    ],
  },
  {
    tipo: "transferir",
    titulo: "Transferir para o vendedor",
    explicacao: "Preço e pergunta específica: silenciosa, com alerta sem o número do lead.",
    campos: [],
    nota: "Regra fixa do sistema.",
  },
  {
    tipo: "devolver",
    titulo: "Devolver para a IA",
    explicacao: "O vendedor encerra a parte dele e a IA retoma com o histórico.",
    campos: [],
    nota: "Botão na conversa.",
  },
  {
    tipo: "pipeline",
    titulo: "Pipeline",
    explicacao: "O contato só entra depois de responder.",
    campos: [],
    nota: "Regra fixa do sistema.",
  },
  {
    tipo: "encerrar",
    titulo: "Encerrar",
    explicacao: "Não qualificado, descadastro, reunião marcada ou negociação.",
    campos: [
      {
        chave: "maxRespostas",
        rotulo: "Máximo de respostas da IA por conversa",
        tipo: "numero",
        min: 2,
        max: 20,
      },
    ],
  },
];

export const REGRAS_PADRAO: Regras = {
  raioKm: 0,
  buscarContatosNoSite: true,
  exigirWhatsapp: true,
  apenasSemSite: false,
  notaMinima: 0,
  mensagem:
    "Olá, {empresa}! Aqui é {agente}, da {minha_empresa}. Trabalhamos com {servico} em {cidade}. Posso te fazer uma pergunta rápida?",
  perguntas: [
    "Como chegam os clientes novos hoje",
    "Quem responde quando chega um interessado",
    "Quem decide esse tipo de investimento",
  ],
  followupAtivo: true,
  followupTentativas: 1,
  followupIntervaloDias: 3,
  followupMensagem:
    "{empresa}, só para não te deixar sem retorno: faz sentido conversarmos sobre {servico}?",
  recuperacaoAtiva: false,
  recuperacaoDias: 30,
  recuperacaoMensagem:
    "Olá, {empresa}. Falamos um tempo atrás sobre {servico}. O momento agora é outro?",
  maxRespostas: 8,
  exigirSite: false,
  exigirInstagram: false,
  descansoDias: 0,
  qualificarAtivo: true,
  agendarAtivo: true,
  aoInteresse: "ia",
};

export type ModeloFluxo = { id: string; nome: string; regras: Partial<Regras> };

export const MODELOS_DE_FLUXO: ModeloFluxo[] = [
  { id: "servico", nome: "Prospecção de serviço (genérico)", regras: {} },
  {
    id: "zero",
    nome: "Fluxo do zero (só o essencial)",
    regras: {
      qualificarAtivo: false,
      agendarAtivo: false,
      followupAtivo: false,
      recuperacaoAtiva: false,
    },
  },
  {
    id: "clinicas",
    nome: "Prospecção de clínicas",
    regras: {
      perguntas: [
        "Como os pacientes marcam consulta hoje",
        "Quem responde o WhatsApp fora do horário",
        "Quem decide esse tipo de investimento",
      ],
    },
  },
  {
    id: "imobiliarias",
    nome: "Prospecção de imobiliárias",
    regras: {
      perguntas: [
        "De onde vêm os interessados hoje",
        "Quanto tempo leva para um corretor responder",
        "Quem decide esse tipo de investimento",
      ],
    },
  },
  {
    id: "advogados",
    nome: "Prospecção de escritórios de advocacia",
    regras: {
      mensagem:
        "Olá, {empresa}. Aqui é {agente}, da {minha_empresa}. Atendemos escritórios em {cidade} com {servico}. Posso fazer uma pergunta?",
      perguntas: [
        "Como chegam os contatos novos hoje",
        "Quem faz a triagem desses contatos",
        "Quem decide esse tipo de investimento",
      ],
    },
  },
];

function num(v: unknown, padrao: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
}
const bool = (v: unknown, padrao: boolean) => (typeof v === "boolean" ? v : padrao);
const texto = (v: unknown, padrao: string) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 1000) : padrao;

/** Leitura segura do jsonb do fluxo: valor fora do limite volta para a faixa, nunca quebra. */
export function regrasDoFluxo(bruto: unknown): Regras {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const p = REGRAS_PADRAO;
  const perguntas = Array.isArray(o.perguntas)
    ? o.perguntas
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .slice(0, 3)
    : p.perguntas;
  return {
    raioKm: num(o.raioKm, p.raioKm, 0, 50),
    buscarContatosNoSite: bool(o.buscarContatosNoSite, p.buscarContatosNoSite),
    exigirWhatsapp: bool(o.exigirWhatsapp, p.exigirWhatsapp),
    apenasSemSite: bool(o.apenasSemSite, p.apenasSemSite),
    notaMinima: num(o.notaMinima, p.notaMinima, 0, 5),
    mensagem: texto(o.mensagem, p.mensagem),
    perguntas,
    followupAtivo: bool(o.followupAtivo, p.followupAtivo),
    followupTentativas: Math.trunc(num(o.followupTentativas, p.followupTentativas, 1, 2)),
    followupIntervaloDias: Math.trunc(num(o.followupIntervaloDias, p.followupIntervaloDias, 1, 15)),
    followupMensagem: texto(o.followupMensagem, p.followupMensagem),
    recuperacaoAtiva: bool(o.recuperacaoAtiva, p.recuperacaoAtiva),
    recuperacaoDias: Math.trunc(num(o.recuperacaoDias, p.recuperacaoDias, 15, 90)),
    recuperacaoMensagem: texto(o.recuperacaoMensagem, p.recuperacaoMensagem),
    maxRespostas: Math.trunc(num(o.maxRespostas, p.maxRespostas, 2, 20)),
    exigirSite: bool(o.exigirSite, p.exigirSite),
    exigirInstagram: bool(o.exigirInstagram, p.exigirInstagram),
    descansoDias: Math.trunc(num(o.descansoDias, p.descansoDias, 0, 365)),
    qualificarAtivo: bool(o.qualificarAtivo, p.qualificarAtivo),
    agendarAtivo: bool(o.agendarAtivo, p.agendarAtivo),
    aoInteresse: o.aoInteresse === "vendedor" ? "vendedor" : "ia",
  };
}

const TEM_LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|com\.br|net|br)\b)/i;

/** Primeira abordagem (e retomadas) sem link. */
export function erroNasMensagens(r: Regras): string | null {
  const mensagens: [string, string][] = [
    ["primeira mensagem", r.mensagem],
    ["mensagem de follow-up", r.followupMensagem],
    ["mensagem de recuperação", r.recuperacaoMensagem],
  ];
  for (const [nome, m] of mensagens) {
    if (TEM_LINK.test(m))
      return `Retire o link da ${nome}: link no primeiro contato gera bloqueio.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Mensagem: variação real por empresa e saída fácil sempre.
// ---------------------------------------------------------------------------
export type ContextoMensagem = {
  empresa: string;
  cidade: string;
  servico: string;
  agente: string;
  minhaEmpresa: string;
};

const ABERTURAS = ["Olá", "Oi", "Tudo bem"];
const SAIDAS = [
  "Se não fizer sentido, é só me dizer que não te escrevo mais.",
  "Caso prefira não receber mensagens, me avise que eu paro por aqui.",
  "Se não for o momento, pode me dizer e eu encerro.",
];

export function semente(textoBase: string): number {
  let h = 2166136261;
  for (let i = 0; i < textoBase.length; i++) {
    h ^= textoBase.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // mistura final: sementes vizinhas não podem dar sorteios vizinhos
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
}

export function preencherMensagem(modelo: string, c: ContextoMensagem): string {
  return modelo
    .replaceAll("{empresa}", c.empresa.trim() || "tudo bem")
    .replaceAll("{cidade}", c.cidade.trim())
    .replaceAll("{servico}", c.servico.trim())
    .replaceAll("{agente}", c.agente.trim() || "a equipe")
    .replaceAll("{minha_empresa}", c.minhaEmpresa.trim() || "nossa empresa");
}

// O texto do usuário já oferece a saída: não soma um segundo parágrafo de descadastro.
const JA_TEM_SAIDA =
  /(responda|digite|envie|mande|escreva)\s+["“']?(sair|parar|pare|stop)\b|n[ãa]o (quiser|quer|deseja) (mais )?receber|n[ãa]o te escrevo mais|que eu paro|eu encerro/i;

/** Mensagem final de uma empresa: abertura e saída variam; a mesma empresa recebe sempre igual. */
export function mensagemPara(modelo: string, c: ContextoMensagem): string {
  const s = semente(c.empresa);
  let corpo = preencherMensagem(modelo, c);
  corpo = corpo.replace(/^(olá|ola|oi)\b/i, ABERTURAS[s % ABERTURAS.length]);
  if (JA_TEM_SAIDA.test(corpo)) return corpo.trim();
  return `${corpo.trim()}\n\n${SAIDAS[(s >>> 8) % SAIDAS.length]}`;
}

// ---------------------------------------------------------------------------
// Ritmo de disparo
// ---------------------------------------------------------------------------
export type NomeRitmo = "conservador" | "normal" | "personalizado";

export type Ritmo = {
  nome: NomeRitmo;
  intervaloMinS: number;
  intervaloMaxS: number;
  blocoMin: number;
  blocoMax: number;
  pausaMinS: number;
  pausaMaxS: number;
  tetoChip: number;
  inicialChip: number;
  passoDia: number;
};

export const RITMOS: Record<"conservador" | "normal", Ritmo> = {
  conservador: {
    nome: "conservador",
    intervaloMinS: 360,
    intervaloMaxS: 720,
    blocoMin: 10,
    blocoMax: 12,
    pausaMinS: 1200,
    pausaMaxS: 2400,
    tetoChip: 30,
    inicialChip: 10,
    passoDia: 5,
  },
  normal: {
    nome: "normal",
    intervaloMinS: 180,
    intervaloMaxS: 480,
    blocoMin: 10,
    blocoMax: 15,
    pausaMinS: 1200,
    pausaMaxS: 2400,
    tetoChip: TETO_ABSOLUTO_CHIP,
    inicialChip: 20,
    passoDia: 5,
  },
};

/** Personalizado nunca fica sem intervalo, sem variação ou acima do teto do rodízio. */
export function ritmoEfetivo(
  nome: NomeRitmo,
  custom?: { intervaloMinS?: number; intervaloMaxS?: number; tetoChip?: number } | null,
): Ritmo {
  if (nome !== "personalizado") return RITMOS[nome] ?? RITMOS.conservador;
  const min = num(custom?.intervaloMinS, 180, 90, 1800);
  return {
    ...RITMOS.normal,
    nome: "personalizado",
    intervaloMinS: min,
    intervaloMaxS: num(custom?.intervaloMaxS, 480, min + 60, 3600),
    tetoChip: Math.trunc(num(custom?.tetoChip, TETO_ABSOLUTO_CHIP, 1, TETO_ABSOLUTO_CHIP)),
  };
}

/** Aquecimento: número sem histórico começa baixo e sobe a cada dia com envio. */
export function tetoDoChipHoje(ritmo: Ritmo, diasComHistorico: number): number {
  return Math.min(
    ritmo.tetoChip,
    ritmo.inicialChip + ritmo.passoDia * Math.max(0, diasComHistorico),
  );
}

const entre = (s: number, min: number, max: number) => min + (s % (max - min + 1));

/** Espera antes do próximo envio do chip, depois de `enviados` envios hoje. Aleatória mas estável:
 *  a mesma pergunta dá a mesma resposta, então tentar de novo não sorteia um intervalo menor. */
export function esperaDoChip(ritmo: Ritmo, chave: string, enviados: number): number {
  const s = semente(`${chave}:${enviados}`);
  // Tamanho do bloco também varia, fixo dentro do dia do chip.
  const bloco = entre(semente(chave), ritmo.blocoMin, ritmo.blocoMax);
  if (enviados > 0 && enviados % bloco === 0) return entre(s, ritmo.pausaMinS, ritmo.pausaMaxS);
  return entre(s, ritmo.intervaloMinS, ritmo.intervaloMaxS);
}

export type ChipPlano = { id: string; enviadosHoje: number; diasComHistorico: number };
export type EnvioPlanejado = { chipId: string; em: number };
export type Plano = { envios: EnvioPlanejado[]; sobra: number; porChip: Record<string, number> };

/** Distribui `total` abordagens entre os chips dentro da janela. O que não couber SOBRA:
 *  o intervalo nunca é comprimido para cumprir meta. */
export function planejarEnvios(
  total: number,
  chips: ChipPlano[],
  inicioMs: number,
  fimMs: number,
  ritmo: Ritmo,
  chaveDia: string,
): Plano {
  const estado = chips.map((c) => ({
    id: c.id,
    enviados: c.enviadosHoje,
    teto: tetoDoChipHoje(ritmo, c.diasComHistorico),
    // os chips não começam juntos
    livre: inicioMs + (semente(`${chaveDia}:${c.id}`) % ritmo.intervaloMinS) * 1000,
  }));
  const envios: EnvioPlanejado[] = [];
  const porChip: Record<string, number> = {};
  while (envios.length < total) {
    const chip = estado
      .filter((c) => c.enviados < c.teto && c.livre <= fimMs)
      .sort((a, b) => a.livre - b.livre)[0];
    if (!chip) break;
    envios.push({ chipId: chip.id, em: chip.livre });
    porChip[chip.id] = (porChip[chip.id] ?? 0) + 1;
    chip.enviados += 1;
    chip.livre += esperaDoChip(ritmo, `${chaveDia}:${chip.id}`, chip.enviados) * 1000;
  }
  return { envios, sobra: total - envios.length, porChip };
}

// ---------------------------------------------------------------------------
// Datas em Brasília (sem horário de verão desde 2019)
// ---------------------------------------------------------------------------
export function dataBrasilia(agora: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(agora);
}
export function horaBrasilia(agora: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(agora);
}
/** 0 = domingo. */
export function diaDaSemana(data: string): number {
  return new Date(`${data}T12:00:00-03:00`).getUTCDay();
}
export function instanteBrasilia(data: string, hhmm: string): number {
  return Date.parse(`${data}T${hhmm.slice(0, 5)}:00-03:00`);
}

export const NOME_DIA_SEMANA = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];
export const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];

// ---------------------------------------------------------------------------
// Semana e assinatura da simulação
// ---------------------------------------------------------------------------
export type DiaPlano = {
  diaSemana: number;
  nicho: string;
  cidade: string;
  uf: string;
  quantidade: number;
  servicoId: string | null;
  janelaInicio: string;
  janelaFim: string;
  vendedorId: string | null;
  pausado: boolean;
  bairro?: string;
};

export function diaCompleto(d: DiaPlano): boolean {
  return Boolean(d.nicho.trim() && d.cidade.trim() && d.servicoId && d.quantidade > 0);
}

export function erroNoDia(d: DiaPlano): string | null {
  if (!d.nicho.trim()) return "Escolha o nicho.";
  if (!d.cidade.trim()) return "Informe a cidade.";
  if (!d.servicoId) return "Escolha o serviço.";
  if (!(d.janelaInicio < d.janelaFim)) return "A janela precisa terminar depois de começar.";
  if (d.quantidade !== 50 && d.quantidade !== 100) return "A quantidade é 50 ou 100.";
  return null;
}

export type ConfigAssinada = {
  ritmo: NomeRitmo;
  custom?: unknown;
  chips: string[];
  agenteId: string | null;
  mensagem: string;
  somenteNumeros: string[];
};

/** O que foi conferido na simulação. Se mudar, é preciso simular de novo antes de sair mensagem.
 *  Pausar um dia não muda a assinatura. */
export function assinatura(semana: DiaPlano[], c: ConfigAssinada): string {
  const dias = semana
    .filter(diaCompleto)
    .sort((a, b) => a.diaSemana - b.diaSemana)
    .map((d) => [
      d.diaSemana,
      d.nicho.trim(),
      d.cidade.trim(),
      d.uf,
      d.quantidade,
      d.servicoId,
      d.janelaInicio.slice(0, 5),
      d.janelaFim.slice(0, 5),
      d.vendedorId,
      ...(d.bairro?.trim() ? [d.bairro.trim()] : []),
    ]);
  return JSON.stringify([
    dias,
    c.ritmo,
    c.ritmo === "personalizado" ? (c.custom ?? null) : null,
    [...c.chips].sort(),
    c.agenteId,
    c.mensagem,
    [...c.somenteNumeros].sort(),
  ]);
}

// ---------------------------------------------------------------------------
// Quem pode ser abordado
// ---------------------------------------------------------------------------
export type LeadBase = {
  whatsapp?: string | null;
  phone?: string | null;
  website?: string | null;
  rating?: number | null;
  whatsapp_opt_in?: boolean | null;
  whatsapp_opt_in_at?: string | null;
  whatsapp_consent_source?: string | null;
  whatsapp_consent_purpose?: string | null;
  whatsapp_opt_out?: boolean | null;
  last_contacted_at?: string | null;
  instagram_url?: string | null;
};

/** Últimos 8 dígitos: iguala número com e sem 55 e com e sem o 9. */
export function finalDoNumero(n: string | null | undefined): string {
  return String(n ?? "")
    .replace(/\D/g, "")
    .slice(-8);
}

export function passaNoFiltro(l: LeadBase, r: Regras): boolean {
  if (r.exigirWhatsapp && finalDoNumero(l.whatsapp ?? l.phone).length < 8) return false;
  if (r.apenasSemSite && l.website) return false;
  if (r.exigirSite && !l.website) return false;
  if (r.exigirInstagram && !l.instagram_url) return false;
  // nota ausente não reprova: a fonte gratuita não traz avaliação
  if (r.notaMinima > 0 && typeof l.rating === "number" && l.rating < r.notaMinima) return false;
  return true;
}

export type MotivoForaDaAbordagem =
  "descadastrado" | "ja_abordado" | "fora_do_filtro" | "fora_do_teste" | "sem_autorizacao";

export function motivoFora(
  l: LeadBase,
  r: Regras,
  somenteNumeros: string[],
): MotivoForaDaAbordagem | null {
  if (l.whatsapp_opt_out) return "descadastrado";
  if (somenteNumeros.length) {
    // Modo de teste: só os números informados, mesmo que já tenham sido abordados antes.
    const fim = finalDoNumero(l.whatsapp ?? l.phone);
    if (!somenteNumeros.some((n) => finalDoNumero(n) === fim)) return "fora_do_teste";
  } else {
    const descansou =
      r.descansoDias > 0 &&
      Date.now() - Date.parse(l.last_contacted_at ?? "") >= r.descansoDias * 86400_000;
    if (l.last_contacted_at && !descansou) return "ja_abordado";
    if (!passaNoFiltro(l, r)) return "fora_do_filtro";
  }
  if (
    !l.whatsapp_opt_in ||
    !l.whatsapp_opt_in_at ||
    !l.whatsapp_consent_source?.trim() ||
    !l.whatsapp_consent_purpose?.trim()
  )
    return "sem_autorizacao";
  return null;
}

/** Chip cujo número é um dos contatos de teste faz o papel do cliente: nunca envia. */
export function ehChipDoTeste(numero: string, somenteNumeros: string[]): boolean {
  const fim = finalDoNumero(numero);
  return fim.length === 8 && somenteNumeros.some((n) => finalDoNumero(n) === fim);
}

/** Respondeu = mensagem do contato depois da abordagem. Sem abordagem, qualquer mensagem dele. */
export function respondeuDepois(recebidasEm: string[], abordadoEm: string | null): boolean {
  if (!abordadoEm) return recebidasEm.length > 0;
  const corte = Date.parse(abordadoEm);
  return recebidasEm.some((em) => Date.parse(em) >= corte);
}

/** Serviço de site prioriza quem não tem site; os demais priorizam contato e reputação. */
export function pontosPorServico(l: LeadBase, ehSite: boolean): number {
  let pontos = finalDoNumero(l.whatsapp ?? l.phone).length === 8 ? 40 : 0;
  if (ehSite) pontos += l.website ? 0 : 50;
  else pontos += l.website ? 20 : 10;
  if (typeof l.rating === "number") pontos += Math.round(l.rating * 2);
  return pontos;
}

// ---------------------------------------------------------------------------
// Disjuntor e saúde do chip
// ---------------------------------------------------------------------------
export type Sinais = {
  tentativasHoje: number;
  errosHoje: number;
  aceitosMaduros: number;
  entreguesMaduros: number;
  descadastrosHoje: number;
  recusasHoje: number;
  campanhaAutoPausada: string | null;
  chipsSaudaveis: number;
};

export function motivoDoFreio(s: Sinais): string | null {
  if (s.campanhaAutoPausada) return `Erro repetido no envio (${s.campanhaAutoPausada}).`;
  if (s.errosHoje >= 3 && s.errosHoje / Math.max(1, s.tentativasHoje) > 0.2)
    return "Muitos erros de envio hoje.";
  if (s.descadastrosHoje >= 3) return "Três ou mais pedidos para parar hoje.";
  if (s.recusasHoje >= 5) return "Muitas respostas negativas hoje.";
  if (s.aceitosMaduros >= 10 && s.entreguesMaduros / s.aceitosMaduros < 0.5)
    return "Queda de entrega: menos da metade das mensagens chegou.";
  if (s.chipsSaudaveis === 0) return "Nenhum número saudável no rodízio.";
  return null;
}

export type EstadoChip = "aquecendo" | "saudavel" | "em_pausa" | "em_risco" | "fora";

export function estadoDoChip(c: {
  naRotacao: boolean;
  conectado: boolean;
  saudavel: boolean;
  errosHoje: number;
  descadastrosHoje: number;
  diasComHistorico: number;
  enviadosHoje: number;
  ritmo: Ritmo;
}): EstadoChip {
  if (!c.naRotacao || !c.conectado) return "fora";
  if (!c.saudavel || c.errosHoje >= 3 || c.descadastrosHoje >= 3) return "em_risco";
  const teto = tetoDoChipHoje(c.ritmo, c.diasComHistorico);
  if (c.enviadosHoje >= teto) return "em_pausa";
  return teto < c.ritmo.tetoChip ? "aquecendo" : "saudavel";
}

// ---------------------------------------------------------------------------
// Estado do lead: um só, visível, calculado a partir do que aconteceu de verdade.
// ---------------------------------------------------------------------------
export const ESTADOS_LEAD = {
  captado: "Captado",
  pronto: "Pronto para abordar",
  abordado: "Abordado",
  respondeu: "Respondeu",
  em_qualificacao: "Em qualificação",
  qualificado: "Qualificado",
  reuniao_marcada: "Reunião marcada",
  em_negociacao: "Em negociação",
  nao_qualificado: "Não qualificado",
  sem_resposta: "Sem resposta",
  descadastrado: "Descadastrado",
  bloqueado: "Cliente ou já abordado",
} as const;
export type EstadoLead = keyof typeof ESTADOS_LEAD;
export type Comando = "orquestrador" | "ia" | "vendedor" | "usuario";

export type FatosDoLead = {
  optOut: boolean;
  statusPipeline: string | null;
  jaContatadoAntes: boolean;
  enviado: boolean;
  retomadas: number;
  respostas: number;
  respostasDaIa: number;
  humanoNaConversa: boolean;
  reuniaoFutura: boolean;
  /** Motivo pelo qual não pode ser abordado agora; null = pode. */
  motivoFora: MotivoForaDaAbordagem | null;
};

export function estadoDoLead(f: FatosDoLead): {
  estado: EstadoLead;
  motivo: string;
  comando: Comando;
} {
  const r = (estado: EstadoLead, motivo: string, comando: Comando) => ({ estado, motivo, comando });
  if (f.optOut) return r("descadastrado", "Pediu para não receber mensagens", "ia");
  if (f.statusPipeline === "won") return r("bloqueado", "Virou cliente", "usuario");
  if (f.statusPipeline === "lost") return r("nao_qualificado", "Disse não ou foi descartado", "ia");
  if (f.reuniaoFutura) return r("reuniao_marcada", "Reunião na agenda", "ia");
  if (f.humanoNaConversa) return r("em_negociacao", "Vendedor assumiu a conversa", "vendedor");
  if (f.statusPipeline === "proposta_enviada")
    return r("em_negociacao", "Proposta enviada", "usuario");
  if (f.statusPipeline === "meeting") return r("qualificado", "Interesse confirmado", "ia");
  if (f.respostas > 0)
    return f.respostasDaIa > 0
      ? r("em_qualificacao", "IA coletando o essencial", "ia")
      : r("respondeu", "Respondeu a abordagem", "orquestrador");
  if (f.enviado)
    return f.retomadas > 0
      ? r("sem_resposta", `${f.retomadas} retomada(s) sem resposta`, "orquestrador")
      : r("abordado", "Primeira mensagem enviada", "orquestrador");
  if (f.motivoFora === "ja_abordado" || f.jaContatadoAntes)
    return r("bloqueado", "Já abordado antes", "orquestrador");
  if (f.motivoFora === null) return r("pronto", "Passou nos filtros e tem autorização", "usuario");
  const porque = {
    descadastrado: "Descadastrado",
    ja_abordado: "Já abordado antes",
    fora_do_filtro: "Não passou nos filtros",
    fora_do_teste: "Fora do modo de teste",
    sem_autorizacao: "Sem autorização registrada",
  }[f.motivoFora];
  return r("captado", porque, "orquestrador");
}

// ---------------------------------------------------------------------------
// Relatórios e sugestão de semana
// ---------------------------------------------------------------------------
export type LinhaRelatorio = {
  nicho: string;
  servico: string;
  cidade: string;
  vendedor: string;
  data: string;
  /** Trazido pela busca (ou que chamou primeiro) naquela data; contato cadastrado à mão não conta. */
  captado: boolean;
  abordado: boolean;
  respondeu: boolean;
  qualificado: boolean;
  reuniao: boolean;
  descadastrou: boolean;
  /** Hora (0 a 23, Brasília) do envio que teve resposta. */
  horaEnvio: number | null;
};

export type Grupo = {
  nome: string;
  captados: number;
  abordados: number;
  responderam: number;
  qualificados: number;
  reunioes: number;
  descadastros: number;
};

export type Dimensao = "data" | "nicho" | "servico" | "cidade" | "vendedor";

export function agrupar(linhas: LinhaRelatorio[], por: Dimensao): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const l of linhas) {
    const nome = l[por] || "Não informado";
    const g = grupos.get(nome) ?? {
      nome,
      captados: 0,
      abordados: 0,
      responderam: 0,
      qualificados: 0,
      reunioes: 0,
      descadastros: 0,
    };
    g.captados += Number(l.captado);
    g.abordados += Number(l.abordado);
    g.responderam += Number(l.abordado && l.respondeu);
    g.qualificados += Number(l.qualificado);
    g.reunioes += Number(l.reuniao);
    g.descadastros += Number(l.descadastrou);
    grupos.set(nome, g);
  }
  return [...grupos.values()].sort((a, b) =>
    por === "data"
      ? b.nome.localeCompare(a.nome)
      : b.reunioes - a.reunioes || b.responderam - a.responderam,
  );
}

/** Abaixo disso não há amostra: melhor não sugerir nada do que sugerir ruído. */
export const AMOSTRA_MINIMA = 20;

export function sugestoes(linhas: LinhaRelatorio[]) {
  const nichos = agrupar(linhas, "nicho")
    .filter((g) => g.abordados >= AMOSTRA_MINIMA)
    .map((g) => ({
      nicho: g.nome,
      taxaResposta: Math.round((g.responderam / g.abordados) * 100),
      reunioes: g.reunioes,
    }))
    .sort((a, b) => b.reunioes - a.reunioes || b.taxaResposta - a.taxaResposta)
    .slice(0, 3);
  const horas = new Map<number, { enviados: number; respostas: number }>();
  for (const l of linhas) {
    if (l.horaEnvio === null) continue;
    const h = horas.get(l.horaEnvio) ?? { enviados: 0, respostas: 0 };
    h.enviados++;
    h.respostas += Number(l.abordado && l.respondeu);
    horas.set(l.horaEnvio, h);
  }
  const melhor = [...horas.entries()]
    .filter(([, h]) => h.enviados >= AMOSTRA_MINIMA)
    .sort((a, b) => b[1].respostas / b[1].enviados - a[1].respostas / a[1].enviados)[0];
  return { nichos, melhorHora: melhor ? melhor[0] : null };
}
