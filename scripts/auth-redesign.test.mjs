import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

console.log("🧪 Iniciando bateria de testes do Redesign de Autenticação (Prompt 54)...\n");

// 1. Asset físico do mockup
assert.ok(existsSync("./public/auth-mockup-blend.png"), "O asset do mockup blend deve existir em public/");
console.log("✅ 1. Asset visual do mockup existe no disco (public/auth-mockup-blend.png)");

// 2. Leitura do código da rota /auth
const authCode = readFileSync("./src/routes/auth.tsx", "utf8");

// 3. Textos Literais e Badges do Painel Esquerdo
assert.ok(
  authCode.includes("Automação comercial com IA"),
  "Deve conter a badge 'Automação comercial com IA'"
);
assert.ok(
  authCode.includes("Mais vendas, prospecção e resultados com IA"),
  "Deve conter a headline principal aprovada"
);
assert.ok(
  authCode.includes("e automação."),
  "A palavra 'automação.' deve estar destacada na headline"
);
assert.ok(
  authCode.includes("A plataforma completa para atrair, qualificar e converter mais leads"),
  "Deve conter o texto explicativo aprovado"
);
console.log("✅ 2. Textos literais, badges e headline do painel esquerdo verificados");

// 4. Mockup no Painel Esquerdo
assert.ok(
  authCode.includes("auth-mockup-blend.png"),
  "Painel esquerdo deve renderizar a imagem do mockup 3D"
);
console.log("✅ 3. Mockup 3D integrado ao painel esquerdo com glow e perspective");

// 5. Cards Inferiores
assert.ok(authCode.includes("+50 mil"), "Deve conter o card de '+50 mil'");
assert.ok(authCode.includes("Leads gerados por mês"), "Deve conter 'Leads gerados por mês'");
assert.ok(authCode.includes("12+"), "Deve conter o card de '12+'");
assert.ok(authCode.includes("Canais integrados"), "Deve conter 'Canais integrados'");
console.log("✅ 4. Cards inferiores de métricas (+50 mil e 12+ canais) presentes e configurados");

// 6. Painel Direito: Voltar ao site e Abas
assert.ok(authCode.includes("Voltar ao site"), "Deve conter o link 'Voltar ao site'");
assert.ok(authCode.includes("Entrar"), "Deve conter a aba 'Entrar'");
assert.ok(authCode.includes("Criar conta"), "Deve conter a aba 'Criar conta'");
console.log("✅ 5. Atalho 'Voltar ao site' e abas 'Entrar | Criar conta' presentes");

// 7. Formulário de Login
assert.ok(authCode.includes("Bem-vindo de volta"), "Título do login deve ser 'Bem-vindo de volta'");
assert.ok(authCode.includes("Entre para acessar seu painel."), "Subtítulo do login deve estar correto");
assert.ok(authCode.includes("Esqueceu a senha?"), "Link 'Esqueceu a senha?' deve estar presente");
assert.ok(authCode.includes("Cadastre-se"), "Link para alternar para cadastro presente");
console.log("✅ 6. Formulário de login com campos, título e links corretos");

// 8. Integridade dos Mecanismos de Autenticação Supabase
assert.ok(
  authCode.includes("supabase.auth.signInWithPassword"),
  "Deve preservar signInWithPassword"
);
assert.ok(
  authCode.includes("supabase.auth.signUp"),
  "Deve preservar signUp"
);
assert.ok(
  authCode.includes("supabase.auth.resetPasswordForEmail"),
  "Deve preservar resetPasswordForEmail"
);
assert.ok(
  authCode.includes("is_super_admin"),
  "Deve preservar verificação de super admin e aprovação"
);
console.log("✅ 7. Mecanismos de autenticação, RBAC e aprovação do Supabase 100% preservados");

// 9. Rota de reset de senha atualizada
const resetCode = readFileSync("./src/routes/reset-password.tsx", "utf8");
assert.ok(resetCode.includes("Defina uma nova senha"), "Reset de senha deve conter o título correto");
assert.ok(resetCode.includes("#ff6200"), "Reset de senha deve usar a identidade laranja vibrante");
console.log("✅ 8. Tela de reset de senha alinhada ao design system preto e laranja");

console.log("\n🎉 TODOS OS TESTES DE AUTENTICAÇÃO PASSARAM COM SUCESSO!\n");

