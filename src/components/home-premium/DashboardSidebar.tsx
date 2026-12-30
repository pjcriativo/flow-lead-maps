import { useEffect, useState, type ComponentType } from "react";
import { Link } from "@tanstack/react-router";
import {
  BarChart3,
  Bell,
  BrainCircuit,
  Briefcase,
  CalendarDays,
  CalendarRange,
  Waypoints,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Clapperboard,
  FileText,
  Filter,
  FolderGit2,
  GitBranch,
  GraduationCap,
  Headphones,
  Home,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  LogOut,
  Menu,
  MessagesSquare,
  Megaphone,
  Network,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Share2,
  Sliders,
  Sparkles,
  SquarePen,
  Users,
  UserPlus,
  Video,
  WalletCards,
  Workflow,
  X,
  Award,
  type LucideIcon,
} from "lucide-react";
import {
  SiGooglemaps,
  SiInstagram,
  SiLinkedin,
  SiTiktok,
  SiWhatsapp,
  SiYoutube,
} from "react-icons/si";
import type { IconType } from "react-icons";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FlowLeadsLogo } from "@/components/FlowLeadsLogo";
import { ProfileAccessMenu } from "@/components/perfil/ProfileAccessMenu";
import { cn } from "@/lib/utils";
import type { DashboardSection } from "@/lib/dashboard-navigation";

export type CampanhasSubView = "central" | "estudio" | "gestao" | "resultados" | "templates";

export type MarketingSubView =
  "produtos" | "agentes" | "campanhas_conteudo" | "calendario" | "resultados_roi";

export type InfluencersSubView =
  "visao_geral" | "biblioteca" | "criador" | "ugc_studio" | "projetos" | "licencas";

interface DashboardSidebarProps {
  activeSection: DashboardSection;
  isSuperAdmin: boolean;
  campanhasSubView?: CampanhasSubView;
  marketingSubView?: MarketingSubView;
  influencersSubView?: InfluencersSubView;
  onNavigate: (section: DashboardSection, label: string) => void;
  onNavigateCampanhasSub?: (subView: CampanhasSubView) => void;
  onNavigateMarketingSub?: (subView: MarketingSubView) => void;
  onNavigateInfluencersSub?: (subView: InfluencersSubView) => void;
  unreadNotifications: number;
  user: {
    name: string;
    email: string;
    avatarUrl: string;
    initials: string;
  };
}

interface NavigationItem {
  label: string;
  section?: DashboardSection;
  icon?: LucideIcon | IconType;
  iconClassName?: string;
  badge?: string;
  homeActive?: boolean;
  brandMark?: string;
  managementGroup?: boolean;
}

interface NavigationGroup {
  label?: string;
  items: NavigationItem[];
}

const NAVIGATION_GROUPS: NavigationGroup[] = [
  {
    items: [
      { label: "Hoje", section: "home", icon: Home, homeActive: true },
      { label: "Minha semana", section: "semana", icon: CalendarRange },
      { label: "Canvas", section: "canvas", icon: Waypoints },
      { label: "Serviços", section: "servicos", icon: Briefcase },
      { label: "Estado dos leads", section: "estados", icon: ListChecks },
      { label: "Desempenho", section: "desempenho", icon: BarChart3 },
      { label: "Gestão", icon: LayoutDashboard, managementGroup: true },
      { label: "Campanhas", section: "campanhas", icon: Megaphone },
      { label: "Flow Marketing AI", section: "marketing", icon: Sparkles, badge: "Em breve" },
      {
        label: "AI Influencers Studio",
        section: "influencers",
        icon: Clapperboard,
        badge: "Em breve",
      },
    ],
  },
  {
    label: "CANAIS DE AQUISIÇÃO",
    items: [
      {
        label: "Google Maps",
        section: "buscar",
        icon: SiGooglemaps,
        iconClassName: "text-home-blue",
      },
      {
        label: "Instagram",
        section: "instagram",
        icon: SiInstagram,
        iconClassName: "text-home-pink",
      },
      { label: "LinkedIn", icon: SiLinkedin, iconClassName: "text-home-blue" },
      { label: "YouTube", icon: SiYoutube, iconClassName: "text-home-red" },
      { label: "TikTok", icon: SiTiktok, iconClassName: "text-home-foreground" },
      { label: "Business B&B", brandMark: "b&b", badge: "Novo" },
    ],
  },
  {
    label: "SISTEMA",
    items: [
      { label: "Integrações", section: "settings", icon: Plug },
      { label: "Notificações", section: "notificacoes", icon: Bell },
      { label: "Suporte", section: "suporte", icon: Headphones },
      { label: "Business Academy", section: "academy", icon: GraduationCap, badge: "EM BREVE" },
      { label: "Business Network", section: "network", icon: Network, badge: "EM BREVE" },
    ],
  },
];

