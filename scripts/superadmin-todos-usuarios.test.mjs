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

test("Prompt 59 UI: Layout aprovado (4 KPIs + Análise de consumo + Uso da plataforma + Tabela Contas da plataforma) sem ficha permanente", () => {
  assert.equal(uiSrc.includes("CUSTO HOJE"), true);
  assert.equal(uiSrc.includes("CUSTO NO MÊS"), true);
  assert.equal(uiSrc.includes("WHATSAPP CONECTADO"), true);
  assert.equal(uiSrc.includes("BASE CADASTRADA"), true);
  assert.equal(uiSrc.includes("Análise de consumo"), true);
  assert.equal(uiSrc.includes("Top consumidores (mês)"), true);
  assert.equal(uiSrc.includes("Uso da plataforma"), true);
  assert.equal(uiSrc.includes("Contas da plataforma"), true);
  assert.equal(uiSrc.includes("<table"), true, "Tabela administrativa completa deve existir");
  assert.equal(uiSrc.includes("UserDetailsDialog"), true, "Detalhes devem abrir em modal");
  assert.equal(uiSrc.includes("Diretório de usuários"), false, "Layout antigo cancelado não deve existir");
});

test("Prompt 57 Exclusão: Super Admin tem permissão total (só protege própria conta e outros Super Admins)", () => {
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

  const contaLiberada = makeUser({
    id: "44444444-4444-4444-4444-444444444444",
    acesso_liberado: true,
  });
  assert.equal(avaliarElegibilidadeExclusao(contaLiberada, actorId).elegivel, true);

  const comChipAtivo = makeUser({
    id: "55555555-5555-5555-5555-555555555555",
    operacao: {
      ...makeUser().operacao,
      whatsapp: { total: 1, conectados: 1, numeros: [] },
    },
  });
  assert.equal(avaliarElegibilidadeExclusao(comChipAtivo, actorId).elegivel, true);

  const proprioAdmin = makeUser({ id: actorId, is_super_admin: true, acesso_liberado: true });
  assert.equal(avaliarElegibilidadeExclusao(proprioAdmin, actorId).elegivel, false);

  const outroSuperAdmin = makeUser({
    id: "33333333-3333-3333-3333-333333333333",
    is_super_admin: true,
  });
  assert.equal(avaliarElegibilidadeExclusao(outroSuperAdmin, actorId).elegivel, false);

  assert.equal(uiSrc.includes("from \"sonner\""), false, "Não deve usar toast no topo do navegador");
  assert.equal(uiSrc.includes("feedbackModal"), true, "Deve usar pop-up centralizado");
});

test("Prompt 57 Exclusão em lote: Particiona elegíveis vs protegidas (Super Admins)", () => {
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
  assert.equal(lote.elegiveis.length, 2);
  assert.equal(lote.protegidas.length, 1);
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

test("Prompt 57 Backend: admin-acoes delega para RPC transacional com limpeza dinâmica de FKs e auditoria", () => {
  assert.equal(edgeSrc.includes("admin_delete_pending_users"), true);
  assert.equal(edgeSrc.includes("admin_user_deleted"), true);
  const sqlSrc = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/202612210001_superadmin_full_user_delete.sql"),
    "utf8",
  );
  assert.equal(sqlSrc.includes("pg_constraint"), true);
  assert.equal(sqlSrc.includes("delete from auth.users"), true);
});
