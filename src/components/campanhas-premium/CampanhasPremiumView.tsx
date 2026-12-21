import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot } from "lucide-react";
import { DashboardHeader } from "@/components/home-premium/DashboardHeader";
import { GestaoProducaoView } from "./GestaoProducaoView";
import { ResultadosCampanhaView } from "./ResultadosCampanhaView";
import { BibliotecaTemplatesView } from "./templates/BibliotecaTemplatesView";
import { EstudioCampanhasView } from "./estudio/EstudioCampanhasView";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  concluirCampanha,
  excluirCampanha,
  listarCampanhas,
  reabrirCampanha,
  renomearCampanha,
} from "@/services/campanhas";
import type { Campanha } from "@/types";
import { type CampanhaPremiumItem, type MetricCardItem } from "./campanhas-premium-data";
import { CampanhasHeader } from "./CampanhasHeader";
import { CampanhasPerformanceChart } from "./CampanhasPerformanceChart";
import { CampanhasStatsCards } from "./CampanhasStatsCards";
import { CampanhasTable } from "./CampanhasTable";
import { CampanhaSummaryPanel } from "./CampanhaSummaryPanel";
import { CriarCampanhaModal } from "./CriarCampanhaModal";
import { SelecionarCampanhaModal } from "./SelecionarCampanhaModal";
import { CampanhaConfiguracaoWizard } from "./CampanhaConfiguracaoWizard";
import { AiWhatsAppCampaignDialog } from "./AiWhatsAppCampaignDialog";
import { HelpTip } from "@/components/ui/help-tip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type CampanhasSubView = "central" | "estudio" | "gestao" | "resultados" | "templates";

export interface CampanhasPremiumViewProps {
  user?: {
    name: string;
    avatarUrl: string;
    initials: string;
  };
  unreadNotifications?: number;
  activeSubView?: CampanhasSubView;
  onSubViewChange?: (subView: CampanhasSubView) => void;
  selectedCampanhaContext?: Campanha | null;
  onSelectCampanhaContext?: (c: Campanha | null) => void;
  preselectedListId?: string | null;
  onClearPreselectedList?: () => void;
}

