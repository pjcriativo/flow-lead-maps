import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  calcularDistribuicaoStatus,
  calcularMetricasAssinantes,
  calcularSerieEvolucao14d,
  resolverStatusAssinante,
} from "../src/lib/admin-subscribers.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const viewSrc = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AdminSubscribersView.tsx"),
  "utf8",
);

const planosMock = [
  {
    id: "p-basico",
    nome: "Básico",
    preco: 97,
    periodo: "mensal",
    limite_leads: 1500,
    limite_sites: 50,
    limite_campanhas: 5,
    limite_whatsapp: 1,
    ativo: true,
  },
  {
    id: "p-agencia",
    nome: "Agência",
    preco: 1200,
    periodo: "anual",
    limite_leads: 5000,
    limite_sites: 20,
    limite_campanhas: 20,
    limite_whatsapp: 3,
    ativo: true,
  },
];

function makeUser(overrides = {}) {
  return {
    id: "u1",
    email: "cliente@empresa.com",
    full_name: "Cliente Teste",
    plan: "basico",
    plan_status: "ativo",
    trial_ends_at: "2026-12-30T00:00:00.000Z",
    phone: null,
    org_id: "org-1",
    org_nome: "Org 1",
    plano_nome: "Básico",
    plano_id: "p-basico",
    leads_override: null,
    sites_override: null,
    sites_bonus: 0,
    created_at: "2026-12-15T10:00:00.000Z",
    acesso_liberado: true,
    is_super_admin: false,
    operacao: {
      custo_hoje_usd: 0,
      custo_mes_usd: 0,
      custo_mes_brl: 0,
      requisicoes_mes: 0,
      servicos: [],
      serie_14d: [],
      ultima_atividade: null,
      consumo_mes: { leads: 0, sites: 0, campanhas: 0, mensagens: 0 },
      whatsapp: { total: 0, conectados: 0, numeros: [] },
    },
    ...overrides,
  };
}

test("Prompt 60 UI: Estrutura completa (Cabeçalho -> 4 Indicadores -> Evolução + Status -> Tabela 10 colunas)", () => {
  assert.equal(viewSrc.includes("Assinantes Ativos"), true);
  assert.equal(viewSrc.includes("CAPACIDADE DE LEADS"), true);
  assert.equal(viewSrc.includes("PLANOS EM USO"), true);
  assert.equal(viewSrc.includes("RECEITA MENSAL (MRR)"), true);
  assert.equal(viewSrc.includes("Evolução das assinaturas"), true);
  assert.equal(viewSrc.includes("Planos mais utilizados"), true);
  assert.equal(viewSrc.includes("Status dos assinantes"), true);
  assert.equal(viewSrc.includes("Cliente / Conta"), true);
  assert.equal(viewSrc.includes("WhatsApp (Chips)"), true);
  assert.equal(viewSrc.includes("Cancelar assinatura"), true);
});

test("Prompt 60 Métricas: Capacidade de leads, planos distintos e MRR real (mensal, anual/12, sem trial e sem duplicar org)", () => {
  const usuarios = [
    makeUser({ id: "u1", org_id: "org-1", plano_id: "p-basico", plano_nome: "Básico", plan_status: "ativo" }),
    makeUser({ id: "u2", org_id: "org-1", plano_id: "p-basico", plano_nome: "Básico", plan_status: "ativo" }), // mesma org não duplica MRR
    makeUser({ id: "u3", org_id: "org-2", plano_id: "p-agencia", plano_nome: "Agência", plan_status: "ativo" }), // anual 1200 -> 100/mês
    makeUser({ id: "u4", org_id: "org-3", plano_id: "p-agencia", plano_nome: "Agência", plan_status: "trial" }), // trial não entra no MRR
    makeUser({ id: "u5", org_id: "org-admin", is_super_admin: true }), // super admin excluído
  ];

  const m = calcularMetricasAssinantes(usuarios, planosMock);
  assert.equal(m.assinantesAtivos.length, 4);
  assert.equal(m.capacidadeLeads, 1500 + 1500 + 5000 + 5000);
  assert.equal(m.planosEmUso, 2);
  assert.equal(m.temDadosFinanceiros, true);
  assert.equal(m.mrrTotal, 97 + 100);
});

test("Prompt 60 Série 14d e Distribuição de Status respeitam estados reais", () => {
  const usuarios = [
    makeUser({ id: "u1", created_at: "2026-12-10T10:00:00.000Z", plan_status: "ativo", acesso_liberado: true }),
    makeUser({ id: "u2", created_at: "2026-12-20T10:00:00.000Z", plan_status: "trial", acesso_liberado: true }),
    makeUser({ id: "u3", created_at: "2026-12-20T10:00:00.000Z", plan_status: null, acesso_liberado: false }),
  ];

  assert.equal(resolverStatusAssinante(usuarios[0]), "ativo");
  assert.equal(resolverStatusAssinante(usuarios[1]), "trial");
  assert.equal(resolverStatusAssinante(usuarios[2]), "pendente");

  const dist = calcularDistribuicaoStatus(usuarios);
  assert.equal(dist.total, 3);
  assert.equal(dist.itens[0].value, 1);
  assert.equal(dist.itens[1].value, 1);
  assert.equal(dist.itens[2].value, 1);

  const serie = calcularSerieEvolucao14d([usuarios[0], usuarios[1]], new Date("2026-12-21T12:00:00.000Z"));
  assert.equal(serie.length, 14);
  assert.equal(serie[0].quantidade, 0);
  assert.equal(serie[2].quantidade, 1);
  assert.equal(serie[13].quantidade, 2);
});
