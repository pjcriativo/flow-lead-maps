// Agentes prontos do WhatsApp, um por área. Funções PURAS (testáveis sem rede).
//
// Nas mensagens, {agente}, {minha_empresa} e {oferta} são preenchidos por quem usa o agente.
// Já {{nome}} fica para o envio trocar pelos dados de cada lead. Só entram aqui variáveis que o
// envio de fato substitui: {{nome}} (e {{empresa}}, {{cargo}}, {{telefone}}).
import type { SdrAutonomoConfig } from "./ai-prospeccao";
import type { WaScriptCategoria } from "@/services/whatsapp";

export type DadosDoAgente = {
  nomeAgente: string;
  minhaEmpresa: string;
  oferta: string;
};

export type BalaoPrevia = { de: "agente" | "cliente"; texto: string };

export type WaAgente = {
  id: WaScriptCategoria;
  area: string;
  nome: string;
  promessa: string;
  paraQuem: string;
  perguntas: string[];
  objetivo: string;
  nunca: string;
  tom: SdrAutonomoConfig["tone"];
  objecoes: string;
  abertura: string;
  conversa: BalaoPrevia[];
  /** true: o agente abre a conversa e pode ser usado numa campanha de disparo. */
  disparo: boolean;
  /** O que ainda não funciona sozinho. Aparece no cartão. */
  emBreve?: string;
};

