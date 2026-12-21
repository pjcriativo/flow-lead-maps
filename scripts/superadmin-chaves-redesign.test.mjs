import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");
const adminPanelPath = path.join(ROOT, "src/components/admin/AdminPanel.tsx");
const adminConfigPath = path.join(ROOT, "src/components/admin/AdminConfiguracoes.tsx");

const adminPanelSrc = fs.readFileSync(adminPanelPath, "utf8");
const adminConfigSrc = fs.readFileSync(adminConfigPath, "utf8");

test("Prompt 56: Coluna duplicada 'Navegue até' removida de AdminConfiguracoes.tsx", () => {
  assert.equal(
    />Navegue até</.test(adminConfigSrc),
    false,
    "A coluna visual 'Navegue até' não deve existir em AdminConfiguracoes.tsx",
  );
});

test("Prompt 56: Menu lateral unificado preserva todas as 12 opções em Configurações do Sistema", () => {
  const opcoesEsperadas = [
    "Configurações básicas",
    "Logotipo e Favicon",
    "E-mail e Notificação",
    "Chaves e integrações",
    "Agente do WhatsApp",
    "SEO",
    "Política de LGPD",
    "CSS personalizado",
    "Manutenção",
    "Plugins",
    "Linguagem",
    "Credenciais sociais",
  ];

  assert.match(adminPanelSrc, /rotulo:\s*"Configurações Gerais"/);
  assert.match(adminPanelSrc, /rotulo:\s*"Configurações do Sistema"/);

  for (const opcao of opcoesEsperadas) {
    assert.equal(
      adminPanelSrc.includes(`"${opcao}"`),
      true,
      `Opção ausente no menu lateral unificado: ${opcao}`,
    );
  }
});

test("Prompt 56: Página Chaves e Integrações preserva Pool Apify, Outras chaves e Auditoria sem tabs horizontais extras", () => {
  assert.equal(adminConfigSrc.includes("Chaves e Integrações"), true);
  assert.equal(adminConfigSrc.includes("Pool de chaves Apify"), true);
  assert.equal(adminConfigSrc.includes("Outras chaves e integrações"), true);
  assert.equal(adminConfigSrc.includes("Auditoria de alterações"), true);
  assert.equal(adminConfigSrc.includes("Chaves ativas"), true);
  assert.equal(adminConfigSrc.includes("Uso no ciclo"), true);
  assert.equal(adminConfigSrc.includes("Créditos disponíveis"), true);
  assert.equal(adminConfigSrc.includes("Adicionar e testar"), true);
  assert.equal(adminConfigSrc.includes("Simular esgotamento"), true);
  assert.equal(adminConfigSrc.includes("Documentação"), true);

  // Regra explícita: não criar barras horizontais de abas extras
  assert.equal(adminConfigSrc.includes("APIs Externas"), false);
  assert.equal(adminConfigSrc.includes("Limites & Uso"), false);
});

test("Prompt 56: Controles globais e Diagnóstico técnico do Instagram preservados", () => {
  assert.equal(adminConfigSrc.includes("Controles globais"), true);
  assert.equal(adminConfigSrc.includes("Cadastro de usuário"), true);
  assert.equal(adminConfigSrc.includes("Conexão oficial do Instagram"), true);
  assert.equal(adminConfigSrc.includes("Diagnóstico técnico do Instagram"), true);
  assert.equal(adminConfigSrc.includes("InstagramDiagnosticsPanel"), true);
});

test("Prompt 56: Segurança — nenhum uso de localStorage para tokens em AdminConfiguracoes.tsx", () => {
  assert.equal(
    adminConfigSrc.includes("localStorage"),
    false,
    "Tokens nunca devem ser armazenados em localStorage",
  );
});
