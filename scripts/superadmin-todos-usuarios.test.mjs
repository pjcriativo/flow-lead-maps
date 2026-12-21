import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  avaliarElegibilidadeExclusao,
  particionarLoteExclusao,
  resumirRespostaExclusao,
} from "../src/lib/admin-user-deletion.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const uiSrc = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AdminUserOperations.tsx"),
  "utf8",
);
const edgeSrc = fs.readFileSync(
  path.join(ROOT, "supabase/functions/admin-acoes/index.ts"),
  "utf8",
);

function makeUser(overrides = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    email: "teste@empresa.com",
    full_name: "Usuário Teste",
    plan: "basico",
    plan_status: "pendente",
    trial_ends_at: null,
    phone: null,
    org_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    org_nome: "Org Teste",
    plano_nome: "Básico",
    plano_id: null,
    leads_override: null,
    sites_override: null,
    sites_bonus: 0,
    created_at: "2026-12-01T10:00:00.000Z",
    acesso_liberado: false,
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

test("Prompt 57 UI: Layout de duas áreas (Diretório à esquerda + Ficha à direita) sem tabela antiga", () => {
  assert.equal(uiSrc.includes("Diretório de usuários"), true);
  assert.equal(uiSrc.includes("Ficha do usuário"), true);
  assert.equal(uiSrc.includes("Voltar ao diretório"), true);
  assert.equal(uiSrc.includes("Ver análise"), true);
  assert.equal(uiSrc.includes("<table"), false, "Tabela antiga não deve existir");
});

test("Prompt 57 UI: 4 indicadores compactos e 5 blocos na ficha individual", () => {
  assert.equal(uiSrc.includes("Usuários cadastrados"), true);
  assert.equal(uiSrc.includes("Contas pendentes"), true);
  assert.equal(uiSrc.includes("Custo de APIs no mês"), true);
  assert.equal(uiSrc.includes("Conexões WhatsApp ativas"), true);

  assert.equal(uiSrc.includes("Identificação"), true);
  assert.equal(uiSrc.includes("Plano e assinatura"), true);
  assert.equal(uiSrc.includes("Consumo e limites mensais"), true);
  assert.equal(uiSrc.includes("WhatsApp"), true);
  assert.equal(uiSrc.includes("Atividade e consumo"), true);
});

test("Prompt 57 Exclusão: Elegibilidade, proteção de super admin, acesso liberado e WhatsApp ativo", () => {
  const actorId = "99999999-9999-9999-9999-999999999999";

  const pendenteLimpo = makeUser();
  assert.deepEqual(avaliarElegibilidadeExclusao(pendenteLimpo, actorId), {
    elegivel: true,
    motivoBloqueio: null,
    temDadosHistoricos: false,
  });

  const pendenteComDados = makeUser({
    id: "22222222-2222-2222-2222-222222222222",
    operacao: {
      ...makeUser().operacao,
      consumo_mes: { leads: 15, sites: 1, campanhas: 0, mensagens: 0 },
    },
  });
  assert.deepEqual(avaliarElegibilidadeExclusao(pendenteComDados, actorId), {
    elegivel: true,
    motivoBloqueio: null,
    temDadosHistoricos: true,
  });

  const proprioAdmin = makeUser({ id: actorId, is_super_admin: true, acesso_liberado: true });
  assert.equal(avaliarElegibilidadeExclusao(proprioAdmin, actorId).elegivel, false);

  const outroSuperAdmin = makeUser({
    id: "33333333-3333-3333-3333-333333333333",
    is_super_admin: true,
  });
  assert.equal(avaliarElegibilidadeExclusao(outroSuperAdmin, actorId).elegivel, false);

  const contaLiberada = makeUser({
    id: "44444444-4444-4444-4444-444444444444",
    acesso_liberado: true,
  });
  assert.equal(avaliarElegibilidadeExclusao(contaLiberada, actorId).elegivel, false);

  const comChipAtivo = makeUser({
    id: "55555555-5555-5555-5555-555555555555",
    operacao: {
      ...makeUser().operacao,
      whatsapp: { total: 1, conectados: 1, numeros: [] },
    },
  });
  assert.equal(avaliarElegibilidadeExclusao(comChipAtivo, actorId).elegivel, false);
});

test("Prompt 57 Exclusão em lote: Particiona elegíveis vs protegidas com motivos claros", () => {
  const actorId = "99999999-9999-9999-9999-999999999999";
  const u1 = makeUser({ id: "11111111-1111-1111-1111-111111111111", email: "ok@teste.com" });
  const u2 = makeUser({
    id: "22222222-2222-2222-2222-222222222222",
    email: "ativo@teste.com",
    acesso_liberado: true,
  });
  const u3 = makeUser({ id: actorId, email: "admin@teste.com", is_super_admin: true });

  const lote = particionarLoteExclusao([u1, u2, u3], actorId);
  assert.equal(lote.total, 3);
  assert.equal(lote.elegiveis.length, 1);
  assert.equal(lote.elegiveis[0].email, "ok@teste.com");
  assert.equal(lote.protegidas.length, 2);
});

test("Prompt 57 Exclusão: Tratamento de respostas de sucesso, bloqueio, erro de banco/Auth e ok=false", () => {
  const okRes = resumirRespostaExclusao({
    ok: true,
    deleted: 1,
    blocked: 0,
    failed: 0,
    results: [{ user_id: "u1", email: "a@b.com", status: "deleted" }],
  });
  assert.equal(okRes.deleted, 1);
  assert.deepEqual(okRes.deletedIds, ["u1"]);
  assert.equal(okRes.mensagensSucesso.length, 1);
  assert.equal(okRes.mensagensErro.length, 0);

  const errRes = resumirRespostaExclusao({
    ok: false,
    reason: "falha_deletar",
    detalhe: "violates foreign key constraint",
  });
  assert.equal(errRes.deleted, 0);
  assert.equal(errRes.mensagensErro.length, 1);
  assert.match(errRes.mensagensErro[0], /violates foreign key constraint/);

  const orgRes = resumirRespostaExclusao({
    ok: true,
    deleted: 0,
    blocked: 1,
    failed: 0,
    results: [
      {
        user_id: "u2",
        email: "dono@org.com",
        status: "blocked",
        reason: "ultimo_admin_organizacao",
      },
    ],
  });
  assert.equal(orgRes.blocked, 1);
  assert.match(orgRes.mensagensAviso[0], /último administrador/);
});

test("Prompt 57 Backend: admin-acoes protege orgs/último admin, limpa FKs não-cascateadas e usa Auth deleteUser + auditoria", () => {
  assert.equal(edgeSrc.includes("propria_conta"), true);
  assert.equal(edgeSrc.includes("organizacao_com_outros_membros"), true);
  assert.equal(edgeSrc.includes("ultimo_admin_organizacao"), true);
  assert.equal(edgeSrc.includes("chip_whatsapp_ativo"), true);
  assert.equal(edgeSrc.includes("admin.auth.admin.deleteUser"), true);
  assert.equal(edgeSrc.includes("admin_user_deleted"), true);
});