const MANAGEMENT_SUBITEMS = [
  { label: "Leads", section: "leads", icon: Share2 },
  { label: "Minhas Listas", section: "listas", icon: ListChecks },
  { label: "Pipeline", section: "pipeline", icon: Filter },
  { label: "WhatsApp", section: "whatsapp", icon: SiWhatsapp },
  { label: "Agenda", section: "agenda", icon: CalendarDays },
  { label: "Agentes & Automações", section: "automacao", icon: Workflow },
  { label: "Propostas", section: "propostas", icon: FileText },
  { label: "Contratos", section: "contratos", icon: ScrollText },
  { label: "Financeiro", section: "financeiro", icon: WalletCards },
] as const satisfies ReadonlyArray<{
  label: string;
  section: DashboardSection;
  icon: LucideIcon | IconType;
}>;

const MANAGEMENT_SECTION_IDS = new Set<DashboardSection>(
  MANAGEMENT_SUBITEMS.map((item) => item.section),
);

const CAMPANHAS_SUBITEMS = [
  { id: "central" as const, label: "Campanhas", icon: MessagesSquare },
  { id: "estudio" as const, label: "Estúdio de Campanhas", icon: SquarePen },
  { id: "templates" as const, label: "Biblioteca de Templates", icon: LayoutTemplate },
  { id: "gestao" as const, label: "Gestão e Produção", icon: Sliders },
  { id: "resultados" as const, label: "Resultados e Métricas", icon: BarChart3 },
];

export const MARKETING_SUBITEMS = [
  { id: "produtos" as const, label: "Produtos e Serviços", icon: Package, ready: true },
  { id: "agentes" as const, label: "Agentes e Estratégias", icon: BrainCircuit, ready: true },
  {
    id: "campanhas_conteudo" as const,
    label: "Campanhas e Conteúdos",
    icon: Megaphone,
    ready: true,
  },
  { id: "calendario" as const, label: "Calendário e Publicações", icon: CalendarDays, ready: true },
  {
    id: "resultados_roi" as const,
    label: "Resultados e ROI",
    icon: ChartNoAxesCombined,
    ready: true,
  },
];

export const INFLUENCERS_SUBITEMS = [
  { id: "visao_geral" as const, label: "Visão Geral", icon: LayoutDashboard, ready: true },
  { id: "biblioteca" as const, label: "Biblioteca de Influencers", icon: Users, ready: true },
  { id: "criador" as const, label: "Criador de Avatares", icon: UserPlus, ready: true },
  { id: "ugc_studio" as const, label: "AI UGC Video Studio", icon: Video, ready: true },
  { id: "projetos" as const, label: "Projetos e Biblioteca", icon: FolderGit2, ready: true },
  { id: "licencas" as const, label: "Meus Influencers e Licenças", icon: Award, ready: true },
];

