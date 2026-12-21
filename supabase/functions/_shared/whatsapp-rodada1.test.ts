import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RESPOSTA_SEM_PERGUNTA, perguntasFeitas, semPerguntas } from "./wa-sdr-direto.ts";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

test("a abordagem inicial não gasta uma das três perguntas", () => {
  assert.equal(perguntasFeitas([a("Posso te fazer uma pergunta?")]), 0);
  assert.equal(
    perguntasFeitas([a("Tudo bem?"), u("sim"), a("Qual serviço?"), u("site"), a("Anotado.")]),
    1,
  );
});

test("depois do limite a resposta sai sem pergunta", () => {
  assert.equal(
    semPerguntas("Perfeito, vou avisar o time. Qual seu prazo?"),
    "Perfeito, vou avisar o time.",
  );
  assert.equal(semPerguntas("Qual seu prazo?"), RESPOSTA_SEM_PERGUNTA);
});

test("disparo grava a mensagem inicial e o chip que enviou", () => {
  const worker = ler("../wa-send-worker/index.ts");
  assert.match(worker, /escolha\.chipId !== delivery\.instancia_id/);
  assert.match(worker, /delivery\.instancia_id = escolha\.chipId/);
  assert.match(worker, /from\("wa_mensagens"\)\.insert\(\{[\s\S]*?envio_id: delivery\.id/);
});

test("aceite avisa o vendedor uma vez e leva para Negociação", () => {
  const sdr = ler("../wa-ai-sdr/index.ts");
  assert.match(sdr, /!jaAceitou &&\s+!eventoAgenda &&\s+!decisaoFixa &&\s+ia\.provedor !== "frase_padrao"/);
  assert.match(sdr, /aceitouAgora \? "meeting"/);
  assert.match(sdr, /avisarVendedor\("aceitou"/);
});
