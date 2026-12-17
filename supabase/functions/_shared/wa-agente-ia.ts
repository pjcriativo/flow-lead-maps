// Configuração de IA do AGENTE DO WHATSAPP (prospecção/SDR), separada do CEO e dos demais.
// Fica em config_chaves (cifrada). O valor de uma chave nunca sai deste módulo para o navegador.
import { resolverChave } from "./chaves.ts";
import { parametrosDoModelo } from "./ia-precos.ts";

export type ProvedorAgente = "openai" | "anthropic";

export const CAMPOS_AGENTE_WA = {
  provedor: "WA_AGENT_PROVIDER",
  modelo: "WA_AGENT_MODEL",
  modeloAudio: "WA_AGENT_TRANSCRIBE_MODEL",
  chaveOpenai: "WA_AGENT_OPENAI_API_KEY",
  chaveAnthropic: "WA_AGENT_ANTHROPIC_API_KEY",
} as const;

export const MODELOS_PADRAO: Record<ProvedorAgente, string> = {
  openai: "gpt-6-luna",
  anthropic: "claude-haiku-4-5",
};
export const MODELO_AUDIO_PADRAO = "gpt-transcribe";

export type ConfigAgenteWa = {
  provedor: ProvedorAgente;
  modelo: string;
  modeloAudio: string;
  chaves: Record<ProvedorAgente, string | null>;
  /** true quando a chave é a própria do agente (e não a da plataforma). */
  chavePropria: Record<ProvedorAgente, boolean>;
};

// deno-lint-ignore no-explicit-any
export async function lerConfigAgenteWa(admin: any): Promise<ConfigAgenteWa> {
  const c = CAMPOS_AGENTE_WA;
  const [provedor, modelo, modeloAudio, openai, anthropic, openaiGeral, anthropicGeral] =
    await Promise.all(
      [
        c.provedor,
        c.modelo,
        c.modeloAudio,
        c.chaveOpenai,
        c.chaveAnthropic,
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
      ].map((nome) => resolverChave(admin, nome)),
    );
  const escolhido: ProvedorAgente = provedor === "anthropic" ? "anthropic" : "openai";
  return {
    provedor: escolhido,
    modelo: modelo || MODELOS_PADRAO[escolhido],
    modeloAudio: modeloAudio || MODELO_AUDIO_PADRAO,
    chaves: { openai: openai || openaiGeral, anthropic: anthropic || anthropicGeral },
    chavePropria: { openai: !!openai, anthropic: !!anthropic },
  };
}

/** Motivo curto devolvido pelo provedor, com qualquer chave mascarada. */
export async function motivoDaFalha(resp: Response): Promise<string> {
  const corpo = await resp.json().catch(() => null);
  const erro = corpo?.error;
  return String(erro?.code ?? erro?.message ?? erro?.type ?? "sem_detalhe")
    .replace(/(sk-|AIza)[^\s"']+/g, "<chave>")
    .slice(0, 160);
}

/** Faz uma chamada mínima de conversa: valida chave, modelo E saldo. */
export async function testarAgenteWa(
  cfg: ConfigAgenteWa,
): Promise<{ ok: boolean; motivo: string; modelos: string[] }> {
  const chave = cfg.chaves[cfg.provedor];
  if (!chave) return { ok: false, motivo: "Nenhuma chave configurada.", modelos: [] };
  const openai = cfg.provedor === "openai";
  const headers: Record<string, string> = openai
    ? { authorization: `Bearer ${chave}`, "content-type": "application/json" }
    : { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" };
  const base = openai ? "https://api.openai.com/v1" : "https://api.anthropic.com/v1";
  try {
    const lista = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!lista.ok) return { ok: false, motivo: await motivoDaFalha(lista), modelos: [] };
    const modelos = (((await lista.json())?.data ?? []) as Array<{ id: string }>)
      .map((m) => m.id)
      .sort();
    const resposta = await fetch(`${base}/${openai ? "chat/completions" : "messages"}`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        model: cfg.modelo,
        messages: [{ role: "user", content: "Responda apenas: ok" }],
        ...(openai ? parametrosDoModelo(cfg.modelo) : { max_tokens: 16 }),
      }),
    });
    return resposta.ok
      ? { ok: true, motivo: "Chave, modelo e saldo funcionando.", modelos }
      : { ok: false, motivo: await motivoDaFalha(resposta), modelos };
  } catch {
    return { ok: false, motivo: "O provedor não respondeu a tempo.", modelos: [] };
  }
}
