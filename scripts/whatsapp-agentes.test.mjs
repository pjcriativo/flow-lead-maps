import assert from "node:assert/strict";
import test from "node:test";
import { AGENTES_WA, campanhaDoAgente, preencher, promptDoAgente } from "../src/lib/wa-agentes.ts";

const dados = { nomeAgente: "Bia", minhaEmpresa: "Studio Norte", oferta: "sites" };
// Variáveis que wa_prepare_campaign substitui. Qualquer outra chegaria crua ao cliente.
const TROCADAS_NO_ENVIO = ["nome", "empresa", "cargo", "telefone"];

test("há um agente para cada uma das seis áreas", () => {
  assert.deepEqual(AGENTES_WA.map((a) => a.id).sort(), [
    "agendamento",
    "atendimento",
    "boas_vindas",
    "follow_up",
    "qualificacao",
    "recuperacao",
  ]);
});

test("abertura preenchida só deixa variáveis que o envio troca", () => {
  for (const agente of AGENTES_WA) {
    const texto = preencher(agente.abertura, dados);
    const sobras = [...texto.matchAll(/\{+\s*(\w+)\s*\}+/g)].map((m) => m[1]);
    assert.deepEqual(
      sobras.filter((v) => !TROCADAS_NO_ENVIO.includes(v)),
      [],
      agente.id,
    );
  }
});

test("a prévia não mostra marcadores ao usuário", () => {
  for (const agente of AGENTES_WA) {
    for (const balao of agente.conversa) {
      assert.doesNotMatch(preencher(balao.texto, dados), /[{}]/, agente.id);
    }
  }
});

test("campanha leva o roteiro e os limites do agente escolhido", () => {
  const agente = AGENTES_WA.find((a) => a.id === "qualificacao");
  const base = { notify_mode: "round_robin", notify_seller_id: null };
  const campanha = campanhaDoAgente(agente, dados, base);
  assert.match(campanha.initialMessage, /Bia, da Studio Norte/);
  assert.equal(campanha.sdrConfig.sdr_name, "Bia");
  assert.equal(campanha.sdrConfig.company_offer, "sites");
  assert.equal(campanha.sdrConfig.notify_mode, "round_robin");
  assert.equal(campanha.aiPrompt, promptDoAgente(agente, dados));
  assert.match(campanha.aiPrompt, /Nunca:/);
});

test("só quem abre conversa pode virar campanha de disparo", () => {
  assert.deepEqual(
    AGENTES_WA.filter((a) => a.disparo).map((a) => a.id),
    ["qualificacao", "follow_up", "recuperacao"],
  );
  for (const agente of AGENTES_WA.filter((a) => !a.disparo)) assert.ok(agente.emBreve, agente.id);
});
