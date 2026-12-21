// Foto e áudio que o cliente manda: o arquivo vai para o bucket privado `wa-midia` e a mensagem
// aponta para ele, para o histórico mostrar a imagem/tocar o áudio mesmo com a IA pausada.
// A leitura da imagem e a transcrição do áudio (com custo) continuam só com a IA ligada.
import { audioDoEvento, imagemDoEvento } from "./wa-transcricao.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

export type ResultadoMidia = { guardada: true; caminho: string } | { guardada: false; motivo: string };

const EXTENSAO: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
};

export async function guardarMidiaRecebida(
  admin: Admin,
  input: {
    orgId: string;
    conversaId: string;
    mensagemId: string;
    tipo: "image" | "audio";
    evento: unknown;
  },
): Promise<ResultadoMidia> {
  const arquivo =
    input.tipo === "audio" ? audioDoEvento(input.evento) : imagemDoEvento(input.evento);
  if (!arquivo) return { guardada: false, motivo: "o evento chegou sem o arquivo" };
  try {
    const bytes = Uint8Array.from(atob(arquivo.base64), (c) => c.charCodeAt(0));
    if (bytes.length === 0 || bytes.length > 16 * 1024 * 1024) {
      return { guardada: false, motivo: "arquivo vazio ou grande demais" };
    }
    const ext = EXTENSAO[arquivo.mimetype] ?? arquivo.mimetype.split("/")[1] ?? "bin";
    const caminho = `${input.orgId}/${input.conversaId}/in-${input.mensagemId}.${ext}`;
    const { error } = await admin.storage
      .from("wa-midia")
      .upload(caminho, bytes, { contentType: arquivo.mimetype, upsert: true });
    if (error) return { guardada: false, motivo: "falha ao guardar o arquivo" };
    const { error: updateError } = await admin
      .from("wa_mensagens")
      .update({ media_url: caminho })
      .eq("id", input.mensagemId)
      .eq("org_id", input.orgId);
    if (updateError) return { guardada: false, motivo: "falha ao ligar o arquivo à mensagem" };
    return { guardada: true, caminho };
  } catch {
    return { guardada: false, motivo: "arquivo ilegível" };
  }
}