export function CampanhasPremiumView({
  user = {
    name: "Usuário",
    avatarUrl: "",
    initials: "U",
  },
  unreadNotifications = 0,
  activeSubView,
  onSubViewChange,
  selectedCampanhaContext,
  onSelectCampanhaContext,
  preselectedListId = null,
  onClearPreselectedList,
}: CampanhasPremiumViewProps) {
  // Controle de subview ativa e contexto compartilhado da campanha selecionada
  const [internalSubView, setInternalSubView] = useState<CampanhasSubView>("central");
  const [internalCampanha, setInternalCampanha] = useState<Campanha | null>(null);

  const currentSubView = activeSubView ?? internalSubView;
  const currentCampanha =
    selectedCampanhaContext !== undefined ? selectedCampanhaContext : internalCampanha;

  const handleSubViewChange = (sub: CampanhasSubView) => {
    setInternalSubView(sub);
    onSubViewChange?.(sub);
  };

  const handleSetCampanha = (camp: Campanha | null) => {
    setInternalCampanha(camp);
    onSelectCampanhaContext?.(camp);
  };

  // A central só apresenta registros confirmados pelo backend.
  const [campanhasList, setCampanhasList] = useState<CampanhaPremiumItem[]>([]);
  const [campanhasReais, setCampanhasReais] = useState<Campanha[]>([]);
  const [selectedCampanha, setSelectedCampanha] = useState<CampanhaPremiumItem | null>(null);
  const [metrics, setMetrics] = useState<MetricCardItem[]>([]);

  // Estados de modais e fluxos
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [channelFilter, setChannelFilter] = useState<"all" | "whatsapp" | "email">("all");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [studioCampaignId, setStudioCampaignId] = useState<string | null>(null);

  // Carrega campanhas reais do Supabase e consolida métricas reais
  const carregarDadosReais = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [camps, redesignsResult, propostasResult] = await Promise.all([
        listarCampanhas("all"),
        supabase.from("redesigns").select("id", { count: "exact", head: true }),
        supabase
          .from("propostas")
          .select("id", { count: "exact", head: true })
          .eq("status", "enviada"),
      ]);
      if (redesignsResult.error) throw redesignsResult.error;
      if (propostasResult.error) throw propostasResult.error;
      const countRedesigns = redesignsResult.count ?? 0;
      const countPropostasEnviadas = propostasResult.count ?? 0;

      setCampanhasReais(camps);
      const mapped: CampanhaPremiumItem[] = camps.map((c) => ({
        id: c.id,
        name: c.nome,
        niche: c.list_name ?? "Lista não informada",
        channel: c.canal,
        channelLabel:
          c.canal === "whatsapp" ? (c.ai_auto_reply ? "WhatsApp · IA" : "WhatsApp") : "E-mail",
        leadsCount: c.total,
        etapa:
          c.enviado > 0
            ? "envio"
            : c.aprovado > 0
              ? "aprovacao"
              : c.rascunho > 0
                ? "site_gerado"
                : "preparacao",
        status:
          c.status === "rascunho" || c.status === "em_revisao"
            ? c.status
            : c.status === "concluida"
              ? "concluida"
              : "em_producao",
        stepperStep: c.enviado > 0 ? 5 : c.aprovado > 0 ? 4 : c.rascunho > 0 ? 2 : 1,
        responsible: {
          name: user.name || "Usuário",
          initials: user.initials || "U",
          avatarUrl: user.avatarUrl,
        },
        lastAction: new Date(c.atualizado_em ?? c.criada_em).toLocaleDateString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
      }));
      setCampanhasList(mapped);
      setSelectedCampanha(
        (current) => mapped.find((c) => c.id === current?.id) ?? mapped[0] ?? null,
      );

      const totalAtivas = camps.filter((c) => c.status === "ativa").length;
      const totalLeads = camps.reduce((acc, c) => acc + c.total, 0);
      const totalFalhas = camps.reduce((acc, c) => acc + c.erro, 0);

      setMetrics([
        {
          id: "ativas",
          label: "Campanhas ativas",
          value: String(totalAtivas),
          change: "",
          accent: "orange",
          bars: [],
        },
        {
          id: "leads",
          label: "Leads em campanha",
          value: totalLeads.toLocaleString("pt-BR"),
          change: "",
          accent: "purple",
          bars: [],
        },
        {
          id: "sites",
          label: "Sites gerados",
          value: countRedesigns.toLocaleString("pt-BR"),
          change: "",
          accent: "green",
          bars: [],
        },
        {
          id: "propostas",
          label: "Propostas enviadas",
          value: countPropostasEnviadas.toLocaleString("pt-BR"),
          change: "",
          accent: "blue",
          bars: [],
        },
        {
          id: "falhas",
          label: "Falhas registradas",
          value: totalFalhas.toLocaleString("pt-BR"),
          change: "",
          accent: "amber",
          bars: [],
        },
      ]);
    } catch (error) {
      setCampanhasReais([]);
      setCampanhasList([]);
      setSelectedCampanha(null);
      setMetrics([]);
      setLoadError(error instanceof Error ? error.message : "Falha ao carregar campanhas");
    } finally {
      setLoading(false);
    }
  }, [user.name, user.initials, user.avatarUrl]);

  useEffect(() => {
    carregarDadosReais();
  }, [carregarDadosReais]);

  const filteredCampanhasList =
    channelFilter === "all"
      ? campanhasList
      : campanhasList.filter((c) => c.channel === channelFilter);

  useEffect(() => {
    if (selectedCampanha && !filteredCampanhasList.some((c) => c.id === selectedCampanha.id)) {
      setSelectedCampanha(filteredCampanhasList[0] ?? null);
    } else if (!selectedCampanha && filteredCampanhasList.length > 0) {
      setSelectedCampanha(filteredCampanhasList[0]);
    }
  }, [channelFilter, filteredCampanhasList, selectedCampanha]);

  // Abertura da revisão da campanha
  const handleOpenCampanha = (camp: CampanhaPremiumItem) => {
    if (camp.channel === "whatsapp") {
      setSelectedCampanha(camp);
      toast.info(
        `Campanha WhatsApp "${camp.name}" selecionada. Para gerenciar filas e chips, acesse Gestão → WhatsApp → Campanhas.`,
      );
      return;
    }
    // Procura na lista de campanhas reais do Supabase
    const realCamp = campanhasReais.find((c) => c.id === camp.id);
    if (!realCamp) {
      toast.error("Campanha não encontrada. Atualize a listagem.");
      return;
    }
    handleSetCampanha(realCamp);
    if (realCamp.status === "rascunho" || realCamp.status === "em_revisao") {
      setStudioCampaignId(realCamp.id);
      handleSubViewChange("estudio");
    } else {
      setStudioCampaignId(null);
      handleSubViewChange("gestao");
    }
  };

  // Renomear campanha
  const handleRenameCampanha = async (camp: CampanhaPremiumItem) => {
    const novoNome = prompt("Novo nome da campanha:", camp.name);
    if (!novoNome || !novoNome.trim() || novoNome.trim() === camp.name) return;

    try {
      if (campanhasReais.some((c) => c.id === camp.id)) {
        await renomearCampanha(camp.id, novoNome.trim());
      }
      setCampanhasList((prev) =>
        prev.map((c) => (c.id === camp.id ? { ...c, name: novoNome.trim() } : c)),
      );
      if (selectedCampanha?.id === camp.id) {
        setSelectedCampanha((prev) => (prev ? { ...prev, name: novoNome.trim() } : null));
      }
      toast.success("Campanha renomeada com sucesso.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao renomear campanha");
    }
  };

  // Excluir campanha: confirmação dentro da ferramenta (o confirm() do navegador some em
  // automações e não explica o que acontece com leads e listas).
  const [campanhaParaExcluir, setCampanhaParaExcluir] = useState<CampanhaPremiumItem | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  const handleDeleteCampanha = (camp: CampanhaPremiumItem) => setCampanhaParaExcluir(camp);

  const confirmarExclusao = async () => {
    const camp = campanhaParaExcluir;
    if (!camp) return;
    setExcluindo(true);
    try {
      if (campanhasReais.some((c) => c.id === camp.id)) {
        await excluirCampanha(camp.id);
      }
      setCampanhasList((prev) => prev.filter((c) => c.id !== camp.id));
      if (selectedCampanha?.id === camp.id) {
        const next = campanhasList.find((c) => c.id !== camp.id) ?? null;
        setSelectedCampanha(next);
      }
      toast.success("Campanha excluída. Seus leads e listas continuam salvos.");
      setCampanhaParaExcluir(null);
    } catch (e) {
      toast.error(
        e instanceof Error && e.message
          ? `Não foi possível excluir a campanha: ${e.message}`
          : "Não foi possível excluir a campanha.",
      );
    } finally {
      setExcluindo(false);
    }
  };

  // Concluir ou reabrir campanha
  const handleToggleStatus = async (camp: CampanhaPremiumItem) => {
    try {
      const isConcluida = camp.status === "concluida";
      if (campanhasReais.some((c) => c.id === camp.id)) {
        if (isConcluida) {
          await reabrirCampanha(camp.id);
        } else {
          await concluirCampanha(camp.id);
        }
      }

      const nextStatus = isConcluida ? "em_producao" : "concluida";
      setCampanhasList((prev) =>
        prev.map((c) => (c.id === camp.id ? { ...c, status: nextStatus } : c)),
      );
      if (selectedCampanha?.id === camp.id) {
        setSelectedCampanha((prev) => (prev ? { ...prev, status: nextStatus } : null));
      }
      toast.success(isConcluida ? "Campanha reaberta." : "Campanha marcada como concluída.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao alterar status da campanha");
    }
  };

  // Subview Estúdio de Campanhas (Tela 02 - Prompt 51)
  if (currentSubView === "estudio") {
    return (
      <EstudioCampanhasView
        user={user}
        unreadNotifications={unreadNotifications}
        preselectedListId={preselectedListId}
        campaignId={studioCampaignId}
        onBack={() => {
          onClearPreselectedList?.();
          handleSubViewChange("central");
        }}
        onCampaignCreated={() => {
          onClearPreselectedList?.();
          handleSubViewChange("central");
          carregarDadosReais();
        }}
      />
    );
  }

  // Subview Biblioteca de Templates (Tela 01 - Prompt 50)
  if (currentSubView === "templates") {
    return (
      <BibliotecaTemplatesView
        user={user}
        unreadNotifications={unreadNotifications}
        onBackToCampanhas={() => handleSubViewChange("central")}
        onSelectTemplateForCampaign={(templateId) => {
          setStudioCampaignId(null);
          handleSubViewChange("estudio");
        }}
      />
    );
  }

  // Se a subview for Resultados e Métricas (Tela 3)
  if (currentSubView === "resultados") {
    if (currentCampanha) {
      return (
        <ResultadosCampanhaView
          campanha={currentCampanha}
          user={user}
          unreadNotifications={unreadNotifications}
          onBackToCentral={() => handleSubViewChange("central")}
          onBackToProducao={() => handleSubViewChange("gestao")}
        />
      );
    }

    // Se nenhuma campanha estiver selecionada (Regra 5)
    if (preselectedListId) {
      // Se há uma lista pré-selecionada (vindo de Minhas Listas), mostra o wizard de configuração
      return (
        <div className="relative min-h-svh bg-home-background">
          <div className="opacity-40 pointer-events-none filter blur-[1px]">
            <DashboardHeader user={user} unreadNotifications={unreadNotifications} />
            <main className="mx-auto max-w-[1720px] space-y-4 px-4 py-5 sm:px-6 lg:px-7">
              <CampanhasHeader
                onNewCampaign={() => setIsCreateModalOpen(true)}
                onOpenTemplates={() => handleSubViewChange("templates")}
              />
              <CampanhasStatsCards metrics={metrics} />
            </main>
          </div>

          <CampanhaConfiguracaoWizard
            listaId={preselectedListId}
            onClose={() => {
              onClearPreselectedList?.();
            }}
            onConfigComplete={(config) => {
              // According to Prompt 49, we should not automatically create an active campaign
              // Instead, we complete the configuration and let the user decide when to start
              toast.info("A configuração não foi persistida; revise-a novamente antes de sair.");
              // In a full implementation, we would save this config and allow the user to start the campaign later
            }}
          />
        </div>
      );
    }

    // Se nenhuma campanha estiver selecionada e nenhuma lista pré-selecionada, apresenta o seletor modal com as campanhas reais
    return (
      <div className="relative min-h-svh bg-home-background">
        <div className="opacity-40 pointer-events-none filter blur-[1px]">
          <DashboardHeader user={user} unreadNotifications={unreadNotifications} />
          <main className="mx-auto max-w-[1720px] space-y-4 px-4 py-5 sm:px-6 lg:px-7">
            <CampanhasHeader
              onNewCampaign={() => setIsCreateModalOpen(true)}
              onOpenTemplates={() => handleSubViewChange("templates")}
            />
            <CampanhasStatsCards metrics={metrics} />
          </main>
        </div>

        <SelecionarCampanhaModal
          isOpen={true}
          targetView="resultados"
          campanhas={campanhasReais}
          isLoading={loading}
          onSelect={(c) => {
            handleSetCampanha(c);
          }}
          onClose={() => {
            handleSubViewChange("central");
          }}
          onCreateNew={() => {
            handleSubViewChange("central");
            setIsCreateModalOpen(true);
          }}
        />
      </div>
    );
  }

  // Se a subview for Gestão e Produção (Tela 2)
  if (currentSubView === "gestao") {
    if (currentCampanha) {
      return (
        <GestaoProducaoView
          campanha={currentCampanha}
          user={user}
          unreadNotifications={unreadNotifications}
          onBack={() => {
            handleSubViewChange("central");
            carregarDadosReais();
          }}
        />
      );
    }

    // Se nenhuma campanha estiver selecionada (Regra 5)
    if (preselectedListId) {
      // Se há uma lista pré-selecionada (vindo de Minhas Listas), mostra o wizard de configuração
      return (
        <div className="relative min-h-svh bg-home-background">
          <div className="opacity-40 pointer-events-none filter blur-[1px]">
            <DashboardHeader user={user} unreadNotifications={unreadNotifications} />
            <main className="mx-auto max-w-[1720px] space-y-4 px-4 py-5 sm:px-6 lg:px-7">
              <CampanhasHeader
                onNewCampaign={() => setIsCreateModalOpen(true)}
                onOpenTemplates={() => handleSubViewChange("templates")}
              />
              <CampanhasStatsCards metrics={metrics} />
            </main>
          </div>

          <CampanhaConfiguracaoWizard
            listaId={preselectedListId}
            onClose={() => {
              onClearPreselectedList?.();
            }}
            onConfigComplete={(config) => {
              // According to Prompt 49, we should not automatically create an active campaign
              // Instead, we complete the configuration and let the user decide when to start
              toast.info("A configuração não foi persistida; revise-a novamente antes de sair.");
              // In a full implementation, we would save this config and allow the user to start the campaign later
            }}
          />
        </div>
      );
    }

    // Se nenhuma campanha estiver selecionada e nenhuma lista pré-selecionada, apresenta o seletor modal com as campanhas reais
    return (
      <div className="relative min-h-svh bg-home-background">
        <div className="opacity-40 pointer-events-none filter blur-[1px]">
          <DashboardHeader user={user} unreadNotifications={unreadNotifications} />
          <main className="mx-auto max-w-[1720px] space-y-4 px-4 py-5 sm:px-6 lg:px-7">
            <CampanhasHeader
              onNewCampaign={() => setIsCreateModalOpen(true)}
              onOpenTemplates={() => handleSubViewChange("templates")}
            />
            <CampanhasStatsCards metrics={metrics} />
          </main>
        </div>

        <SelecionarCampanhaModal
          isOpen={true}
          targetView="gestao"
          campanhas={campanhasReais}
          isLoading={loading}
          onSelect={(c) => {
            handleSetCampanha(c);
          }}
          onClose={() => {
            handleSubViewChange("central");
          }}
          onCreateNew={() => {
            handleSubViewChange("central");
            setIsCreateModalOpen(true);
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-svh bg-home-background text-home-foreground">
      {/* Topbar com busca global e perfil */}
      <DashboardHeader user={user} unreadNotifications={unreadNotifications} />

      {/* Conteúdo Principal */}
      <main className="mx-auto max-w-[1720px] space-y-4 px-4 py-5 sm:px-6 lg:px-7">
        {/* Cabeçalho da página: Título + Botão Modelos + Botão Nova Campanha */}
        <CampanhasHeader
          onNewCampaign={() => {
            setStudioCampaignId(null);
            handleSubViewChange("estudio");
          }}
          onOpenTemplates={() => handleSubViewChange("templates")}
        />

        {/* 5 Cards de Métricas Superiores */}
        <CampanhasStatsCards metrics={metrics} />

        {/* Composição: Tabela Central + Painel Lateral Direito */}
        <section
          className={cn(
            "grid gap-4 items-start",
            "lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_390px] 2xl:grid-cols-[1fr_420px]",
          )}
        >
          {/* Coluna Esquerda / Central: Filtro de Canal + Tabela + Gráfico de Desempenho */}
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-home-border bg-home-surface/80 px-3 py-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: "all", label: "Todas" },
                    { key: "whatsapp", label: "WhatsApp" },
                    { key: "email", label: "E-mail" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setChannelFilter(tab.key)}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                      channelFilter === tab.key
                        ? "bg-orange-500 text-white"
                        : "text-home-muted hover:bg-white/5 hover:text-white",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <HelpTip id="sdr_autonomo" align="end" />
                <button
                  type="button"
                  onClick={() => setIsAiModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
                >
                  <Bot className="h-3.5 w-3.5" /> Ative o SDR Autônomo (WhatsApp)
                </button>
              </div>
            </div>

            <CampanhasTable
              campanhas={filteredCampanhasList}
              selectedCampanhaId={selectedCampanha?.id ?? null}
              onSelectCampanha={setSelectedCampanha}
              onOpenCampanha={handleOpenCampanha}
              onRenameCampanha={handleRenameCampanha}
              onDeleteCampanha={handleDeleteCampanha}
              onToggleStatus={handleToggleStatus}
              onAddLeads={(c) => toast.info(`Adicionar leads na campanha: ${c.name}`)}
              onGenerateSite={(c) => toast.info(`Gerar sites com IA para ${c.name}`)}
              onSendProposal={(c) => toast.info(`Disparo de propostas para ${c.name}`)}
            />

            <CampanhasPerformanceChart data={[]} />
          </div>

          {/* Coluna Direita: Painel Lateral com os 4 Cards */}
          <div className="min-w-0">
            {selectedCampanha ? (
              <CampanhaSummaryPanel campanha={selectedCampanha} />
            ) : (
              <>
                {preselectedListId ? (
                  <CampanhaConfiguracaoWizard
                    listaId={preselectedListId}
                    onClose={() => {
                      onClearPreselectedList?.();
                    }}
                    onConfigComplete={(config) => {
                      // According to Prompt 49, we should not automatically create an active campaign
                      // Instead, we complete the configuration and let the user decide when to start
                      toast.info(
                        "A configuração não foi persistida; revise-a novamente antes de sair.",
                      );
                      // In a full implementation, we would save this config and allow the user to start the campaign later
                    }}
                  />
                ) : (
                  <div className="rounded-2xl border border-dashed border-home-border bg-home-surface/80 p-8 text-center text-sm text-home-muted">
                    {loadError
                      ? `Não foi possível carregar as campanhas: ${loadError}`
                      : loading
                        ? "Carregando campanhas..."
                        : "Nenhuma campanha real disponível."}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      {/* Modal de Criação de Campanha a partir de Lista */}
      <CriarCampanhaModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={() => {
          carregarDadosReais();
        }}
      />

      {/* Desmontado ao fechar: a configuração de uma campanha não passa para a próxima. */}
      {isAiModalOpen && (
        <AiWhatsAppCampaignDialog
          open
          onClose={() => setIsAiModalOpen(false)}
          onCreated={() => {
            carregarDadosReais();
          }}
        />
      )}

      <AlertDialog
        open={campanhaParaExcluir !== null}
        onOpenChange={(aberto) => {
          if (!aberto && !excluindo) setCampanhaParaExcluir(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a campanha "{campanhaParaExcluir?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Some só a campanha: o cadastro dela, as mensagens preparadas e o vínculo com os
              contatos. Os leads e as listas NÃO são apagados e continuam disponíveis. Mensagens já
              enviadas permanecem no histórico das conversas. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={excluindo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={excluindo}
              onClick={(evento) => {
                evento.preventDefault();
                void confirmarExclusao();
              }}
            >
              {excluindo ? "Excluindo…" : "Excluir campanha"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