export const AGENTES_WA: WaAgente[] = [
  {
    id: "boas_vindas",
    area: "Boas-vindas",
    nome: "Recepcionista que Acolhe",
    promessa:
      "Recebe quem chamou, entende o que a pessoa precisa e direciona sem deixar esperando.",
    paraQuem: "Quem manda a primeira mensagem para a sua empresa.",
    perguntas: ["O que procura", "Urgência", "Cidade", "Melhor horário para retorno"],
    objetivo:
      "Acolher, registrar a necessidade e passar para qualificação ou atendimento humano com resumo.",
    nunca: "Prometer preço, prazo ou resultado sem base cadastrada.",
    tom: "amigavel",
    objecoes:
      "Se a pessoa só quer preço: dizer que, para não passar um valor errado, precisa antes de uma informação de contexto.",
    abertura:
      "Olá, {{nome}}. Aqui é {agente}, da {minha_empresa}. Que bom que você chamou. Me conta rapidinho: o que você está procurando em {oferta}?",
    conversa: [
      { de: "cliente", texto: "Oi, vi vocês e queria saber mais." },
      {
        de: "agente",
        texto:
          "Que bom que você chamou. Aqui é {agente}, da {minha_empresa}. Me conta rapidinho: o que você está procurando?",
      },
      { de: "cliente", texto: "Quanto custa?" },
      {
        de: "agente",
        texto:
          "Para não te passar um valor errado, me confirma só para quando você precisa? Com isso eu já te direciono certinho.",
      },
    ],
    disparo: false,
    emBreve: "Responder sozinho quem chama",
  },
  {
    id: "qualificacao",
    area: "Qualificação",
    nome: "SDR que Qualifica e Agenda",
    promessa:
      "Conversa com a lista captada, descobre quem tem perfil e propõe reunião a quem vale a pena.",
    paraQuem: "Empresas da sua lista que ainda não falaram com você.",
    perguntas: [
      "Como chegam os clientes novos hoje",
      "Quem cuida do WhatsApp quando chega um interessado",
      "Se chegasse mais gente toda semana, conseguiriam atender",
      "Quem decide esse tipo de investimento",
    ],
    objetivo:
      "Agendar uma conversa de vinte minutos, ou encerrar com educação e registrar o motivo.",
    nunca: "Falar preço sem base cadastrada nem insistir depois de uma recusa.",
    tom: "consultivo",
    objecoes:
      "Já tenho agência: acolher e perguntar o que está funcionando hoje. Manda por e-mail: dizer que manda um resumo curto e perguntar se pode confirmar em uma conversa de vinte minutos. Está caro: voltar para o problema e o custo de não resolver.",
    abertura:
      "Olá, {{nome}}. Aqui é {agente}, da {minha_empresa}. Trabalhamos com {oferta}. Posso fazer duas perguntas rápidas para ver se faz sentido para vocês? Se não for o momento, é só me dizer que eu encerro por aqui.",
    conversa: [
      {
        de: "agente",
        texto:
          "Olá! Aqui é {agente}, da {minha_empresa}. Posso fazer duas perguntas rápidas? Se não for o momento, é só me dizer.",
      },
      { de: "cliente", texto: "Pode perguntar." },
      { de: "agente", texto: "Hoje, como chegam os clientes novos de vocês?" },
      { de: "cliente", texto: "Quase tudo por indicação." },
      {
        de: "agente",
        texto:
          "Entendi. Se chegasse mais gente interessada toda semana, vocês conseguiriam atender?",
      },
    ],
    disparo: true,
  },
  {
    id: "follow_up",
    area: "Follow-up",
    nome: "Agente que Retoma sem Irritar",
    promessa: "Volta em quem conversou e sumiu, com ângulo novo e limite claro.",
    paraQuem: "Quem já recebeu sua mensagem e não respondeu.",
    perguntas: ["Prefere uma conversa rápida ou um resumo por aqui"],
    objetivo: "Retomar a conversa ou encerrar com educação.",
    nunca:
      "Insistir após recusa, mandar áudio, link ou PDF sem permissão, ou escrever de madrugada.",
    tom: "amigavel",
    objecoes: "Se disser que não tem interesse, agradecer, encerrar e não escrever de novo.",
    abertura:
      "{{nome}}, só para eu não te deixar sem retorno: você prefere que eu te mostre {oferta} numa conversa rápida ou prefere receber um resumo por aqui?",
    conversa: [
      {
        de: "agente",
        texto:
          "Só para eu não te deixar sem retorno: prefere uma conversa rápida ou um resumo por aqui?",
      },
      { de: "cliente", texto: "Agora não dá." },
      {
        de: "agente",
        texto:
          "Sem problema. Vou encerrar por aqui para não te incomodar. Se fizer sentido depois, é só me chamar nesta conversa.",
      },
    ],
    disparo: true,
    emBreve: "Repetir sozinho nos dias seguintes (cadência automática)",
  },
  {
    id: "agendamento",
    area: "Agendamento",
    nome: "Agente que Marca e Confirma",
    promessa: "Transforma interesse em horário marcado e confirmado.",
    paraQuem: "Quem demonstrou interesse e precisa escolher um horário.",
    perguntas: ["Qual horário fica melhor", "Nome e melhor número"],
    objetivo: "Marcar o horário, confirmar e deixar fácil remarcar.",
    nunca: "Inventar horário ou prometer duração diferente da cadastrada.",
    tom: "direto",
    objecoes: "Se nenhum horário servir, perguntar qual dia e período funcionam melhor.",
    abertura:
      "Perfeito, {{nome}}. Qual dia e horário ficam melhores para conversarmos sobre {oferta}?",
    conversa: [
      { de: "cliente", texto: "Quero marcar sim." },
      { de: "agente", texto: "Perfeito. Qual dia e horário ficam melhores para você?" },
      { de: "cliente", texto: "Quinta de manhã." },
      {
        de: "agente",
        texto:
          "Anotado. Vou confirmar a agenda com a equipe e já te retorno. Se precisar mudar, é só me responder aqui.",
      },
    ],
    disparo: false,
    emBreve: "Confirmar sozinho e enviar lembretes",
  },
  {
    id: "recuperacao",
    area: "Recuperação",
    nome: "Agente que Traz de Volta",
    promessa: "Reativa quem pediu orçamento, sumiu ou já foi cliente, sem parecer cobrança.",
    paraQuem: "Contatos antigos que já conversaram com você.",
    perguntas: ["O que travou na época", "O momento agora é outro", "Quem decide hoje"],
    objetivo: "Abrir nova conversa ou encerrar limpo, sempre com saída fácil.",
    nunca: "Gerar culpa, criar urgência falsa ou inventar desconto.",
    tom: "consultivo",
    objecoes: "Se disser que não é o momento, perguntar quando faz sentido e respeitar a resposta.",
    abertura:
      "Olá, {{nome}}. Aqui é {agente}, da {minha_empresa}. A gente conversou um tempo atrás sobre {oferta}. Mudou alguma coisa por aí ou ainda faz sentido retomar?",
    conversa: [
      {
        de: "agente",
        texto: "Olá! A gente conversou um tempo atrás sobre {oferta}. Ainda faz sentido retomar?",
      },
      { de: "cliente", texto: "Na época ficou pesado no orçamento." },
      { de: "agente", texto: "Entendo. O momento agora é outro, ou ainda pesa?" },
    ],
    disparo: true,
  },
  {
    id: "atendimento",
    area: "Atendimento",
    nome: "Agente que Responde e Resolve",
    promessa: "Responde dúvidas do dia a dia e chama uma pessoa quando sai do roteiro.",
    paraQuem: "Clientes com dúvidas sobre o que você já oferece.",
    perguntas: ["Qual é a dúvida", "Confirmação de data, valor ou nome entendido"],
    objetivo: "Resolver a dúvida ou passar para uma pessoa com resumo.",
    nunca:
      "Inventar preço, prazo, disponibilidade, diagnóstico ou análise de caso (saúde e jurídico).",
    tom: "executivo",
    objecoes: "Se não souber, dizer que vai confirmar com a equipe e avisar uma pessoa.",
    abertura: "Olá, {{nome}}. Aqui é {agente}, da {minha_empresa}. Como posso te ajudar?",
    conversa: [
      { de: "cliente", texto: "Vocês atendem aos sábados?" },
      {
        de: "agente",
        texto:
          "Vou confirmar com a equipe para não te passar informação errada. Já te retorno por aqui.",
      },
    ],
    disparo: false,
    emBreve: "Responder sozinho com a base da empresa",
  },
];

