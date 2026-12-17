// Transcrição do áudio recebido no WhatsApp. A Evolution GO (WEBHOOK_FILES) manda o arquivo no
// próprio evento, em data.Message.base64. Nada aqui grava ou registra o conteúdo do áudio.

export const AUDIO_NAO_OUVIDO = "[áudio que não foi possível ouvir]";
const LIMITE_BASE64 = 14_000_000; // ~10 MB de áudio

export type AudioRecebido = { base64: string; mimetype: string };
export type Transcricao = { ok: true; texto: string } | { ok: false; motivo: string };

type Registro = Record<string, unknown>;
const registro = (valor: unknown): Registro | null =>
  valor && typeof valor === "object" ? (valor as Registro) : null;

export function audioDoEvento(body: unknown): AudioRecebido | null {
  const root = registro(body);
  const data = registro(root?.data ?? root?.Data) ?? root;
  const message = registro(data?.Message ?? data?.message);
  const audio = registro(message?.audioMessage);
  const base64 = message?.base64;
  if (!audio || typeof base64 !== "string" || !base64) return null;
  const mimetype = typeof audio.mimetype === "string" ? audio.mimetype : "audio/ogg";
  return { base64, mimetype: mimetype.split(";")[0].trim() };
}

export async function transcreverAudio(
  audio: AudioRecebido | null,
  chave: string | null,
  modelo: string,
  buscar: typeof fetch = fetch,
): Promise<Transcricao> {
  if (!audio) return { ok: false, motivo: "O evento chegou sem o arquivo de áudio." };
  if (!chave) return { ok: false, motivo: "Sem chave OpenAI para transcrever." };
  if (audio.base64.length > LIMITE_BASE64) return { ok: false, motivo: "Áudio grande demais." };
  try {
    const bytes = Uint8Array.from(atob(audio.base64), (c) => c.charCodeAt(0));
    const extensao = audio.mimetype.split("/")[1] || "ogg";
    const form = new FormData();
    form.set("model", modelo);
    form.set("language", "pt");
    form.set("file", new Blob([bytes], { type: audio.mimetype }), `audio.${extensao}`);
    const resposta = await buscar("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${chave}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!resposta.ok) return { ok: false, motivo: `O provedor recusou (HTTP ${resposta.status}).` };
    const texto = String(((await resposta.json()) as { text?: unknown }).text ?? "").trim();
    return texto
      ? { ok: true, texto: texto.slice(0, 2000) }
      : { ok: false, motivo: "A transcrição veio vazia." };
  } catch {
    return { ok: false, motivo: "Falha ao ler ou enviar o áudio." };
  }
}