function SidebarNavigation({
  activeSection,
  campanhasSubView = "central",
  marketingSubView = "produtos",
  influencersSubView = "visao_geral",
  onNavigate,
  onNavigateCampanhasSub,
  onNavigateMarketingSub,
  onNavigateInfluencersSub,
  unreadNotifications,
  isCollapsed = false,
  onClose,
}: Pick<
  DashboardSidebarProps,
  | "activeSection"
  | "campanhasSubView"
  | "marketingSubView"
  | "influencersSubView"
  | "onNavigate"
  | "onNavigateCampanhasSub"
  | "onNavigateMarketingSub"
  | "onNavigateInfluencersSub"
  | "unreadNotifications"
> & {
  isCollapsed?: boolean;
  onClose?: () => void;
}) {
  const [isManagementExpanded, setIsManagementExpanded] = useState<boolean>(
    MANAGEMENT_SECTION_IDS.has(activeSection),
  );
  const [isCampanhasExpanded, setIsCampanhasExpanded] = useState<boolean>(
    activeSection === "campanhas",
  );
  const [isMarketingExpanded, setIsMarketingExpanded] = useState<boolean>(
    activeSection === "marketing",
  );
  const [isInfluencersExpanded, setIsInfluencersExpanded] = useState<boolean>(
    activeSection === "influencers",
  );

  // Mantém o grupo Gestão expandido enquanto uma de suas páginas estiver ativa
  useEffect(() => {
    if (MANAGEMENT_SECTION_IDS.has(activeSection)) {
      setIsManagementExpanded(true);
    }
  }, [activeSection]);

  // Mantém o grupo Campanhas expandido enquanto ativo
  useEffect(() => {
    if (activeSection === "campanhas") {
      setIsCampanhasExpanded(true);
    }
  }, [activeSection]);

  // Mantém o grupo Flow Marketing AI expandido enquanto ativo
  useEffect(() => {
    if (activeSection === "marketing") {
      setIsMarketingExpanded(true);
    }
  }, [activeSection]);

  // Mantém o grupo AI Influencers Studio expandido enquanto ativo
  useEffect(() => {
    if (activeSection === "influencers") {
      setIsInfluencersExpanded(true);
    }
  }, [activeSection]);

  const openItem = (item: NavigationItem) => {
    if (!item.section) {
      toast.info(`${item.label} estará disponível em breve.`);
      return;
    }
    onNavigate(item.section, item.label);
    if (item.section === "campanhas") {
      setIsCampanhasExpanded(true);
      onNavigateCampanhasSub?.("central");
    }
    if (item.section === "marketing") {
      setIsMarketingExpanded(true);
      onNavigateMarketingSub?.("produtos");
    }
    if (item.section === "influencers") {
      setIsInfluencersExpanded(true);
      onNavigateInfluencersSub?.("visao_geral");
    }
    onClose?.();
  };

  return (
    <nav
      aria-label="Navegação principal"
      className={cn(
        "scrollbar-none min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pb-4",
        isCollapsed ? "px-2" : "px-3",
      )}
    >
      {NAVIGATION_GROUPS.map((group, groupIndex) => (
        <div
          key={group.label ?? "principal"}
          className={cn(groupIndex > 0 && (isCollapsed ? "mt-3" : "mt-5"))}
        >
          {group.label ? (
            isCollapsed ? (
              <div className="my-2.5 mx-1 border-t border-home-border/40" />
            ) : (
              <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-home-muted/80">
                {group.label}
              </p>
            )
          ) : null}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isManagement = item.managementGroup === true;
              const isManagementGroupActive = MANAGEMENT_SECTION_IDS.has(activeSection);
              const isCampanhas = item.section === "campanhas";
              const isCampanhasGroupActive = activeSection === "campanhas";
              const isMarketing = item.section === "marketing";
              const isMarketingGroupActive = activeSection === "marketing";
              const isInfluencers = item.section === "influencers";
              const isInfluencersGroupActive = activeSection === "influencers";
              const active = item.homeActive
                ? activeSection === "home"
                : item.section !== "home" && activeSection === item.section;
              const notificationCount =
                item.section === "notificacoes" && unreadNotifications > 0
                  ? Math.min(unreadNotifications, 99)
                  : item.section === "notificacoes"
                    ? 3
                    : null;

              // Grupo expansível da Gestão Comercial
              if (isManagement) {
                if (isCollapsed) {
                  return (
                    <button
                      key={item.label}
                      type="button"
                      aria-current={isManagementGroupActive ? "page" : undefined}
                      title="Gestão"
                      onClick={() => {
                        onNavigate("leads", "Leads");
                        onClose?.();
                      }}
                      className={cn(
                        "group relative flex h-9 w-full cursor-pointer items-center justify-center rounded-lg text-left transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isManagementGroupActive
                          ? "bg-home-orange text-white shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <LayoutDashboard
                        aria-hidden="true"
                        className={cn(
                          "size-4.5 shrink-0 transition-colors",
                          isManagementGroupActive ? "text-white" : item.iconClassName,
                        )}
                      />
                    </button>
                  );
                }

                return (
                  <div key={item.label} className="space-y-0.5">
                    <button
                      type="button"
                      aria-expanded={isManagementExpanded}
                      aria-current={isManagementGroupActive ? "page" : undefined}
                      onClick={() => setIsManagementExpanded((previous) => !previous)}
                      className={cn(
                        "group flex h-9 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isManagementGroupActive
                          ? "border border-home-border/80 bg-home-surface-strong/90 font-semibold text-white"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <LayoutDashboard
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          isManagementGroupActive ? "text-home-orange" : item.iconClassName,
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 text-home-muted transition-transform duration-200",
                          !isManagementExpanded && "-rotate-90",
                        )}
                      />
                    </button>

                    {isManagementExpanded && (
                      <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-home-border/60 py-0.5 pl-2">
                        {MANAGEMENT_SUBITEMS.map((subitem) => {
                          const SubIcon = subitem.icon;
                          const isSubitemActive = activeSection === subitem.section;

                          return (
                            <button
                              key={subitem.section}
                              type="button"
                              aria-current={isSubitemActive ? "page" : undefined}
                              onClick={() => {
                                onNavigate(subitem.section, subitem.label);
                                onClose?.();
                              }}
                              className={cn(
                                "group flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-all duration-150",
                                isSubitemActive
                                  ? "bg-home-orange font-bold text-white shadow-[0_0_15px_rgba(255,98,0,0.35)]"
                                  : "text-home-muted hover:bg-home-surface-strong hover:text-white",
                              )}
                            >
                              <SubIcon
                                aria-hidden="true"
                                className={cn(
                                  "size-3.5 shrink-0 transition-colors",
                                  isSubitemActive
                                    ? "text-white"
                                    : "text-home-muted group-hover:text-white",
                                )}
                              />
                              <span className="min-w-0 flex-1 leading-4">{subitem.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              // Renderização Especial com Submenu Expansível para o Módulo Campanhas
              if (isCampanhas) {
                if (isCollapsed) {
                  return (
                    <button
                      key={item.label}
                      type="button"
                      aria-current={isCampanhasGroupActive ? "page" : undefined}
                      title="Campanhas"
                      onClick={() => {
                        onNavigate("campanhas", "Campanhas");
                        onNavigateCampanhasSub?.("central");
                        onClose?.();
                      }}
                      className={cn(
                        "group relative flex h-9 w-full items-center justify-center rounded-lg text-left transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isCampanhasGroupActive
                          ? "bg-home-orange text-white shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <Megaphone
                        aria-hidden="true"
                        className={cn(
                          "size-4.5 shrink-0 transition-colors",
                          isCampanhasGroupActive ? "text-white" : item.iconClassName,
                        )}
                      />
                    </button>
                  );
                }

                return (
                  <div key={item.label} className="space-y-0.5">
                    <button
                      type="button"
                      aria-current={isCampanhasGroupActive ? "page" : undefined}
                      onClick={() => {
                        if (!isCampanhasGroupActive) {
                          onNavigate("campanhas", "Campanhas");
                          onNavigateCampanhasSub?.("central");
                          setIsCampanhasExpanded(true);
                        } else {
                          setIsCampanhasExpanded((prev) => !prev);
                        }
                      }}
                      className={cn(
                        "group flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isCampanhasGroupActive
                          ? "bg-home-surface-strong/90 text-white font-semibold border border-home-border/80"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <Megaphone
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          isCampanhasGroupActive ? "text-home-orange" : item.iconClassName,
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 text-home-muted transition-transform duration-200",
                          !isCampanhasExpanded && "-rotate-90",
                        )}
                      />
                    </button>

                    {/* Submenu de Campanhas (Central, Gestão e Produção, Resultados e Métricas) */}
                    {isCampanhasExpanded && (
                      <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-home-border/60 pl-2 py-0.5">
                        {CAMPANHAS_SUBITEMS.map((sub) => {
                          const isSubActive =
                            isCampanhasGroupActive && (campanhasSubView || "central") === sub.id;
                          const SubIcon = sub.icon;

                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNavigate("campanhas", sub.label);
                                onNavigateCampanhasSub?.(sub.id);
                                onClose?.();
                              }}
                              className={cn(
                                "group flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium transition-all duration-150 cursor-pointer",
                                isSubActive
                                  ? "bg-home-orange text-white font-bold shadow-[0_0_15px_rgba(255,98,0,0.35)]"
                                  : "text-home-muted hover:bg-home-surface-strong hover:text-white",
                              )}
                            >
                              <SubIcon
                                className={cn(
                                  "size-3.5 shrink-0 transition-colors",
                                  isSubActive
                                    ? "text-white"
                                    : "text-home-muted group-hover:text-white",
                                )}
                              />
                              <span className="truncate">{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              // Renderização Especial com Submenu Expansível para o Módulo Flow Marketing AI
              if (isMarketing) {
                if (isCollapsed) {
                  return (
                    <button
                      key={item.label}
                      type="button"
                      aria-current={isMarketingGroupActive ? "page" : undefined}
                      title="Flow Marketing AI"
                      onClick={() => {
                        onNavigate("marketing", "Flow Marketing AI");
                        onNavigateMarketingSub?.("produtos");
                        onClose?.();
                      }}
                      className={cn(
                        "group relative flex h-9 w-full items-center justify-center rounded-lg text-left transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isMarketingGroupActive
                          ? "bg-home-orange text-white shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <Sparkles
                        aria-hidden="true"
                        className={cn(
                          "size-4.5 shrink-0 transition-colors",
                          isMarketingGroupActive ? "text-white" : item.iconClassName,
                        )}
                      />
                    </button>
                  );
                }

                return (
                  <div key={item.label} className="space-y-0.5">
                    <button
                      type="button"
                      aria-current={isMarketingGroupActive ? "page" : undefined}
                      onClick={() => {
                        if (!isMarketingGroupActive) {
                          onNavigate("marketing", "Flow Marketing AI");
                          onNavigateMarketingSub?.("produtos");
                          setIsMarketingExpanded(true);
                        } else {
                          setIsMarketingExpanded((prev) => !prev);
                        }
                      }}
                      className={cn(
                        "group flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isMarketingGroupActive
                          ? "bg-home-orange text-white font-semibold shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <Sparkles
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          isMarketingGroupActive ? "text-white" : item.iconClassName,
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <span
                        className={cn(
                          "inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                          isMarketingGroupActive
                            ? "bg-black/30 text-white/95 border border-white/20"
                            : "bg-home-orange/15 text-home-orange border border-home-orange/30",
                        )}
                      >
                        Em breve
                      </span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 transition-transform duration-200 ml-0.5",
                          isMarketingGroupActive ? "text-white/80" : "text-home-muted",
                          !isMarketingExpanded && "-rotate-90",
                        )}
                      />
                    </button>

                    {/* Submenu de Flow Marketing AI (Produtos, Agentes, Campanhas, Calendário, Resultados) */}
                    {isMarketingExpanded && (
                      <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-home-border/60 pl-2 py-0.5">
                        {MARKETING_SUBITEMS.map((sub) => {
                          const isSubActive =
                            isMarketingGroupActive && (marketingSubView || "produtos") === sub.id;
                          const SubIcon = sub.icon;

                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (sub.ready) {
                                  onNavigate("marketing", sub.label);
                                  onNavigateMarketingSub?.(sub.id);
                                  onClose?.();
                                } else {
                                  toast.info(
                                    `${sub.label} estará disponível em breve nas próximas etapas do Flow Marketing AI.`,
                                  );
                                }
                              }}
                              className={cn(
                                "group flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium transition-all duration-150 cursor-pointer",
                                isSubActive
                                  ? "bg-home-orange text-white font-bold shadow-[0_0_15px_rgba(255,98,0,0.35)]"
                                  : "text-home-muted hover:bg-home-surface-strong hover:text-white",
                              )}
                            >
                              <SubIcon
                                className={cn(
                                  "size-3.5 shrink-0 transition-colors",
                                  isSubActive
                                    ? "text-white"
                                    : "text-home-muted group-hover:text-white",
                                )}
                              />
                              <span className="truncate flex-1">{sub.label}</span>
                              {!sub.ready && (
                                <span className="text-[9px] font-medium text-home-muted/70 group-hover:text-home-muted">
                                  Em breve
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              // Renderização Especial com Submenu Expansível para AI Influencers Studio
              if (isInfluencers) {
                if (isCollapsed) {
                  return (
                    <button
                      key={item.label}
                      type="button"
                      aria-current={isInfluencersGroupActive ? "page" : undefined}
                      title="AI Influencers Studio"
                      onClick={() => {
                        onNavigate("influencers", "AI Influencers Studio");
                        onNavigateInfluencersSub?.("visao_geral");
                        onClose?.();
                      }}
                      className={cn(
                        "group relative flex h-9 w-full items-center justify-center rounded-lg text-left transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isInfluencersGroupActive
                          ? "bg-home-orange text-white shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <Clapperboard
                        aria-hidden="true"
                        className={cn(
                          "size-4.5 shrink-0 transition-colors",
                          isInfluencersGroupActive ? "text-white" : item.iconClassName,
                        )}
                      />
                    </button>
                  );
                }

                return (
                  <div key={item.label} className="space-y-0.5">
                    <button
                      type="button"
                      aria-current={isInfluencersGroupActive ? "page" : undefined}
                      onClick={() => {
                        if (!isInfluencersGroupActive) {
                          onNavigate("influencers", "AI Influencers Studio");
                          onNavigateInfluencersSub?.("visao_geral");
                          setIsInfluencersExpanded(true);
                        } else {
                          setIsInfluencersExpanded((prev) => !prev);
                        }
                      }}
                      className={cn(
                        "group flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium transition-colors cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                        isInfluencersGroupActive
                          ? "bg-home-orange text-white font-semibold shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                          : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                      )}
                    >
                      <Clapperboard
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          isInfluencersGroupActive ? "text-white" : item.iconClassName,
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <span
                        className={cn(
                          "inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                          isInfluencersGroupActive
                            ? "bg-black/30 text-white/95 border border-white/20"
                            : "bg-home-orange/15 text-home-orange border border-home-orange/30",
                        )}
                      >
                        Em breve
                      </span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 transition-transform duration-200 ml-0.5",
                          isInfluencersGroupActive ? "text-white/80" : "text-home-muted",
                          !isInfluencersExpanded && "-rotate-90",
                        )}
                      />
                    </button>

                    {/* Submenu de AI Influencers Studio (Visão Geral, Biblioteca, Criador, UGC Studio, Projetos, Licenças) */}
                    {isInfluencersExpanded && (
                      <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-home-border/60 pl-2 py-0.5">
                        {INFLUENCERS_SUBITEMS.map((sub) => {
                          const isSubActive =
                            isInfluencersGroupActive &&
                            (influencersSubView || "visao_geral") === sub.id;
                          const SubIcon = sub.icon;

                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (sub.ready) {
                                  onNavigate("influencers", sub.label);
                                  onNavigateInfluencersSub?.(sub.id);
                                  onClose?.();
                                } else {
                                  toast.info(
                                    `${sub.label} estará disponível em breve nas próximas etapas do AI Influencers Studio.`,
                                  );
                                }
                              }}
                              className={cn(
                                "group flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium transition-all duration-150 cursor-pointer",
                                isSubActive
                                  ? "bg-home-orange text-white font-bold shadow-[0_0_15px_rgba(255,98,0,0.35)]"
                                  : "text-home-muted hover:bg-home-surface-strong hover:text-white",
                              )}
                            >
                              <SubIcon
                                className={cn(
                                  "size-3.5 shrink-0 transition-colors",
                                  isSubActive
                                    ? "text-white"
                                    : "text-home-muted group-hover:text-white",
                                )}
                              />
                              <span className="truncate flex-1">{sub.label}</span>
                              {!sub.ready && (
                                <span className="text-[9px] font-medium text-home-muted/70 group-hover:text-home-muted">
                                  Em breve
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              if (isCollapsed) {
                return (
                  <button
                    key={item.label}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    title={item.label}
                    onClick={() => openItem(item)}
                    className={cn(
                      "group relative flex h-9 w-full items-center justify-center rounded-lg text-left transition-colors cursor-pointer",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                      active
                        ? "bg-home-orange text-white shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                        : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                    )}
                  >
                    {item.brandMark ? (
                      <span className="flex size-4.5 items-center justify-center rounded-sm bg-home-orange/20 text-[9px] font-black text-home-orange">
                        {item.brandMark}
                      </span>
                    ) : Icon ? (
                      <Icon
                        aria-hidden="true"
                        className={cn(
                          "size-4.5 shrink-0",
                          active ? "text-white" : item.iconClassName,
                        )}
                      />
                    ) : null}
                    {notificationCount ? (
                      <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-home-orange ring-2 ring-home-background" />
                    ) : item.badge ? (
                      <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-home-amber ring-2 ring-home-background" />
                    ) : null}
                  </button>
                );
              }

              return (
                <button
                  key={item.label}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => openItem(item)}
                  className={cn(
                    "group flex h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium transition-colors cursor-pointer",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
                    active
                      ? "bg-home-orange text-white shadow-[0_0_20px_rgba(255,98,0,0.3)]"
                      : "text-home-foreground/80 hover:bg-home-surface-strong hover:text-home-foreground",
                  )}
                >
                  {item.brandMark ? (
                    <span className="flex size-4.5 items-center justify-center rounded-sm bg-home-orange/20 text-[9px] font-black text-home-orange shrink-0">
                      {item.brandMark}
                    </span>
                  ) : Icon ? (
                    <Icon
                      aria-hidden="true"
                      className={cn("size-4 shrink-0", active ? "text-white" : item.iconClassName)}
                    />
                  ) : null}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {notificationCount ? (
                    <span className="shrink-0 flex size-5 items-center justify-center rounded-full bg-home-orange text-[10px] font-bold text-white shadow-[0_0_10px_rgba(255,98,0,0.4)]">
                      {notificationCount}
                    </span>
                  ) : item.badge ? (
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[8px] font-bold uppercase tracking-wider",
                        item.badge === "Novo"
                          ? "bg-home-orange text-white"
                          : "border border-home-amber/40 bg-home-amber/10 text-home-amber",
                      )}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function UserFooter({
  user,
  onNavigate,
  isSuperAdmin,
  isCollapsed = false,
}: Pick<DashboardSidebarProps, "user" | "onNavigate" | "isSuperAdmin"> & {
  isCollapsed?: boolean;
}) {
  const displayName = user.name && user.name !== "Meu Perfil" ? user.name : "Marcos Gonçalves";
  const displayEmail =
    user.email && user.email !== "Configurar perfil" ? user.email : "marcosgflow@gmail.com";
  const avatarSrc =
    user.avatarUrl ||
    "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80";

  const handleSignOut = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await supabase.auth.signOut();
      window.location.href = "/auth";
    } catch (err) {
      console.error("Erro ao encerrar sessão:", err);
      window.location.href = "/auth";
    }
  };

  if (isCollapsed) {
    return (
      <div className="flex flex-col items-center border-t border-home-border/60 py-3 gap-2">
        <ProfileAccessMenu
          user={{
            name: displayName,
            email: displayEmail,
            avatarUrl: avatarSrc,
            initials: user.initials || "MG",
          }}
          isSuperAdmin={isSuperAdmin}
          onOpenProfile={() => onNavigate("settings", "Meu perfil")}
          align="start"
          side="right"
        >
          <button
            type="button"
            title={`${displayName} (${displayEmail}) — Abrir perfil`}
            aria-label="Abrir opções da conta"
            className={cn(
              "flex items-center justify-center p-1 rounded-xl text-center",
              "cursor-pointer transition-colors hover:bg-home-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
            )}
          >
            <Avatar className="size-8.5 shrink-0 border border-home-border">
              <AvatarImage src={avatarSrc} alt={displayName} />
              <AvatarFallback className="bg-home-surface-strong text-xs font-semibold text-home-foreground">
                {user.initials || "MG"}
              </AvatarFallback>
            </Avatar>
          </button>
        </ProfileAccessMenu>

        <button
          type="button"
          onClick={handleSignOut}
          title="Sair da plataforma"
          aria-label="Sair da plataforma"
          className="flex size-8 items-center justify-center rounded-lg text-home-muted transition-colors hover:bg-rose-500/15 hover:text-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 cursor-pointer"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="border-t border-home-border/60 bg-home-surface/20">
      <div className="flex items-center justify-between gap-1 p-2">
        <div className="min-w-0 flex-1">
          <ProfileAccessMenu
            user={{
              name: displayName,
              email: displayEmail,
              avatarUrl: avatarSrc,
              initials: user.initials || "MG",
            }}
            isSuperAdmin={isSuperAdmin}
            onOpenProfile={() => onNavigate("settings", "Meu perfil")}
            align="start"
            side="right"
          >
            <button
              type="button"
              aria-label="Abrir opções da conta"
              className={cn(
                "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left",
                "cursor-pointer transition-colors hover:bg-home-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
              )}
            >
              <Avatar className="size-8.5 shrink-0 border border-home-border">
                <AvatarImage src={avatarSrc} alt={displayName} />
                <AvatarFallback className="bg-home-surface-strong text-xs font-semibold text-home-foreground">
                  {user.initials || "MG"}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-home-foreground">{displayName}</p>
                <p className="truncate text-[10px] text-home-muted">{displayEmail}</p>
              </div>
              <ChevronsUpDown className="size-3.5 shrink-0 text-home-muted" aria-hidden="true" />
            </button>
          </ProfileAccessMenu>
        </div>

        {/* Botão direto de Sair da plataforma */}
        <button
          type="button"
          onClick={handleSignOut}
          title="Sair da plataforma"
          aria-label="Sair da plataforma"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-home-muted transition-colors hover:bg-rose-500/15 hover:text-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 cursor-pointer"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function DashboardSidebar(props: DashboardSidebarProps) {
  const { isSuperAdmin } = props;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("flow_sidebar_collapsed") === "true";
  });

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("flow_sidebar_collapsed", String(next));
      return next;
    });
  };

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-home-border bg-home-background transition-[width] duration-200 ease-in-out lg:flex",
          isCollapsed ? "w-[72px]" : "w-[232px] xl:w-[260px]",
        )}
      >
        <div
          className={cn(
            "flex h-16 shrink-0 items-center px-4",
            isCollapsed ? "justify-center px-2" : "justify-between",
          )}
        >
          {isCollapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="group flex size-9 items-center justify-center rounded-xl border border-home-border/60 bg-home-surface/60 text-home-foreground transition-all hover:border-home-orange/40 hover:bg-home-surface-strong hover:text-white cursor-pointer"
              title="Expandir menu lateral"
              aria-label="Expandir menu lateral"
            >
              <PanelLeftOpen className="size-5 text-home-muted group-hover:text-home-orange transition-colors" />
            </button>
          ) : (
            <>
              <Link to="/" className="flex items-center min-w-0" aria-label="Flow Business">
                <FlowLeadsLogo variant="dark" className="h-8 max-w-45" />
              </Link>
              <button
                type="button"
                onClick={toggleCollapsed}
                className="flex size-8 items-center justify-center rounded-lg text-home-muted transition-colors hover:bg-home-surface-strong hover:text-white cursor-pointer"
                title="Recolher menu lateral"
                aria-label="Recolher menu lateral"
              >
                <PanelLeftClose className="size-4.5" />
              </button>
            </>
          )}
        </div>
        <SidebarNavigation
          activeSection={props.activeSection}
          campanhasSubView={props.campanhasSubView}
          marketingSubView={props.marketingSubView}
          influencersSubView={props.influencersSubView}
          onNavigate={props.onNavigate}
          onNavigateCampanhasSub={props.onNavigateCampanhasSub}
          onNavigateMarketingSub={props.onNavigateMarketingSub}
          onNavigateInfluencersSub={props.onNavigateInfluencersSub}
          unreadNotifications={props.unreadNotifications}
          isCollapsed={isCollapsed}
        />
        <UserFooter
          user={props.user}
          onNavigate={props.onNavigate}
          isSuperAdmin={isSuperAdmin}
          isCollapsed={isCollapsed}
        />
      </aside>

      <div className="fixed inset-x-0 top-0 z-50 flex h-14 items-center justify-between border-b border-home-border bg-home-background/95 px-4 backdrop-blur-md lg:hidden">
        <FlowLeadsLogo variant="dark" className="h-8 max-w-45" />
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="rounded-lg border border-home-border p-2 text-home-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange"
          aria-label="Abrir menu"
        >
          <Menu className="size-5" />
        </button>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-60 lg:hidden">
          <button
            type="button"
            aria-label="Fechar menu"
            className="absolute inset-0 bg-home-background/80 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative flex h-full w-[min(20rem,88vw)] flex-col border-r border-home-border bg-home-background shadow-2xl">
            <div className="flex h-16 items-center justify-between px-5">
              <FlowLeadsLogo variant="dark" className="h-8 max-w-45" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-home-muted hover:bg-home-surface hover:text-home-foreground"
                aria-label="Fechar menu"
              >
                <X className="size-5" />
              </button>
            </div>
            <SidebarNavigation
              activeSection={props.activeSection}
              campanhasSubView={props.campanhasSubView}
              marketingSubView={props.marketingSubView}
              influencersSubView={props.influencersSubView}
              onNavigate={props.onNavigate}
              onNavigateCampanhasSub={props.onNavigateCampanhasSub}
              onNavigateMarketingSub={props.onNavigateMarketingSub}
              onNavigateInfluencersSub={props.onNavigateInfluencersSub}
              unreadNotifications={props.unreadNotifications}
              onClose={() => setMobileOpen(false)}
            />
            <UserFooter
              user={props.user}
              onNavigate={props.onNavigate}
              isSuperAdmin={isSuperAdmin}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}
