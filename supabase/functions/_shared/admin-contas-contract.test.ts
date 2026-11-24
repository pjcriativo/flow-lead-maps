import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const edge = readFileSync(new URL("../admin-acoes/index.ts", import.meta.url), "utf8");
const migration = readFileSync(
  new URL("../../migrations/202611240001_admin_exclusao_conta_bloqueada.sql", import.meta.url),
  "utf8",
);
const service = readFileSync(new URL("../../../src/services/admin.ts", import.meta.url), "utf8");
const credentials = readFileSync(
  new URL("../../../src/components/admin/AdminUserCredentials.tsx", import.meta.url),
  "utf8",
);
const resetPage = readFileSync(
  new URL("../../../src/routes/reset-password.tsx", import.meta.url),
  "utf8",
);

function bloco(acao: string): string {
  const inicio = edge.indexOf(`acao === "${acao}"`);
  assert.ok(inicio >= 0, `ação ${acao} existe na Edge`);
  return edge.slice(inicio, inicio + 3500);
}

test("as ações de conta são aceitas pelo cliente tipado", () => {
  for (const acao of ["user_delete_forced", "user_password_set", "user_recovery_link"]) {
    assert.match(service, new RegExp(`"${acao}"`));
  }
});

test("a Edge só atende ações de conta depois da checagem de super admin", () => {
  const guarda = edge.indexOf("is_super_admin !== true");
  assert.ok(guarda > 0);
  assert.ok(guarda < edge.indexOf('acao === "user_password_set"'));
  assert.ok(guarda < edge.indexOf('acao === "user_delete_forced"'));
});

test("senha e link nunca valem para outro super admin e a senha tem tamanho mínimo", () => {
  const trecho = bloco("user_password_set");
  assert.match(trecho, /conta_protegida/);
  assert.match(trecho, /senha\.length < 8/);
  assert.match(trecho, /updateUserById/);
});

test("o link de recuperação só aponta para a origem da própria chamada", () => {
  const trecho = bloco("user_password_set");
  assert.match(trecho, /req\.headers\.get\("origin"\)/);
  assert.match(trecho, /generateLink/);
  assert.match(trecho, /\/reset-password/);
});

test("a exclusão definitiva exige o e-mail digitado e usa a RPC transacional", () => {
  const trecho = bloco("user_delete_forced");
  assert.match(trecho, /confirmar_email/);
  assert.match(trecho, /confirmacao_invalida/);
  assert.match(trecho, /admin_delete_blocked_user/);
});

test("a RPC de exclusão recusa super admin, conta liberada e chip ativo e só roda pelo service role", () => {
  assert.match(migration, /is_super_admin = true/);
  assert.match(migration, /conta_protegida/);
  assert.match(migration, /conta_com_acesso/);
  assert.match(migration, /chip_whatsapp_ativo/);
  assert.match(migration, /exception when others then/);
  assert.match(
    migration,
    /revoke all on function public\.admin_delete_blocked_user\(uuid, uuid\) from public, anon, authenticated/,
  );
  assert.match(
    migration,
    /grant execute on function public\.admin_delete_blocked_user\(uuid, uuid\) to service_role/,
  );
});

test("a senha temporária sai do CSPRNG e não é gravada no navegador", () => {
  assert.match(credentials, /crypto\.getRandomValues/);
  assert.doesNotMatch(credentials, /localStorage|sessionStorage|console\.log/);
});

test("a tela de redefinição avisa quando o link expirou em vez de falhar calada", () => {
  assert.match(resetPage, /PASSWORD_RECOVERY/);
  assert.match(resetPage, /expirou ou já foi usado/);
});
