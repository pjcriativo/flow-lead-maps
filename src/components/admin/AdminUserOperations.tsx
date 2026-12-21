import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Download,
  KeyRound,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  adminAcao,
  type OperacaoUsuariosResumo,
  type Plano,
  type UsuarioPlataforma,
} from "@/services/admin";
import { validarEmailAutentico } from "@/lib/email-validation";
import {
  avaliarElegibilidadeExclusao,
  particionarLoteExclusao,
  resumirRespostaExclusao,
  type RespostaExclusaoApi,
} from "@/lib/admin-user-deletion";
import { AdminUserCredentials } from "./AdminUserCredentials";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

type StatusFilter = "todos" | "liberados" | "pendentes" | "com_custo";
const PAGE_SIZE = 12;

const SERVICE_LABELS: Record<string, string> = {
  apify_maps: "Apify · Maps",
  apify_instagram: "Apify · Instagram",
  openai_enrichment: "OpenAI · Enriquecimento",
  whatsapp_evolution: "WhatsApp · Evolution",
  geoapify_free: "Geoapify",
  osm_free: "OpenStreetMap",
};

function usd(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: value < 1 ? 4 : 2,
    maximumFractionDigits: value < 1 ? 4 : 2,
  });
}

function compact(value: number | null | undefined): string {
  if (value === null || value === undefined) return "Ilimitado";
  return Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Sem atividade rastreada";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

function serviceLabel(service: string): string {
  return SERVICE_LABELS[service] ?? service.replaceAll("_", " ");
}

function userPlan(user: UsuarioPlataforma, plans: Plano[]): Plano | undefined {
  return plans.find((plan) => plan.id === user.plano_id);
}

function usagePercent(used: number, limit: number | null | undefined): number {
  if (!limit || limit <= 0) return 0;
  return Math.min(100, (used / limit) * 100);
}

function csvEscape(value: string | number): string {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function StatusPill({ user }: { user: UsuarioPlataforma }) {
  if (user.is_super_admin) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#F97316]/40 bg-[#F97316]/15 px-2 py-0.5 text-[10px] font-bold text-[#F97316]">
        <ShieldCheck className="h-3 w-3" />
        Super admin
      </span>
    );
  }
  if (user.acesso_liberado) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
        <CheckCircle2 className="h-3 w-3" />
        Liberado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
      <Clock3 className="h-3 w-3" />
      Pendente
    </span>
  );
}

function KpiCompactCard({
  icon: Icon,
  label,
  value,
  detail,
  accent = "orange",
}: {
  icon: typeof Activity;
  label: string;
  value: string;
  detail: string;
  accent?: "orange" | "amber" | "purple" | "emerald";
}) {
  const accentMap = {
    orange: "border-[#F97316]/25 bg-[#F97316]/10 text-[#F97316]",
    amber: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    purple: "border-purple-500/25 bg-purple-500/10 text-purple-300",
    emerald: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400",
  } as const;

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#20242E] bg-[#12141A] p-4 shadow-lg">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {label}
        </p>
        <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">{value}</p>
        <p className="mt-0.5 truncate text-[11px] text-slate-400">{detail}</p>
      </div>
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
          accentMap[accent],
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
    </div>
  );
}

