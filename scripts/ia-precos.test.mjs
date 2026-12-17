import assert from "node:assert/strict";
import test from "node:test";
import {
  MODELOS_RECOMENDADOS,
  custoUsd,
  desligamentoDe,
  estimarRespostaUsd,
  lerUso,
  parametrosDoModelo,
  precoOficial,
} from "../supabase/functions/_shared/ia-precos.ts";

test("custo separa entrada em cache da entrada cheia", () => {
  const uso = lerUso({
    prompt_tokens: 1_000_000,
    completion_tokens: 1_000_000,
    prompt_tokens_details: { cached_tokens: 500_000 },
  });
  assert.equal(custoUsd("gpt-6-luna", uso), 0.05 + 0.005 + 0.5);
});

test("modelo sem preço conhecido não ganha custo inventado", () => {
  assert.equal(custoUsd("modelo-x", { entrada: 10, cache: 0, saida: 10 }), null);
  assert.equal(estimarRespostaUsd("modelo-x"), null);
});

test("snapshot com data herda preço e desligamento da família", () => {
  assert.deepEqual(precoOficial("gpt-4.1-2025-04-14"), precoOficial("gpt-4.1"));
  assert.equal(desligamentoDe("gpt-4o-mini-2024-07-18"), "2027-01-14");
});

test("esforço de raciocínio fica no mínimo que cada família aceita", () => {
  assert.equal(parametrosDoModelo("gpt-6-luna").reasoning_effort, "none");
  assert.equal(parametrosDoModelo("gpt-6.1-terra").reasoning_effort, "none");
  assert.equal(parametrosDoModelo("gpt-6.3-astra").reasoning_effort, "low");
  assert.equal(parametrosDoModelo("gpt-4.1").reasoning_effort, undefined);
});

test("um atendimento de 8 respostas custa menos de 1 dólar em todos os recomendados", () => {
  for (const modelo of MODELOS_RECOMENDADOS) {
    assert.ok(estimarRespostaUsd(modelo) * 8 < 1, modelo);
  }
  assert.ok(estimarRespostaUsd("gpt-6-luna") * 8 < 0.01);
});
