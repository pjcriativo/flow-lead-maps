import assert from "node:assert/strict";
import test from "node:test";
import { audioDoEvento, transcreverAudio } from "./wa-transcricao.ts";

const evento = {
  data: {
    Message: { audioMessage: { mimetype: "audio/ogg; codecs=opus" }, base64: "T2dnUw==" },
  },
};

test("o áudio do evento vai para a transcrição e volta como texto", async () => {
  const audio = audioDoEvento(evento);
  assert.deepEqual(audio, { base64: "T2dnUw==", mimetype: "audio/ogg" });
  let enviado: FormData | undefined;
  const buscar = (async (_url: unknown, init: RequestInit) => {
    enviado = init.body as FormData;
    return new Response(JSON.stringify({ text: " quero saber o preço " }));
  }) as typeof fetch;
  assert.deepEqual(await transcreverAudio(audio, "chave", "modelo-x", buscar), {
    ok: true,
    texto: "quero saber o preço",
  });
  assert.equal(enviado?.get("model"), "modelo-x");
});

test("sem arquivo, sem chave ou com recusa não há chamada nem texto inventado", async () => {
  const proibido = (async () => {
    throw new Error("não deveria chamar");
  }) as typeof fetch;
  assert.equal(audioDoEvento({ data: { Message: { conversation: "oi" } } }), null);
  assert.equal((await transcreverAudio(null, "chave", "m", proibido)).ok, false);
  assert.equal((await transcreverAudio(audioDoEvento(evento), null, "m", proibido)).ok, false);
  const recusa = (async () => new Response("{}", { status: 429 })) as typeof fetch;
  assert.deepEqual(await transcreverAudio(audioDoEvento(evento), "chave", "m", recusa), {
    ok: false,
    motivo: "O provedor recusou (HTTP 429).",
  });
});