export function AdminUserOperations({
  usuarios,
  planos,
  resumo,
  onMudou,
}: {
  usuarios: UsuarioPlataforma[];
  planos: Plano[];
  resumo?: OperacaoUsuariosResumo;
  onMudou: () => void;
}) {
  const [actorId, setActorId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todos");
  const [planFilter, setPlanFilter] = useState<string>("todos");
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    () => usuarios[0]?.id ?? null,
  );
  const [mobileShowProfile, setMobileShowProfile] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);

  // Seleção em lote
  const [batchSelected, setBatchSelected] = useState<Set<string>>(new Set());

  // Modais
  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [accessUser, setAccessUser] = useState<UsuarioPlataforma | null>(null);
  const [accessPlanId, setAccessPlanId] = useState("");
  const [editPlanUser, setEditPlanUser] = useState<UsuarioPlataforma | null>(null);
  const [editPlanId, setEditPlanId] = useState("");
  const [editLeadsOverride, setEditLeadsOverride] = useState("");
  const [editSitesOverride, setEditSitesOverride] = useState("");
  const [editSitesBonus, setEditSitesBonus] = useState("");

  // Modal de exclusão
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<UsuarioPlataforma[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteWithData, setDeleteWithData] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    supabase.auth.getUser().then(({ data }) => {
      if (ativo) setActorId(data.user?.id ?? null);
    });
    return () => {
      ativo = false;
    };
  }, []);

  const activePlans = useMemo(() => planos.filter((plan) => plan.ativo), [planos]);

  const planOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of planos) names.add(p.nome);
    for (const u of usuarios) {
      const n = u.plano_nome || u.plan;
      if (n) names.add(n);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [planos, usuarios]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    return usuarios.filter((user) => {
      if (
        query &&
        !`${user.full_name ?? ""} ${user.email} ${user.org_nome ?? ""}`
          .toLocaleLowerCase("pt-BR")
          .includes(query)
      ) {
        return false;
      }
      if (statusFilter === "liberados" && (!user.acesso_liberado || user.is_super_admin)) {
        return false;
      }
      if (statusFilter === "pendentes" && (user.acesso_liberado || user.is_super_admin)) {
        return false;
      }
      if (statusFilter === "com_custo" && user.operacao.custo_mes_usd <= 0) {
        return false;
      }
      if (planFilter !== "todos") {
        const userPlanName = user.plano_nome || user.plan || "Sem plano";
        if (userPlanName !== planFilter) return false;
      }
      return true;
    });
  }, [planFilter, search, statusFilter, usuarios]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(currentPage, totalPages);
  const pageStart = (page - 1) * PAGE_SIZE;
  const paginatedUsers = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  // Mantém um usuário válido selecionado no painel direito
  const selectedUser = useMemo(() => {
    if (selectedUserId) {
      const found = usuarios.find((u) => u.id === selectedUserId);
      if (found) return found;
    }
    return filtered[0] ?? usuarios[0] ?? null;
  }, [filtered, selectedUserId, usuarios]);

  const selectedPlan = selectedUser ? userPlan(selectedUser, planos) : undefined;
  const selectedEligibility = selectedUser
    ? avaliarElegibilidadeExclusao(selectedUser, actorId)
    : null;

  // Seleção em lote
  const selectableInPage = paginatedUsers.filter(
    (u) => avaliarElegibilidadeExclusao(u, actorId).elegivel,
  );
  const batchSelectedUsers = usuarios.filter((u) => batchSelected.has(u.id));
  const allPageSelected =
    selectableInPage.length > 0 && selectableInPage.every((u) => batchSelected.has(u.id));

  const batchSummary = useMemo(
    () => particionarLoteExclusao(deleteTargets, actorId),
    [actorId, deleteTargets],
  );

  // KPIs superiores
  const liberatedCount = usuarios.filter((u) => u.acesso_liberado && !u.is_super_admin).length;
  const pendingCount = usuarios.filter((u) => !u.acesso_liberado && !u.is_super_admin).length;
  const totalTodayCost =
    resumo?.custo_hoje_usd ??
    usuarios.reduce((total, u) => total + u.operacao.custo_hoje_usd, 0);
  const totalMonthCost =
    resumo?.custo_mes_usd ?? usuarios.reduce((total, u) => total + u.operacao.custo_mes_usd, 0);
  const connectedWa =
    resumo?.whatsapp_conectados ??
    usuarios.reduce((total, u) => total + u.operacao.whatsapp.conectados, 0);
  const totalWa =
    resumo?.whatsapp_total ?? usuarios.reduce((total, u) => total + u.operacao.whatsapp.total, 0);

  const topConsumers = useMemo(
    () => [...usuarios].sort((a, b) => b.operacao.custo_mes_usd - a.operacao.custo_mes_usd).slice(0, 5),
    [usuarios],
  );

  const toggleBatch = (id: string, checked: boolean) => {
    setBatchSelected((curr) => {
      const next = new Set(curr);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleAllPage = (checked: boolean) => {
    setBatchSelected((curr) => {
      const next = new Set(curr);
      for (const u of selectableInPage) {
        if (checked) next.add(u.id);
        else next.delete(u.id);
      }
      return next;
    });
  };

  const addUser = async () => {
    const validation = validarEmailAutentico(newEmail);
    if (!validation.valido) {
      toast.error(validation.motivo ?? "Informe um e-mail válido.");
      return;
    }
    setBusy(true);
    try {
      const result = await adminAcao("user_add", { email: newEmail.trim() });
      if (!result.ok) {
        toast.error(result.detalhe ?? result.reason ?? "Não foi possível criar a conta.");
        return;
      }
      toast.success("Conta criada e liberada.");
      setAddOpen(false);
      setNewEmail("");
      onMudou();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao criar conta.");
    } finally {
      setBusy(false);
    }
  };

  const changeAccess = async (user: UsuarioPlataforma, enabled: boolean, planId?: string) => {
    setRowBusy(user.id);
    try {
      const result = await adminAcao("user_access_set", {
        user_id: user.id,
        liberado: enabled,
        ...(planId ? { plano_id: planId } : {}),
      });
      if (!result.ok) {
        toast.error(result.detalhe ?? result.reason ?? "Não foi possível alterar o acesso.");
        return;
      }
      toast.success(enabled ? "Acesso liberado." : "Acesso bloqueado.");
      setAccessUser(null);
      onMudou();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao alterar acesso.");
    } finally {
      setRowBusy(null);
    }
  };

  const openEditPlan = (user: UsuarioPlataforma) => {
    setEditPlanUser(user);
    setEditPlanId(user.plano_id ?? activePlans[0]?.id ?? "");
    setEditLeadsOverride(user.leads_override != null ? String(user.leads_override) : "");
    setEditSitesOverride(user.sites_override != null ? String(user.sites_override) : "");
    setEditSitesBonus(String(user.sites_bonus ?? 0));
  };

  const saveEditPlan = async () => {
    if (!editPlanUser) return;
    setBusy(true);
    try {
      if (editPlanId && editPlanId !== editPlanUser.plano_id) {
        const r = await adminAcao("user_plan_set", {
          user_id: editPlanUser.id,
          plano_id: editPlanId,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao atualizar o plano.");
          return;
        }
      }
      const leadsVal = editLeadsOverride.trim() === "" ? null : Number(editLeadsOverride);
      if (leadsVal !== editPlanUser.leads_override) {
        const r = await adminAcao("user_leads_override", {
          user_id: editPlanUser.id,
          limite: leadsVal,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao atualizar limite de leads.");
          return;
        }
      }
      const sitesVal = editSitesOverride.trim() === "" ? null : Number(editSitesOverride);
      if (sitesVal !== editPlanUser.sites_override) {
        const r = await adminAcao("user_sites_override", {
          user_id: editPlanUser.id,
          limite: sitesVal,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao atualizar limite de sites.");
          return;
        }
      }
      const bonusVal = Number(editSitesBonus || 0);
      if (Number.isFinite(bonusVal) && bonusVal !== (editPlanUser.sites_bonus ?? 0)) {
        const r = await adminAcao("user_sites_bonus", {
          user_id: editPlanUser.id,
          bonus: bonusVal,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao atualizar bônus de sites.");
          return;
        }
      }
      toast.success("Plano e cotas atualizados.");
      setEditPlanUser(null);
      onMudou();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar alterações.");
    } finally {
      setBusy(false);
    }
  };

  const openSingleDelete = (user: UsuarioPlataforma) => {
    setDeleteTargets([user]);
    setDeleteConfirm("");
    setDeleteWithData(false);
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const openBatchDelete = () => {
    if (!batchSelectedUsers.length) return;
    setDeleteTargets(batchSelectedUsers);
    setDeleteConfirm("");
    setDeleteWithData(false);
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const executeDelete = async () => {
    const elegiveis = batchSummary.elegiveis;
    if (!elegiveis.length) {
      setDeleteError("Nenhuma conta selecionada está elegível para exclusão.");
      return;
    }

    setBusy(true);
    setDeleteError(null);
    try {
      let rawResult: RespostaExclusaoApi;

      if (elegiveis.length === 1 && deleteWithData) {
        const alvo = elegiveis[0];
        rawResult = await adminAcao("user_delete_forced", {
          user_id: alvo.id,
          confirmar_email: alvo.email,
        });
      } else if (elegiveis.length === 1) {
        rawResult = await adminAcao("user_delete", {
          user_id: elegiveis[0].id,
          allow_with_data: false,
        });
      } else {
        rawResult = await adminAcao("users_delete_bulk", {
          user_ids: elegiveis.map((u) => u.id),
          allow_with_data: false,
        });
      }

      const summary = resumirRespostaExclusao(rawResult);

      for (const msg of summary.mensagensSucesso) toast.success(msg);
      for (const msg of summary.mensagensAviso) toast.warning(msg);
      for (const msg of summary.mensagensErro) toast.error(msg);

      if (summary.deleted > 0) {
        const removedSet = new Set(
          summary.deletedIds.length
            ? summary.deletedIds
            : elegiveis.map((u) => u.id),
        );
        setBatchSelected((curr) => new Set([...curr].filter((id) => !removedSet.has(id))));
        if (selectedUser && removedSet.has(selectedUser.id)) {
          const nextUser = usuarios.find((u) => !removedSet.has(u.id)) ?? null;
          setSelectedUserId(nextUser?.id ?? null);
          setMobileShowProfile(false);
        }
        setDeleteOpen(false);
        setDeleteTargets([]);
        setDeleteConfirm("");
        setDeleteWithData(false);
        onMudou();
      } else {
        // Mantém o modal aberto com o motivo exato para que o administrador possa agir ou corrigir
        const firstReason =
          summary.mensagensErro[0] ??
          summary.mensagensAviso[0] ??
          "Nenhuma conta pôde ser excluída.";
        setDeleteError(firstReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao processar a exclusão.";
      setDeleteError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const header = [
      "Nome",
      "Email",
      "Organizacao",
      "Plano",
      "Status",
      "Leads_Mes",
      "Sites_Mes",
      "Campanhas_Mes",
      "Custo_Hoje_USD",
      "Custo_Mes_USD",
      "WhatsApp_Conectados",
      "WhatsApp_Total",
      "Ultima_Atividade",
    ];
    const rows = filtered.map((user) => [
      user.full_name ?? "",
      user.email,
      user.org_nome ?? "",
      user.plano_nome || user.plan || "Sem plano",
      user.is_super_admin ? "Super admin" : user.acesso_liberado ? "Liberado" : "Pendente",
      user.operacao.consumo_mes.leads,
      user.operacao.consumo_mes.sites,
      user.operacao.consumo_mes.campanhas,
      user.operacao.custo_hoje_usd.toFixed(4),
      user.operacao.custo_mes_usd.toFixed(4),
      user.operacao.whatsapp.conectados,
      user.operacao.whatsapp.total,
      user.operacao.ultima_atividade?.em ?? "",
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `usuarios-flow-business-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const singleDeleteTarget = deleteTargets.length === 1 ? deleteTargets[0] : null;
  const singleDeleteCheck = singleDeleteTarget
    ? avaliarElegibilidadeExclusao(singleDeleteTarget, actorId)
    : null;

  return (
    <div className="space-y-5">
      {/* Cabeçalho com glow laranja discreto */}
      <div className="relative overflow-hidden rounded-2xl border border-[#20242E] bg-[#12141A] p-6 shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-96 rounded-full bg-[#F97316]/15 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316]">
              <Users className="h-6 w-6" />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F97316]">
                Operação da plataforma
              </p>
              <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                Todos os usuários
              </h1>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                Diretório de contas, planos, consumo real de APIs e conexões WhatsApp.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAnalytics((v) => !v)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors",
                showAnalytics
                  ? "border-[#F97316] bg-[#F97316]/15 text-white"
                  : "border-[#232732] bg-[#161820] text-slate-200 hover:border-[#F97316]/40 hover:text-white",
              )}
            >
              <BarChart3 className="h-4 w-4 text-[#F97316]" />
              {showAnalytics ? "Ocultar análise" : "Ver análise"}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#232732] bg-[#161820] px-3.5 text-xs font-semibold text-slate-200 transition-colors hover:border-[#F97316]/40 hover:text-white"
            >
              <Download className="h-4 w-4 text-slate-400" />
              Exportar
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-4 text-xs font-bold text-black shadow-lg shadow-[#F97316]/20 transition-colors hover:bg-[#FB923C]"
            >
              <Plus className="h-4 w-4" />
              Adicionar usuário
            </button>
          </div>
        </div>
      </div>

      {/* 4 Indicadores Superiores Compactos (1 linha) */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCompactCard
          icon={Users}
          label="Usuários cadastrados"
          value={String(usuarios.length)}
          detail={`${liberatedCount} liberados · ${usuarios.filter((u) => u.is_super_admin).length} admin(s)`}
          accent="orange"
        />
        <KpiCompactCard
          icon={Clock3}
          label="Contas pendentes"
          value={String(pendingCount)}
          detail={pendingCount > 0 ? "Aguardando liberação de acesso" : "Nenhuma conta pendente"}
          accent="amber"
        />
        <KpiCompactCard
          icon={CircleDollarSign}
          label="Custo de APIs no mês"
          value={usd(totalMonthCost)}
          detail={`${usd(totalTodayCost)} hoje`}
          accent="purple"
        />
        <KpiCompactCard
          icon={MessageCircle}
          label="Conexões WhatsApp ativas"
          value={`${connectedWa} / ${totalWa}`}
          detail={totalWa > 0 ? `${Math.round((connectedWa / totalWa) * 100)}% conectadas` : "Nenhuma instância"}
          accent="emerald"
        />
      </div>

      {/* Painel Expansível: Ver análise (recolhido por padrão) */}
      {showAnalytics && (
        <div className="grid gap-4 rounded-2xl border border-[#20242E] bg-[#12141A] p-5 lg:grid-cols-[1.5fr_1fr]">
          <div>
            <h2 className="text-sm font-bold text-white">Análise de consumo (últimos 14 dias)</h2>
            <p className="text-xs text-slate-400">
              Custo real atribuído por dia em todas as organizações.
            </p>
            <div className="mt-4">
              {resumo?.serie_14d?.some((item) => item.custo_usd > 0) ? (
                <ChartContainer
                  config={{ custo: { label: "Custo", color: "#F97316" } }}
                  className="h-52 w-full"
                >
                  <AreaChart data={resumo.serie_14d} margin={{ left: 4, right: 12 }}>
                    <defs>
                      <linearGradient id="admin-user-cost-orange" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F97316" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#F97316" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="#1E222A" />
                    <XAxis
                      dataKey="data"
                      tickFormatter={(value) => String(value).slice(5)}
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                    />
                    <YAxis
                      tickFormatter={(value) => `$${Number(value).toFixed(2)}`}
                      width={52}
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                    />
                    <ChartTooltip
                      content={<ChartTooltipContent formatter={(value) => usd(Number(value))} />}
                    />
                    <Area
                      type="monotone"
                      dataKey="custo_usd"
                      name="custo"
                      stroke="#F97316"
                      fill="url(#admin-user-cost-orange)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ChartContainer>
              ) : (
                <p className="flex h-52 items-center justify-center rounded-xl border border-[#1E222A] bg-[#0E1015] text-xs text-slate-400">
                  Sem custo de API registrado nos últimos 14 dias.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-4">
            <h3 className="text-sm font-bold text-white">Top consumidores do mês</h3>
            <p className="text-xs text-slate-400">Selecione uma conta para abrir a ficha.</p>
            <div className="mt-3 space-y-1.5">
              {topConsumers.map((u, idx) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setSelectedUserId(u.id);
                    setMobileShowProfile(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-[#232732] hover:bg-[#161820]"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F97316]/15 text-[11px] font-bold text-[#F97316]">
                    {idx + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-white">
                      {u.full_name || u.email}
                    </span>
                    <span className="block truncate text-[11px] text-slate-400">
                      {u.operacao.requisicoes_mes} requisições
                    </span>
                  </span>
                  <span className="text-xs font-bold text-white tabular-nums">
                    {usd(u.operacao.custo_mes_usd)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Duas Áreas: Diretório à esquerda + Ficha individual à direita */}
      <div className="grid items-start gap-5 lg:grid-cols-[400px_minmax(0,1fr)] xl:grid-cols-[430px_minmax(0,1fr)]">
        {/* ÁREA ESQUERDA: Diretório de usuários */}
        <section
          aria-label="Diretório de usuários"
          className={cn(
            "rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl overflow-hidden",
            mobileShowProfile && "hidden lg:block",
          )}
        >
          {/* Topo do Diretório: Busca, Filtros, Contagem e Lote */}
          <div className="space-y-3 border-b border-[#1E222A] p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">Diretório de usuários</h2>
                <p className="text-[11px] text-slate-400">
                  {filtered.length} de {usuarios.length} contas
                </p>
              </div>
              {batchSelectedUsers.length > 0 && (
                <button
                  type="button"
                  onClick={openBatchDelete}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir ({batchSelectedUsers.length})
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Buscar por nome, e-mail ou organização..."
                className="h-9 w-full rounded-lg border border-[#232732] bg-[#0B0C0E] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={planFilter}
                onChange={(e) => {
                  setPlanFilter(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filtrar por plano"
                className="h-8 rounded-lg border border-[#232732] bg-[#0E1015] px-2.5 text-[11px] text-slate-200 focus:border-[#F97316] focus:outline-none"
              >
                <option value="todos">Todos os planos</option>
                {planOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setCurrentPage(1);
                }}
                aria-label="Filtrar por status"
                className="h-8 rounded-lg border border-[#232732] bg-[#0E1015] px-2.5 text-[11px] text-slate-200 focus:border-[#F97316] focus:outline-none"
              >
                <option value="todos">Todos os status</option>
                <option value="liberados">Liberados</option>
                <option value="pendentes">Pendentes</option>
                <option value="com_custo">Com custo no mês</option>
              </select>
            </div>

            {selectableInPage.length > 0 && (
              <label className="flex items-center gap-2 pt-1 text-[11px] text-slate-400 cursor-pointer">
                <Checkbox
                  checked={allPageSelected}
                  onCheckedChange={(c) => toggleAllPage(c === true)}
                  aria-label="Selecionar contas elegíveis desta página"
                />
                <span>Selecionar elegíveis desta página ({selectableInPage.length})</span>
              </label>
            )}
          </div>

          {/* Lista compacta */}
          <div className="divide-y divide-[#1E222A] max-h-[660px] overflow-y-auto">
            {paginatedUsers.map((user) => {
              const isSelected = selectedUser?.id === user.id;
              const eligibility = avaliarElegibilidadeExclusao(user, actorId);
              const initial = (user.full_name || user.email).slice(0, 1).toUpperCase();
              const planName = user.plano_nome || user.plan || "Sem plano";

              return (
                <div
                  key={user.id}
                  className={cn(
                    "flex items-start gap-2.5 px-3.5 py-3 transition-colors",
                    isSelected
                      ? "border-l-2 border-[#F97316] bg-[#F97316]/10"
                      : "hover:bg-[#161820]/80",
                  )}
                >
                  <div className="pt-1">
                    <Checkbox
                      disabled={!eligibility.elegivel}
                      checked={batchSelected.has(user.id)}
                      onCheckedChange={(c) => toggleBatch(user.id, c === true)}
                      aria-label={`Selecionar ${user.email} para lote`}
                      title={eligibility.motivoBloqueio ?? "Selecionar para exclusão em lote"}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserId(user.id);
                      setMobileShowProfile(true);
                    }}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left focus:outline-none"
                  >
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                        isSelected
                          ? "bg-[#F97316] text-black"
                          : "border border-[#232732] bg-[#161820] text-slate-200",
                      )}
                    >
                      {initial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-white">
                          {user.full_name || user.email.split("@")[0]}
                        </p>
                        <StatusPill user={user} />
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">{user.email}</p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                        <span className="truncate">{user.org_nome || "Sem organização"}</span>
                        <span className="shrink-0 rounded bg-[#161820] px-1.5 py-0.5 text-slate-300">
                          {planName}
                        </span>
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}

            {!paginatedUsers.length && (
              <p className="px-4 py-12 text-center text-xs text-slate-400">
                Nenhum usuário encontrado com esses filtros.
              </p>
            )}
          </div>

          {/* Paginação */}
          <div className="flex items-center justify-between border-t border-[#1E222A] bg-[#0E1015] px-4 py-3 text-[11px] text-slate-400">
            <span>
              Página {page} de {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 items-center gap-1 rounded border border-[#232732] bg-[#161820] px-2 text-slate-200 hover:border-[#F97316]/40 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-7 items-center gap-1 rounded border border-[#232732] bg-[#161820] px-2 text-slate-200 hover:border-[#F97316]/40 disabled:opacity-40"
              >
                Próxima
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* ÁREA DIREITA: Ficha individual do usuário */}
        <section
          aria-label="Ficha do usuário"
          className={cn(
            "space-y-4",
            !mobileShowProfile && "hidden lg:block",
          )}
        >
          {!selectedUser ? (
            <div className="rounded-2xl border border-dashed border-[#262B36] bg-[#12141A] p-12 text-center">
              <UserRound className="mx-auto h-8 w-8 text-slate-500" />
              <p className="mt-3 text-sm font-semibold text-white">Selecione um usuário</p>
              <p className="mt-1 text-xs text-slate-400">
                Escolha uma conta no diretório à esquerda para visualizar a ficha completa.
              </p>
            </div>
          ) : (
            <>
              {/* Botão Voltar no Mobile */}
              <button
                type="button"
                onClick={() => setMobileShowProfile(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232732] bg-[#12141A] px-3 py-1.5 text-xs font-medium text-slate-200 lg:hidden"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar ao diretório
              </button>

              {/* Card Cabeçalho + Ações da Ficha */}
              <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
                <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-base font-bold text-[#F97316]">
                      {(selectedUser.full_name || selectedUser.email).slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-lg font-bold text-white">
                          {selectedUser.full_name || selectedUser.email.split("@")[0]}
                        </h2>
                        <StatusPill user={selectedUser} />
                      </div>
                      <p className="truncate text-xs text-slate-300">{selectedUser.email}</p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {selectedUser.org_nome || "Sem organização"} · cadastrado em{" "}
                        {formatDate(selectedUser.created_at)}
                      </p>
                    </div>
                  </div>

                  {/* Ações permitidas */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!selectedUser.is_super_admin && (
                      <button
                        type="button"
                        onClick={() => openEditPlan(selectedUser)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs font-medium text-slate-200 hover:border-[#F97316]/40 hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5 text-[#F97316]" />
                        Editar plano e cotas
                      </button>
                    )}

                    {!selectedUser.is_super_admin &&
                      (selectedUser.acesso_liberado ? (
                        <button
                          type="button"
                          disabled={rowBusy === selectedUser.id}
                          onClick={() => changeAccess(selectedUser, false)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          {rowBusy === selectedUser.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5" />
                          )}
                          Bloquear conta
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={rowBusy === selectedUser.id}
                          onClick={() => {
                            setAccessUser(selectedUser);
                            setAccessPlanId(
                              selectedUser.plano_id ?? activePlans[0]?.id ?? "",
                            );
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#F97316] px-3 text-xs font-bold text-black hover:bg-[#FB923C] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Liberar conta
                        </button>
                      ))}

                    <button
                      type="button"
                      disabled={!selectedEligibility?.elegivel || rowBusy === selectedUser.id}
                      onClick={() => openSingleDelete(selectedUser)}
                      aria-label={`Excluir conta de ${selectedUser.email}`}
                      title={
                        selectedEligibility?.motivoBloqueio ?? "Excluir conta de usuário"
                      }
                      className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
                        selectedEligibility?.elegivel
                          ? "border-red-500/40 bg-red-500/15 text-red-300 hover:bg-red-500/25"
                          : "cursor-not-allowed border-[#232732] bg-[#161820] text-slate-500 opacity-70",
                      )}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir conta
                    </button>
                  </div>
                </div>

                {selectedEligibility && !selectedEligibility.elegivel && (
                  <p className="mt-3 flex items-center gap-2 rounded-xl border border-[#232732] bg-[#0E1015] px-3.5 py-2 text-[11px] text-slate-300">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#F97316]" />
                    <span>
                      <strong>Proteção ativa:</strong> {selectedEligibility.motivoBloqueio}
                    </span>
                  </p>
                )}
              </div>

              {/* Bloco 1: Identificação + Bloco 2: Plano e assinatura */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                    <UserRound className="h-4 w-4 text-[#F97316]" />
                    Identificação
                  </h3>
                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Nome</dt>
                      <dd className="font-medium text-white text-right truncate">
                        {selectedUser.full_name || "Não informado"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">E-mail</dt>
                      <dd className="font-medium text-white text-right truncate">
                        {selectedUser.email}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Organização</dt>
                      <dd className="font-medium text-white text-right truncate">
                        {selectedUser.org_nome || "Sem organização"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Perfil de acesso</dt>
                      <dd className="font-medium text-white">
                        {selectedUser.is_super_admin ? "Super Admin" : "Usuário"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Data de cadastro</dt>
                      <dd className="font-medium text-white">
                        {formatDate(selectedUser.created_at)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-400">Status da conta</dt>
                      <dd>
                        <StatusPill user={selectedUser} />
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                    <SlidersHorizontal className="h-4 w-4 text-[#F97316]" />
                    Plano e assinatura
                  </h3>
                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Plano atual</dt>
                      <dd className="font-semibold text-white">
                        {selectedUser.plano_nome || selectedUser.plan || "Sem plano"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Situação</dt>
                      <dd className="font-medium text-white capitalize">
                        {selectedUser.plan_status || (selectedUser.acesso_liberado ? "Ativo" : "Pendente")}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Franquia leads / sites</dt>
                      <dd className="font-medium text-white">
                        {compact(selectedUser.leads_override ?? selectedPlan?.limite_leads)} leads ·{" "}
                        {compact(selectedUser.sites_override ?? selectedPlan?.limite_sites)} sites
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[#1E222A] pb-1.5">
                      <dt className="text-slate-400">Campanhas / WhatsApp</dt>
                      <dd className="font-medium text-white">
                        {compact(selectedPlan?.limite_campanhas)} camp. ·{" "}
                        {compact(selectedPlan?.limite_whatsapp)} chips
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-400">Fim do trial / vencimento</dt>
                      <dd className="font-medium text-white">
                        {selectedUser.trial_ends_at
                          ? formatDate(selectedUser.trial_ends_at)
                          : "Não informado"}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {/* Bloco 3: Consumo */}
              <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                    <CircleDollarSign className="h-4 w-4 text-[#F97316]" />
                    Consumo e limites mensais
                  </h3>
                  {selectedUser.sites_bonus > 0 && (
                    <span className="rounded-full border border-[#F97316]/40 bg-[#F97316]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#F97316]">
                      +{selectedUser.sites_bonus} créditos bônus de site
                    </span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
                    <p className="text-[11px] text-slate-400">Custo do dia</p>
                    <p className="mt-1 text-base font-bold text-white tabular-nums">
                      {usd(selectedUser.operacao.custo_hoje_usd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
                    <p className="text-[11px] text-slate-400">Custo do mês</p>
                    <p className="mt-1 text-base font-bold text-white tabular-nums">
                      {usd(selectedUser.operacao.custo_mes_usd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
                    <p className="text-[11px] text-slate-400">Requisições API</p>
                    <p className="mt-1 text-base font-bold text-white tabular-nums">
                      {selectedUser.operacao.requisicoes_mes.toLocaleString("pt-BR")}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
                    <p className="text-[11px] text-slate-400">Sites / Campanhas</p>
                    <p className="mt-1 text-base font-bold text-white tabular-nums">
                      {selectedUser.operacao.consumo_mes.sites} /{" "}
                      {selectedUser.operacao.consumo_mes.campanhas}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex justify-between text-xs text-slate-300">
                    <span>Leads utilizados no mês</span>
                    <span className="font-semibold tabular-nums">
                      {compact(selectedUser.operacao.consumo_mes.leads)} /{" "}
                      {compact(selectedUser.leads_override ?? selectedPlan?.limite_leads)}
                    </span>
                  </div>
                  <Progress
                    value={usagePercent(
                      selectedUser.operacao.consumo_mes.leads,
                      selectedUser.leads_override ?? selectedPlan?.limite_leads,
                    )}
                    className="h-2"
                  />
                </div>
              </div>

              {/* Bloco 4: WhatsApp + Bloco 5: Atividade e Credenciais */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <MessageCircle className="h-4 w-4 text-emerald-400" />
                      WhatsApp
                    </h3>
                    <span className="text-xs font-semibold text-slate-300">
                      {selectedUser.operacao.whatsapp.conectados}/
                      {selectedUser.operacao.whatsapp.total} conectados
                    </span>
                  </div>
                  <div className="mt-3 space-y-2">
                    {selectedUser.operacao.whatsapp.numeros.length ? (
                      selectedUser.operacao.whatsapp.numeros.map((num) => (
                        <div
                          key={num.id}
                          className="flex items-center justify-between rounded-xl border border-[#1E222A] bg-[#0E1015] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">{num.nome}</p>
                            <p className="text-[11px] text-slate-400">
                              {num.numero || "Número ainda não pareado"}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                              num.status === "conectado"
                                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                                : "border-slate-600/40 bg-slate-800/60 text-slate-300",
                            )}
                          >
                            {num.status}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3 text-xs text-slate-400">
                        Nenhuma instância WhatsApp configurada.
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 space-y-3">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                    <Activity className="h-4 w-4 text-[#F97316]" />
                    Atividade e consumo
                  </h3>
                  <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3 text-xs">
                    <p className="text-slate-400">Última atividade rastreada</p>
                    <p className="mt-1 font-semibold text-white">
                      {formatDate(selectedUser.operacao.ultima_atividade?.em)}
                    </p>
                    {selectedUser.operacao.ultima_atividade && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {serviceLabel(selectedUser.operacao.ultima_atividade.servico)} ·{" "}
                        {selectedUser.operacao.ultima_atividade.acao}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {selectedUser.operacao.servicos.length ? (
                      selectedUser.operacao.servicos.map((svc) => (
                        <div
                          key={svc.service}
                          className="flex items-center justify-between rounded-lg border border-[#1E222A] bg-[#0E1015] px-3 py-2 text-xs"
                        >
                          <span className="text-slate-300">{serviceLabel(svc.service)}</span>
                          <span className="font-semibold text-white tabular-nums">
                            {usd(svc.cost_usd)} · {svc.requests_count} req.
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-400">
                        Nenhum consumo de API registrado neste mês.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Gráfico de 14 dias da conta + Credenciais administrativas */}
              <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 space-y-4">
                <h3 className="text-sm font-bold text-white">Histórico de custo (14 dias)</h3>
                {selectedUser.operacao.serie_14d.some((item) => item.custo_usd > 0) ? (
                  <ChartContainer
                    config={{ custo: { label: "Custo", color: "#F97316" } }}
                    className="h-44 w-full"
                  >
                    <LineChart data={selectedUser.operacao.serie_14d} margin={{ left: 4, right: 12 }}>
                      <CartesianGrid vertical={false} stroke="#1E222A" />
                      <XAxis
                        dataKey="data"
                        tickFormatter={(value) => String(value).slice(5)}
                        tickLine={false}
                        axisLine={false}
                        stroke="#64748B"
                      />
                      <YAxis
                        tickFormatter={(value) => `$${Number(value).toFixed(2)}`}
                        width={48}
                        tickLine={false}
                        axisLine={false}
                        stroke="#64748B"
                      />
                      <ChartTooltip
                        content={<ChartTooltipContent formatter={(value) => usd(Number(value))} />}
                      />
                      <Line
                        type="monotone"
                        dataKey="custo_usd"
                        name="custo"
                        stroke="#F97316"
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ChartContainer>
                ) : (
                  <p className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-4 text-center text-xs text-slate-400">
                    Sem custo registrado nos últimos 14 dias para esta conta.
                  </p>
                )}

                <div className="border-t border-[#1E222A] pt-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-300">
                    <KeyRound className="h-3.5 w-3.5 text-[#F97316]" />
                    Credenciais de acesso
                  </div>
                  <AdminUserCredentials
                    key={selectedUser.id}
                    userId={selectedUser.id}
                    email={selectedUser.email}
                    protegida={selectedUser.is_super_admin}
                  />
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal: Adicionar usuário */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle>Adicionar usuário</DialogTitle>
            <DialogDescription className="text-slate-400">
              A conta criada pelo administrador nasce com acesso liberado e organização própria.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-user-email">E-mail profissional</Label>
            <Input
              id="new-user-email"
              type="email"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              placeholder="nome@empresa.com"
              className="border-[#232732] bg-[#0B0C0E] text-white"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={busy}
              onClick={addUser}
              className="bg-[#F97316] text-black hover:bg-[#FB923C]"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Criar conta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Liberar acesso */}
      <Dialog open={Boolean(accessUser)} onOpenChange={(open) => !open && setAccessUser(null)}>
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle>Liberar acesso</DialogTitle>
            <DialogDescription className="text-slate-400">
              Escolha o plano de {accessUser?.email}. O acesso e o vínculo do plano são aplicados
              juntos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="access-plan">Plano</Label>
            <select
              id="access-plan"
              value={accessPlanId}
              onChange={(event) => setAccessPlanId(event.target.value)}
              className="h-10 w-full rounded-md border border-[#232732] bg-[#0B0C0E] px-3 text-sm text-white"
            >
              {activePlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.nome} · R$ {plan.preco.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccessUser(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!accessUser || !accessPlanId || rowBusy === accessUser?.id}
              onClick={() => accessUser && changeAccess(accessUser, true, accessPlanId)}
              className="bg-[#F97316] text-black hover:bg-[#FB923C]"
            >
              Liberar acesso
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Editar plano e cotas */}
      <Dialog open={Boolean(editPlanUser)} onOpenChange={(open) => !open && setEditPlanUser(null)}>
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle>Editar plano e cotas</DialogTitle>
            <DialogDescription className="text-slate-400">
              Ajuste o plano contratado ou defina limites individuais para {editPlanUser?.email}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="edit-plan-select">Plano da organização</Label>
              <select
                id="edit-plan-select"
                value={editPlanId}
                onChange={(e) => setEditPlanId(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-[#232732] bg-[#0B0C0E] px-3 text-sm text-white"
              >
                {activePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label htmlFor="edit-leads-override">Leads (override)</Label>
                <Input
                  id="edit-leads-override"
                  type="number"
                  value={editLeadsOverride}
                  onChange={(e) => setEditLeadsOverride(e.target.value)}
                  placeholder="Padrão"
                  className="mt-1 border-[#232732] bg-[#0B0C0E] text-white"
                />
              </div>
              <div>
                <Label htmlFor="edit-sites-override">Sites (override)</Label>
                <Input
                  id="edit-sites-override"
                  type="number"
                  value={editSitesOverride}
                  onChange={(e) => setEditSitesOverride(e.target.value)}
                  placeholder="Padrão"
                  className="mt-1 border-[#232732] bg-[#0B0C0E] text-white"
                />
              </div>
              <div>
                <Label htmlFor="edit-sites-bonus">Bônus sites</Label>
                <Input
                  id="edit-sites-bonus"
                  type="number"
                  value={editSitesBonus}
                  onChange={(e) => setEditSitesBonus(e.target.value)}
                  className="mt-1 border-[#232732] bg-[#0B0C0E] text-white"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditPlanUser(null)}>
              Cancelar
            </Button>
            <Button
              disabled={busy}
              onClick={saveEditPlan}
              className="bg-[#F97316] text-black hover:bg-[#FB923C]"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar alterações
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Exclusão segura de conta(s) */}
      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) {
            setDeleteTargets([]);
            setDeleteConfirm("");
            setDeleteWithData(false);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-400">
              <AlertTriangle className="h-5 w-5" />
              {singleDeleteTarget ? "Excluir conta de usuário?" : "Excluir contas selecionadas?"}
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Esta ação revoga o acesso no Supabase Auth. Dados compartilhados de outras
              organizações e contas protegidas são preservados.
            </DialogDescription>
          </DialogHeader>

          {singleDeleteTarget ? (
            <div className="space-y-3 rounded-xl border border-[#232732] bg-[#0E1015] p-3.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Nome:</span>
                <span className="font-semibold text-white">
                  {singleDeleteTarget.full_name || "Não informado"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">E-mail:</span>
                <span className="font-mono text-white">{singleDeleteTarget.email}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Organização:</span>
                <span className="text-white">
                  {singleDeleteTarget.org_nome || "Sem organização"}
                </span>
              </div>
              {singleDeleteCheck?.temDadosHistoricos && (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                  Esta conta possui histórico operacional (leads, campanhas, buscas ou consumo).
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-[#232732] bg-[#0E1015] p-3.5 text-xs">
              <p className="font-semibold text-white">
                Selecionadas: {batchSummary.total} · Elegíveis: {batchSummary.elegiveis.length} ·
                Protegidas: {batchSummary.protegidas.length}
              </p>
              {batchSummary.protegidas.length > 0 && (
                <div className="max-h-24 space-y-1 overflow-y-auto border-t border-[#1E222A] pt-2 text-[11px] text-amber-300">
                  {batchSummary.protegidas.map((p) => (
                    <p key={p.user.id} className="truncate">
                      • {p.user.email}: {p.motivo}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {singleDeleteTarget && singleDeleteCheck?.temDadosHistoricos && (
            <label className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs cursor-pointer">
              <Checkbox
                checked={deleteWithData}
                onCheckedChange={(value) => setDeleteWithData(value === true)}
              />
              <span className="text-slate-200">
                <strong className="text-red-300">Remover também histórico operacional</strong>{" "}
                (leads, campanhas, buscas e instâncias desta conta). Ação irreversível.
              </span>
            </label>
          )}

          {deleteError && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/15 p-3 text-xs text-red-200">
              <p className="font-semibold">Não foi possível concluir a exclusão:</p>
              <p className="mt-1">{deleteError}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="delete-confirm">Digite EXCLUIR para confirmar</Label>
            <Input
              id="delete-confirm"
              value={deleteConfirm}
              onChange={(event) => setDeleteConfirm(event.target.value)}
              placeholder="EXCLUIR"
              className="border-[#232732] bg-[#0B0C0E] font-mono text-white"
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={
                busy ||
                batchSummary.elegiveis.length === 0 ||
                deleteConfirm.trim() !== "EXCLUIR"
              }
              onClick={executeDelete}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
