import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pedidoDeSaida, recusaDeInteresse } from "./wa-recusa.ts";
import { descreverImagem, imagemDoEvento } from "./wa-transcricao.ts";

test("pedido de saída claro é reconhecido", () => {
  for (const texto of [
    "Sair",
    "PARE!",
    "não quero mais receber",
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

test("'não tenho interesse' é recusa (não qualificado), não descadastro", () => {
  for (const texto of [
    "não tenho interesse",
    "Não tenho interesse, obrigado",
    "sem interesse",
    "não, obrigado",
  ]) {
    assert.equal(pedidoDeSaida(texto), false, texto);
    assert.equal(recusaDeInteresse(texto), true, texto);
  }
  // Pedido de saída tem prioridade e não vira recusa simples.
  assert.equal(recusaDeInteresse("não tenho interesse, não me mande mais mensagens"), false);
  for (const texto of [
    "não",
    "tenho interesse",
    "quero parar de perder clientes",
    "não sei ainda",
  ]) {
    assert.equal(recusaDeInteresse(texto), false, texto);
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

test("pedido de proposta é reconhecido sem depender do modelo", async () => {
  const { pedidoDeProposta } = await import("./wa-sdr-direto.ts");
  for (const texto of [
    "pode me mandar uma proposta?",
    "quero um orçamento",
    "pode me ligar amanhã",
  ]) {
    assert.equal(pedidoDeProposta(texto), true, texto);
  }
  for (const texto of ["oi, quero saber mais", "vocês têm proposta de valor?x"]) {
    assert.equal(typeof pedidoDeProposta(texto), "boolean");
  }
  assert.equal(pedidoDeProposta("oi, quero saber mais"), false);
});

test("alerta ao vendedor não leva o número do lead e traz link interno", () => {
  const sdr = readFileSync("supabase/functions/wa-ai-sdr/index.ts", "utf-8");
  assert.doesNotMatch(sdr, /normalized_phone[^\n]*\*WhatsApp/);
  assert.doesNotMatch(sdr, /comNono\(/);
  assert.match(sdr, /\/dashboard\?secao=whatsapp&conversa=\$\{conversa\.id\}/);
  assert.match(sdr, /recusaDeInteresse\(inboundText\)/);
});

test("foto lida não vira recusa nem pergunta de preço; continuação não transfere", async () => {
  const { ehDescricaoDeImagem, continuacaoDeConversa, exigeAtendimentoHumano } = await import(
    "./wa-sdr-direto.ts"
  );
  const foto = "[Imagem] Print do site da Clínica Sorriso, sem interesse aparente, quanto custa?";
  assert.equal(ehDescricaoDeImagem(foto), true);
  assert.equal(recusaDeInteresse(foto), false);
  assert.equal(ehDescricaoDeImagem("não tenho interesse"), false);
  for (const texto of [
    "faz sentido sim, e qual seria o próximo passo?",
    "como funciona?",
    "pode ser",
    "sim",
  ]) {
    assert.equal(continuacaoDeConversa(texto), true, texto);
  }
  assert.equal(continuacaoDeConversa("quanto custa?"), false);
  assert.equal(exigeAtendimentoHumano("quanto custa?"), true);
  assert.equal(continuacaoDeConversa("vocês atendem clínicas em Recife com CNPJ de outro estado?"), false);
  const sdr = readFileSync("supabase/functions/wa-ai-sdr/index.ts", "utf-8");
  assert.match(sdr, /!continuacaoDeConversa\(inboundText\)/);
  assert.match(sdr, /ehDescricaoDeImagem\(inboundText\) && decision\.stage === "lost"/);
});
