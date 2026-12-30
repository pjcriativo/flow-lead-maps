export const DASHBOARD_SECTION_IDS = [
  "home",
  "semana",
  "canvas",
  "servicos",
  "estados",
  "desempenho",
  "buscar",
  "instagram",
  "listas",
  "pipeline",
  "leads",
  "propostas",
  "campanhas",
  "marketing",
  "influencers",
  "whatsapp",
  "agenda",
  "automacao",
  "contratos",
  "financeiro",
  "redesign",
  "publicar",
  "suporte",
  "notificacoes",
  "academy",
  "network",
  "sheets",
  "settings",
] as const;

export type DashboardSection = (typeof DASHBOARD_SECTION_IDS)[number];

export function isDashboardSection(value: string | null): value is DashboardSection {
  return DASHBOARD_SECTION_IDS.some((section) => section === value);
}

export function dashboardSectionFromSearch(search: string): DashboardSection {
  const requested = new URLSearchParams(search).get("secao");
  if (requested === "configuracoes" || requested === "perfil") return "settings";
  if (requested === "inteligencia" || requested === "competitors") return "instagram";
  if (requested === "flow_marketing" || requested === "marketing_ai") return "marketing";
  if (
    requested === "influencers_studio" ||
    requested === "ai_influencers" ||
    requested === "influencer"
  )
    return "influencers";
  if (requested === "templates" || requested === "biblioteca") return "campanhas";
  return isDashboardSection(requested) ? requested : "home";
}

export function dashboardUrlForSection(currentUrl: string, section: DashboardSection): string {
  const url = new URL(currentUrl);
  url.searchParams.set("secao", section);
  return `${url.pathname}${url.search}${url.hash}`;
}
