import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Correção de Perfil e Botão Sair — Validação Estrutural e Interativa", async (t) => {
  const profileMenuContent = readFileSync("src/components/perfil/ProfileAccessMenu.tsx", "utf8");
  const headerContent = readFileSync("src/components/home-premium/DashboardHeader.tsx", "utf8");
  const sidebarContent = readFileSync("src/components/home-premium/DashboardSidebar.tsx", "utf8");
  const homeViewContent = readFileSync("src/components/home-premium/HomePremiumView.tsx", "utf8");
  const dashboardContent = readFileSync("src/routes/_authenticated/dashboard.tsx", "utf8");

  await t.test("1. ProfileAccessMenu: Possui opções 'Meu Perfil', 'Sair da conta' e integração com Supabase", () => {
    assert.match(profileMenuContent, /Meu Perfil/, "Deve conter o item Meu Perfil");
    assert.match(profileMenuContent, /Sair da conta/, "Deve conter o item Sair da conta");
    assert.match(profileMenuContent, /supabase\.auth\.signOut\(\)/, "Deve chamar signOut");
    assert.match(profileMenuContent, /LogOut/, "Deve renderizar o ícone de LogOut");
    assert.match(profileMenuContent, /User/, "Deve renderizar o ícone de User");
  });

  await t.test("2. DashboardHeader: Avatar no topo é interativo e abre o ProfileAccessMenu", () => {
    assert.match(headerContent, /<ProfileAccessMenu/, "Header deve conter ProfileAccessMenu");
    assert.match(headerContent, /onOpenProfile/, "Header deve aceitar e repassar onOpenProfile");
    assert.match(headerContent, /aria-label="Abrir opções do perfil"/, "Avatar do header deve ser um botão interativo");
  });

  await t.test("3. DashboardSidebar: Rodapé esquerdo contém Meu Perfil e botão visível de Sair da plataforma", () => {
    assert.match(sidebarContent, /ProfileAccessMenu/, "Sidebar deve usar ProfileAccessMenu");
    assert.match(sidebarContent, /onNavigate\("settings",\s*"Meu perfil"\)/, "Sidebar deve navegar para settings");
    assert.match(sidebarContent, /title="Sair da plataforma"/, "Sidebar deve conter botão direto de Sair da plataforma");
    assert.match(sidebarContent, /LogOut/, "Sidebar deve usar o ícone LogOut");
    assert.match(sidebarContent, /supabase\.auth\.signOut\(\)/, "Sidebar deve executar signOut no clique do botão sair");
  });

  await t.test("4. HomePremiumView: Integração com DashboardHeader passando onOpenProfile e isSuperAdmin", () => {
    assert.match(homeViewContent, /onOpenProfile\?: \(\) => void/, "HomePremiumView deve declarar onOpenProfile");
    assert.match(homeViewContent, /onOpenProfile=\{onOpenProfile\}/, "HomePremiumView deve passar onOpenProfile ao DashboardHeader");
  });

  await t.test("5. Dashboard Route: Suporte a eventos popstate/custom nav e passagem de handlers de perfil", () => {
    assert.match(dashboardContent, /onOpenProfile=\{\(\) => selectSection\("settings"\)\}/, "Dashboard deve passar handler de perfil para Home");
    assert.match(dashboardContent, /flow-navigate-section/, "Dashboard deve escutar eventos de navegação");
    assert.match(dashboardContent, /popstate/, "Dashboard deve escutar eventos popstate");
  });
});
