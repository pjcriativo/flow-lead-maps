import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ANNUAL_DISCOUNT_PERCENT,
  DEFAULT_PRICING_PLANS,
  COMPARATIVO_RECURSOS,
  FAQS_PRICING,
  calcularPrecoAnual,
  formatarPrecoPlano,
} from "../src/lib/pricing-plans.ts";

console.log("🧪 Iniciando bateria de testes da Página 06 — Planos & Preços...\n");

// 1. Desconto Anual
assert.equal(ANNUAL_DISCOUNT_PERCENT, 50, "Desconto anual deve ser de 50%");
console.log("✅ 1. Percentual de desconto de 50% confirmado");

// 2. Quatro planos oficiais
assert.equal(DEFAULT_PRICING_PLANS.length, 4, "Devem existir exatamente 4 planos oficiais");
const nomes = DEFAULT_PRICING_PLANS.map((p) => p.name);
assert.deepEqual(nomes, ["Iniciante", "Agência", "Expert", "Enterprise"]);
console.log("✅ 2. Quatro planos oficiais na ordem exata: Iniciante, Agência, Expert, Enterprise");

// 3. Plano Iniciante
const iniciante = DEFAULT_PRICING_PLANS[0];
assert.equal(iniciante.monthly, 197);
const calcIniciante = calcularPrecoAnual(iniciante.monthly);
assert.equal(calcIniciante.mensalEquivalente, 98.5);
assert.equal(calcIniciante.totalAnual, 1182.0);
assert.equal(formatarPrecoPlano(calcIniciante.mensalEquivalente), "98,50");
assert.equal(formatarPrecoPlano(calcIniciante.totalAnual), "1.182,00");
console.log("✅ 3. Cálculos do Plano Iniciante corretos (R$ 197/mês -> R$ 98,50/mês, R$ 1.182,00/ano)");

// 4. Plano Agência (Destaque Mais Popular)
const agencia = DEFAULT_PRICING_PLANS[1];
assert.equal(agencia.monthly, 497);
assert.equal(agencia.popular, true);
assert.equal(agencia.badge, "MAIS POPULAR");
const calcAgencia = calcularPrecoAnual(agencia.monthly);
assert.equal(calcAgencia.mensalEquivalente, 248.5);
assert.equal(calcAgencia.totalAnual, 2982.0);
assert.equal(formatarPrecoPlano(calcAgencia.mensalEquivalente), "248,50");
assert.equal(formatarPrecoPlano(calcAgencia.totalAnual), "2.982,00");
console.log("✅ 4. Plano Agência marcado como MAIS POPULAR e cálculos corretos (R$ 497 -> R$ 248,50/mês, R$ 2.982,00/ano)");

// 5. Plano Expert
const expert = DEFAULT_PRICING_PLANS[2];
assert.equal(expert.monthly, 997);
const calcExpert = calcularPrecoAnual(expert.monthly);
assert.equal(calcExpert.mensalEquivalente, 498.5);
assert.equal(calcExpert.totalAnual, 5982.0);
assert.equal(formatarPrecoPlano(calcExpert.mensalEquivalente), "498,50");
assert.equal(formatarPrecoPlano(calcExpert.totalAnual), "5.982,00");
console.log("✅ 5. Cálculos do Plano Expert corretos (R$ 997 -> R$ 498,50/mês, R$ 5.982,00/ano)");

// 6. Plano Enterprise
const enterprise = DEFAULT_PRICING_PLANS[3];
assert.equal(enterprise.isCustomPrice, true);
assert.equal(enterprise.customPriceLabel, "Sob consulta");
assert.match(enterprise.cta, /especialista/i);
console.log("✅ 6. Plano Enterprise configurado como Sob Consulta e CTA para especialista");

// 7. Recursos da Tabela Comparativa (7 linhas)
assert.equal(COMPARATIVO_RECURSOS.length, 7);
const recursosEsperados = [
  "Canais de prospecção",
  "Leads/mês",
  "Créditos de IA",
  "Agentes de IA",
  "Propostas/mês",
  "Automações",
  "Suporte",
];
assert.deepEqual(
  COMPARATIVO_RECURSOS.map((r) => r.label),
  recursosEsperados
);
console.log("✅ 7. Tabela Comparativa possui as 7 linhas exatas da referência");

// 8. Dúvidas Frequentes (4 acordeões)
assert.equal(FAQS_PRICING.length, 4);
assert.match(FAQS_PRICING[0].question, /desconto de 50%/i);
assert.match(FAQS_PRICING[1].question, /mudar de plano/i);
assert.match(FAQS_PRICING[2].question, /personalizar créditos/i);
assert.match(FAQS_PRICING[3].question, /cancelamento/i);
console.log("✅ 8. FAQ com as 4 perguntas e respostas detalhadas conforme o design");

// 9. Componentes da rota de pricing importam NavbarPublica e FooterPublico
const rotaPricingCode = readFileSync("./src/routes/pricing.tsx", "utf8");
assert.ok(rotaPricingCode.includes("NavbarPublica"), "Rota de pricing deve incluir NavbarPublica");
assert.ok(rotaPricingCode.includes("FooterPublico"), "Rota de pricing deve incluir FooterPublico");
assert.ok(rotaPricingCode.includes("HeroPricing"), "Rota de pricing deve incluir HeroPricing");
assert.ok(rotaPricingCode.includes("CardsPlanosSection"), "Rota de pricing deve incluir CardsPlanosSection");
assert.ok(rotaPricingCode.includes("ComparativoPlanosSection"), "Rota de pricing deve incluir ComparativoPlanosSection");
assert.ok(rotaPricingCode.includes("FaixaInformativaSection"), "Rota de pricing deve incluir FaixaInformativaSection");
assert.ok(rotaPricingCode.includes("FaqPricingSection"), "Rota de pricing deve incluir FaqPricingSection");
assert.ok(rotaPricingCode.includes("CtaPricingSection"), "Rota de pricing deve incluir CtaPricingSection");
console.log("✅ 9. Rota /pricing integra todos os 6 componentes dedicados + NavbarPublica + FooterPublico");

console.log("\n🎉 TODOS OS TESTES PASSARAM COM SUCESSO!\n");

