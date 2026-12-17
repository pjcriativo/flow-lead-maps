import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pedidoDeSaida } from "./wa-recusa.ts";
import { descreverImagem, imagemDoEvento } from "./wa-transcricao.ts";

test("pedido de saída claro é reconhecido", () => {
  for (const texto of [
    "Sair",
    "PARE!",
    "não tenho interesse, obrigado",
    "me tira dessa lista",
    "para de me mandar mensagem",
    "não me chame mais",
    "não quero receber",
  ]) {
    assert.equal(pedidoDeSaida(texto), true, texto);
  }
});

test("conversa normal com as mesmas palavras não descadastra", () => {
  for (const texto of [
    "quero parar de perder clientes",
    "vou sair agora, falo depois",
    "pode remover a foto do site antigo?",
    "não",
    "tenho interesse",
    "não manda áudio, escreve por favor",
  ]) {
    assert.equal(pedidoDeSaida(texto), false, texto);
  }
});

const evento = {
  data: { Message: { imageMessage: { mimetype: "image/png" }, base64: "aGVsbG8=" } },
};

test("imagem do evento vira descrição; falha devolve o motivo", async () => {
  const imagem = imagemDoEvento(evento);
  assert.deepEqual(imagem, { base64: "aGVsbG8=", mimetype: "image/png" });
  assert.equal(imagemDoEvento({ data: { Message: { conversation: "oi" } } }), null);

  let enviado = "";
  const ok = await descreverImagem(imagem, "chave", "modelo", (async (_url, init) => {
    enviado = String(init?.body);
    return Response.json({ choices: [{ message: { content: " Print de um site. " } }] });
  }) as typeof fetch);
  assert.deepEqual(ok, { ok: true, texto: "Print de um site." });
  assert.match(enviado, /data:image\/png;base64,aGVsbG8=/);

  const recusa = await descreverImagem(
    imagem,
    "chave",
    "modelo",
    (async () => new Response("", { status: 429 })) as typeof fetch,
  );
  assert.equal(recusa.ok, false);
  assert.equal((await descreverImagem(imagem, null, "modelo")).ok, false);
});

test("o vendedor é avisado no sim e no não, e 'responded' não joga o cartão para Negociação", () => {
  const sdr = readFileSync("supabase/functions/wa-ai-sdr/index.ts", "utf-8");
  assert.match(sdr, /await avisarVendedor\("recusou", /);
  assert.match(sdr, /else if \(isFirstLeadReply\) await avisarVendedor\("respondeu"/);
  assert.match(sdr, /recusouAgora \? "lost" : aceitouAgora \? "meeting" : null/);
});
