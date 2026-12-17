// Preços oficiais da OpenAI (camada padrão, contexto curto), em US$ por 1M de tokens.
// Fonte: developers.openai.com/api/docs/pricing e /deprecations. Ao mudar, atualize a data.
// Sem I/O: usado pelas Edges e pela tela.
export const PRECOS_CONSULTADOS_EM = "17/12/2026";
export const PRECOS_FONTE = "developers.openai.com/api/docs/pricing";

export type PrecoOficial = { entrada: number; cache: number; saida: number };

export const PRECOS_OPENAI: Record<string, PrecoOficial> = {
  "gpt-6.3-astra": { entrada: 8, cache: 0.4, saida: 40 },
  "gpt-6.2-astra": { entrada: 8, cache: 0.4, saida: 40 },
  "gpt-6-astra": { entrada: 10, cache: 1, saida: 50 },
  "gpt-6.2-sol": { entrada: 2, cache: 0.1, saida: 10 },
  "gpt-6.1-sol": { entrada: 2, cache: 0.1, saida: 10 },
  "gpt-6-sol": { entrada: 2, cache: 0.2, saida: 10 },
  "gpt-6.1-terra": { entrada: 1, cache: 0.05, saida: 5 },
  "gpt-6-luna": { entrada: 0.1, cache: 0.01, saida: 0.5 },
  "gpt-5.6-luna": { entrada: 0.2, cache: 0.02, saida: 1.2 },
  "gpt-4.1": { entrada: 2, cache: 0.5, saida: 8 },
  "gpt-4.1-mini": { entrada: 0.4, cache: 0.1, saida: 1.6 },
  "gpt-4o": { entrada: 2.5, cache: 1.25, saida: 10 },
  "gpt-4o-mini": { entrada: 0.15, cache: 0.075, saida: 0.6 },
};

/** Desligamento anunciado pela OpenAI (AAAA-MM-DD). */
export const DESLIGAMENTOS: Record<string, string> = {
  "gpt-4o": "2027-01-14",
  "gpt-4o-mini": "2027-01-14",
  "gpt-4.1": "2027-01-14",
  "gpt-4.1-mini": "2027-01-14",
  "gpt-5.1": "2027-04-01",
  "gpt-5.4-nano": "2027-04-01",
};

/** Os modelos atuais, do mais forte ao mais barato. */
export const MODELOS_RECOMENDADOS = [
  "gpt-6.3-astra",
  "gpt-6.2-sol",
  "gpt-6.1-terra",
  "gpt-6-luna",
] as const;

/** Tira a data do snapshot: "gpt-4.1-2025-04-14" → "gpt-4.1". */
const familia = (id: string) => id.replace(/-\d{4}-\d{2}-\d{2}$/, "");

export const precoOficial = (id: string): PrecoOficial | null => PRECOS_OPENAI[familia(id)] ?? null;

export const desligamentoDe = (id: string): string | null => DESLIGAMENTOS[familia(id)] ?? null;

export type UsoTokens = { entrada: number; cache: number; saida: number };

/** Lê o bloco `usage` do chat/completions. */
export function lerUso(usage: unknown): UsoTokens {
  const u = (usage ?? {}) as {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
  return {
    entrada: Number(u.prompt_tokens ?? 0),
    cache: Number(u.prompt_tokens_details?.cached_tokens ?? 0),
    saida: Number(u.completion_tokens ?? 0),
  };
}

/** Custo da chamada em US$. null quando o preço do modelo é desconhecido (nunca chuta). */
export function custoUsd(modelo: string, uso: UsoTokens): number | null {
  const p = precoOficial(modelo);
  if (!p) return null;
  const cheia = Math.max(0, uso.entrada - uso.cache);
  return (cheia * p.entrada + uso.cache * p.cache + uso.saida * p.saida) / 1_000_000;
}

/**
 * Parâmetros que mudam por família. Os GPT-6 raciocinam por padrão e cobram esses tokens como
 * saída: no atendimento o esforço fica no mínimo que cada um aceita.
 */
export function parametrosDoModelo(modelo: string): {
  reasoning_effort?: "none" | "low";
  max_completion_tokens: number;
} {
  if (/^gpt-6(\.\d+)?-(luna|terra)/.test(modelo)) {
    return { reasoning_effort: "none", max_completion_tokens: 400 };
  }
  if (/^gpt-6/.test(modelo)) return { reasoning_effort: "low", max_completion_tokens: 1200 };
  return { max_completion_tokens: 1500 };
}

export const formatarUsd = (v: number): string =>
  `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 5 })}`;

/**
 * Estimativa por resposta do agente: ~1.200 tokens de entrada (instruções + histórico) e ~150 de
 * saída (~500 quando o modelo precisa raciocinar). É estimativa; o valor real fica na conversa.
 */
export function estimarRespostaUsd(modelo: string): number | null {
  const raciocina = parametrosDoModelo(modelo).reasoning_effort === "low";
  return custoUsd(modelo, { entrada: 1200, cache: 0, saida: raciocina ? 500 : 150 });
}
