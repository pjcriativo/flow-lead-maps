import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  calcularMargemContribuicao,
  calcularReceitaEfetivaPeriodo,
  gerarSerieConsumoPeriodo,
} from "../src/lib/admin-financial-margin.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const uiSrc = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AdminApiUsageDashboard.tsx"),
  "utf8",
);

test("Prompt 61 UI: Estrutura completa (Apify Ao Vivo + 4 KPIs + Evolução + Economia + Provedores + Top 5 + Relatório)", () => {
  assert.equal(uiSrc.includes("Análise Financeira & API"), true);
  assert.equal(uiSrc.includes("Status Financeiro Apify (Ao Vivo)"), true);
  assert.equal(uiSrc.includes("CUSTO DO PERÍODO"), true);
  assert.equal(uiSrc.includes("ITENS COBRADOS PELA APIFY"), true);
  assert.equal(uiSrc.includes("RUNS REGISTRADOS"), true);
  assert.equal(uiSrc.includes("TOP CONSUMIDOR"), true);
  assert.equal(uiSrc.includes("Evolução do consumo (custo diário)"), true);
  assert.equal(uiSrc.includes("Economia da base própria"), true);
  assert.equal(uiSrc.includes("Distribuição por Provedor"), true);
  assert.equal(uiSrc.includes("Top 5 Clientes (Custo US$)"), true);
  assert.equal(uiSrc.includes("Relatório Detalhado por Cliente"), true);
  assert.equal(/\bbg-amber-50\b/.test(uiSrc), false, "Não deve usar cards claros/brancos");
});

test("Prompt 61 Margem: Contrato anual promocional 50%, meta 40%, zero custo e ausência de receita", () => {
  // Plano Expert R$ 997,00 com 50% de desconto anual -> R$ 498,50/mês
  const receitaAnualPromo = calcularReceitaEfetivaPeriodo({
    monthlyRevenueBrl: 997,
    periodoDias: 30,
    ciclo: "anual",
    descontoAnualFactor: 0.5,
  });
  assert.equal(receitaAnualPromo, 498.5);

  // Sem receita -> Margem indisponível (nunca 100%)
  const semReceita = calcularMargemContribuicao({
    receitaEfetivaBrl: 0,
    custoAtribuivelBrl: 0,
  });
  assert.equal(semReceita.disponivel, false);
  assert.equal(semReceita.statusMeta, "dados_insuficientes");
  assert.equal(semReceita.rotuloNota, "Margem indisponível");

  // Receita comprovada com custo zero -> identificada como margem sobre custos contabilizados
  const custoZero = calcularMargemContribuicao({
    receitaEfetivaBrl: 497,
    custoAtribuivelBrl: 0,
  });
  assert.equal(custoZero.disponivel, true);
  assert.equal(custoZero.margemPct, 100);
  assert.equal(custoZero.rotuloNota, "margem sobre custos contabilizados");

  // Meta de 40%: 300 de receita e 200 de custo -> 33.3% (proximo_limite)
  const proximo = calcularMargemContribuicao({
    receitaEfetivaBrl: 300,
    custoAtribuivelBrl: 200,
  });
  assert.equal(proximo.statusMeta, "proximo_limite");

  // Abaixo de 20%: 300 de receita e 260 de custo -> 13.3% (abaixo_meta)
  const abaixo = calcularMargemContribuicao({
    receitaEfetivaBrl: 300,
    custoAtribuivelBrl: 260,
  });
  assert.equal(abaixo.statusMeta, "abaixo_meta");
});

test("Prompt 61 Série de consumo zerada nunca inventa valores positivos", () => {
  const serie = gerarSerieConsumoPeriodo(30, new Date("2026-12-21T12:00:00.000Z"));
  assert.equal(serie.length, 30);
  assert.equal(serie.every((p) => p.custo_usd === 0), true);
});