export function preencher(texto: string, dados: DadosDoAgente): string {
  return texto
    .replaceAll("{agente}", dados.nomeAgente.trim() || "a equipe")
    .replaceAll("{minha_empresa}", dados.minhaEmpresa.trim() || "nossa empresa")
    .replaceAll("{oferta}", dados.oferta.trim() || "nossos serviços");
}

/** Instruções que o SDR recebe junto do roteiro (campo ai_prompt da campanha). */
export function promptDoAgente(agente: WaAgente, dados: DadosDoAgente): string {
  return [
    `Você atende pela empresa ${dados.minhaEmpresa.trim()} como "${agente.nome}".`,
    `Objetivo: ${agente.objetivo}`,
    `Faça uma pergunta por vez.`,
    `Nunca: ${agente.nunca}`,
    "Não invente preço, prazo, horário ou resultado. Se a pessoa recusar, agradeça e encerre.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Treinamento do agente: cada conta tem a SUA cópia editável de cada modelo. O modelo base (acima)
// nunca muda; a cópia guarda campos simples e o system prompt final que a IA realmente usa.
// ---------------------------------------------------------------------------

export const MAX_PERGUNTAS_TREINAMENTO = 3;
export const MAX_PROMPT = 12000;

export type TreinamentoCampos = {
  nomeAgente: string;
  minhaEmpresa: string;
  oferta: string;
  /** Serviços e preços cadastrados: o ÚNICO lugar de onde o agente pode tirar valores. */
  servicosPrecos: string;
  tom: SdrAutonomoConfig["tone"];
  /** No máximo 3 perguntas essenciais. */
  perguntas: string[];
  objecoes: string;
  quandoTransferir: string;
  regraAgenda: string;
  /** Roteiro salvo em Meus roteiros que o agente deve seguir (cópia do texto). */
  roteiro: string;
};

export const TRANSFERIR_PADRAO =
  "Quando a pessoa pedir preço ou valor, fizer uma pergunta específica que o treinamento não cobre, ou pedir para falar com uma pessoa.";
export const AGENDA_PADRAO =
  "Ofereça no máximo 3 horários livres da agenda. Só confirme um horário que esteja entre os livres informados.";

/** Treinamento de partida de um modelo, com o que a conta já informou. */
export function treinamentoPadrao(
  agente: WaAgente,
  dados: Partial<DadosDoAgente> = {},
): TreinamentoCampos {
  return {
    nomeAgente: (dados.nomeAgente ?? "").trim(),
    minhaEmpresa: (dados.minhaEmpresa ?? "").trim(),
    oferta: (dados.oferta ?? "").trim(),
    servicosPrecos: "",
    tom: agente.tom,
    perguntas: agente.perguntas.slice(0, MAX_PERGUNTAS_TREINAMENTO),
    objecoes: agente.objecoes,
    quandoTransferir: TRANSFERIR_PADRAO,
    regraAgenda: AGENDA_PADRAO,
    roteiro: "",
  };
}

function linhaSe(rotulo: string, valor: string): string | null {
  const v = valor.trim();
  return v ? `${rotulo}: ${v}` : null;
}

/** Linha do prompt quando o campo de preços está vazio. */
export const SEM_PRECOS = "Não há preços cadastrados: não cite valor nenhum.";

/** System prompt composto dos campos simples. Preço só do cadastro, nunca inventado. */
export function promptDoTreinamento(agente: WaAgente, c: TreinamentoCampos): string {
  const perguntas = c.perguntas
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, MAX_PERGUNTAS_TREINAMENTO);
  const cadastro = c.servicosPrecos.trim();
  return [
    `Você atende pela empresa ${c.minhaEmpresa.trim() || "do cliente"} como "${agente.nome}".`,
    linhaSe("Seu nome", c.nomeAgente),
    linhaSe("Oferta", c.oferta),
    `Tom de voz: ${c.tom}.`,
    `Objetivo: ${agente.objetivo}`,
    perguntas.length
      ? `Perguntas de qualificação (no máximo ${MAX_PERGUNTAS_TREINAMENTO}, uma por vez, sem repetir o que a pessoa já disse): ${perguntas.map((p, i) => `${i + 1}) ${p}`).join("; ")}.`
      : null,
    linhaSe("Como contornar objeções", c.objecoes),
    cadastro
      ? `Serviços e preços cadastrados (única fonte de valores):\n${cadastro}`
      : SEM_PRECOS,
    "Preço: só use valores que estejam no cadastro acima. Nunca invente preço, prazo, desconto ou resultado.",
    c.roteiro.trim()
      ? `Roteiro da empresa (siga a ordem, o vocabulário e os argumentos; adapte ao que a pessoa disser, sem mandar tudo de uma vez nem repetir o que já foi dito):\n${c.roteiro.trim()}`
      : null,
    linhaSe("Quando passar para uma pessoa", c.quandoTransferir || TRANSFERIR_PADRAO),
    linhaSe("Agenda", c.regraAgenda || AGENDA_PADRAO),
    `Nunca: ${agente.nunca}`,
    "Se a pessoa recusar, agradeça e encerre.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Leitura segura dos campos guardados (a coluna é jsonb livre). */
export function camposDoBanco(agente: WaAgente, bruto: unknown): TreinamentoCampos {
  const base = treinamentoPadrao(agente);
  if (!bruto || typeof bruto !== "object") return base;
  const o = bruto as Record<string, unknown>;
  const txt = (k: string, padrao: string) => (typeof o[k] === "string" ? (o[k] as string) : padrao);
  const tons: SdrAutonomoConfig["tone"][] = ["consultivo", "direto", "amigavel", "executivo"];
  const tom = tons.includes(o.tom as SdrAutonomoConfig["tone"])
    ? (o.tom as SdrAutonomoConfig["tone"])
    : base.tom;
  return {
    nomeAgente: txt("nomeAgente", base.nomeAgente),
    minhaEmpresa: txt("minhaEmpresa", base.minhaEmpresa),
    oferta: txt("oferta", base.oferta),
    servicosPrecos: txt("servicosPrecos", base.servicosPrecos),
    tom,
    perguntas: Array.isArray(o.perguntas)
      ? o.perguntas
          .filter((p): p is string => typeof p === "string")
          .slice(0, MAX_PERGUNTAS_TREINAMENTO)
      : base.perguntas,
    objecoes: txt("objecoes", base.objecoes),
    quandoTransferir: txt("quandoTransferir", base.quandoTransferir),
    regraAgenda: txt("regraAgenda", base.regraAgenda),
    roteiro: txt("roteiro", base.roteiro),
  };
}

/** Campanha a partir do agente treinado da conta (o prompt vem do treinamento salvo). */
export function campanhaDoTreinamento(
  agente: WaAgente,
  c: TreinamentoCampos,
  prompt: string,
  base: SdrAutonomoConfig,
) {
  const dados = { nomeAgente: c.nomeAgente, minhaEmpresa: c.minhaEmpresa, oferta: c.oferta };
  return {
    nome: agente.nome,
    initialMessage: preencher(agente.abertura, dados),
    aiPrompt: prompt,
    sdrConfig: {
      ...base,
      sdr_name: c.nomeAgente.trim() || base.sdr_name,
      company_offer: c.oferta.trim() || base.company_offer,
      tone: c.tom,
      qualification_questions: c.perguntas
        .filter((p) => p.trim())
        .map((p, i) => `${i + 1}) ${p.trim()}`)
        .join("; "),
      objections: c.objecoes,
    } satisfies SdrAutonomoConfig,
  };
}

/** Tudo que a campanha com IA precisa para sair com este agente. */
export function campanhaDoAgente(agente: WaAgente, dados: DadosDoAgente, base: SdrAutonomoConfig) {
  return {
    nome: agente.nome,
    initialMessage: preencher(agente.abertura, dados),
    aiPrompt: promptDoAgente(agente, dados),
    sdrConfig: {
      ...base,
      sdr_name: dados.nomeAgente.trim(),
      company_offer: dados.oferta.trim(),
      tone: agente.tom,
      qualification_questions: agente.perguntas.map((p, i) => `${i + 1}) ${p}`).join("; "),
      objections: agente.objecoes,
    } satisfies SdrAutonomoConfig,
  };
}

export type CampanhaDoAgente = ReturnType<typeof campanhaDoAgente> & {
  /** Agente treinado da conta que responde nesta campanha (vale o treinamento salvo dele). */
  agenteContaId?: string;
};
