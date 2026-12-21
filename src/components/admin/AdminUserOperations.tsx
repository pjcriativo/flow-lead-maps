import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coins,
  Database,
  Download,
  Filter,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Unlock,
  UserRound,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

type StatusFilter = "todos" | "liberados" | "pendentes" | "com_custo";
const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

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
  if (Number.isNaN(d.getTime())) return "Sem atividade rastreada";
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

function StatusBadge({ user }: { user: UsuarioPlataforma }) {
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

function PlanDetails({ user, plan }: { user: UsuarioPlataforma; plan?: Plano }) {
  const limits = [
    ["Leads", user.leads_override ?? plan?.limite_leads],
    ["Sites IA", user.sites_override ?? plan?.limite_sites],
    ["Campanhas", plan?.limite_campanhas],
    ["Mensagens", plan?.limite_mensagens],
    ["WhatsApp", plan?.limite_whatsapp],
    ["Templates", plan?.limite_templates],
  ] as const;
  const features = [
    ["Instagram", plan?.has_instagram_search],
    ["LinkedIn", plan?.has_linkedin_search],
    ["WhatsApp", plan?.has_whatsapp],
    ["Propostas", plan?.has_propostas],
    ["Contratos", plan?.has_contratos],
    ["Financeiro", plan?.has_financeiro],
    ["Redesign", plan?.has_redesign],
    ["Publicação", plan?.has_publicar],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {limits.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-[#232732] bg-[#0E1015] p-3">
            <p className="text-[11px] text-slate-400">{label}</p>
            <p className="mt-1 text-sm font-semibold text-white">{compact(value)}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {features.map(([label, enabled]) => (
          <span
            key={label}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
              enabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-[#232732] bg-[#161820] text-slate-400",
            )}
          >
            {label}: {enabled ? "incluído" : "não incluído"}
          </span>
        ))}
      </div>
    </div>
  );
}

function UserDetailsDialog({
  user,
  plan,
  open,
  onOpenChange,
}: {
  user: UsuarioPlataforma | null;
  plan?: Plano;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!user) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto border-[#232732] bg-[#12141A] text-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-white">
            <UserRound className="h-5 w-5 text-[#F97316]" />
            {user.full_name || user.email}
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            {user.email} · {user.org_nome || "Sem organização"} · cadastrado em{" "}
            {formatDate(user.created_at)}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
            <p className="text-xs text-slate-400">Custo hoje</p>
            <p className="mt-1 font-semibold text-white">{usd(user.operacao.custo_hoje_usd)}</p>
          </div>
          <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
            <p className="text-xs text-slate-400">Custo no mês</p>
            <p className="mt-1 font-semibold text-white">{usd(user.operacao.custo_mes_usd)}</p>
          </div>
          <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
            <p className="text-xs text-slate-400">Requisições</p>
            <p className="mt-1 font-semibold text-white">
              {user.operacao.requisicoes_mes.toLocaleString("pt-BR")}
            </p>
          </div>
          <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
            <p className="text-xs text-slate-400">WhatsApp</p>
            <p className="mt-1 font-semibold text-white">
              {user.operacao.whatsapp.conectados}/{user.operacao.whatsapp.total} conectados
            </p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-4">
            <h4 className="mb-3 text-sm font-semibold text-white">Custo de API · últimos 14 dias</h4>
            {user.operacao.serie_14d.some((item) => item.custo_usd > 0) ? (
              <ChartContainer
                config={{ custo: { label: "Custo", color: "#F97316" } }}
                className="h-48 w-full"
              >
                <LineChart data={user.operacao.serie_14d} margin={{ left: 4, right: 12 }}>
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
              <p className="flex h-48 items-center justify-center text-xs text-slate-400">
                Sem custo registrado no período.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-4 space-y-2.5">
            <h4 className="text-sm font-semibold text-white">Serviços consumidos</h4>
            {user.operacao.servicos.length ? (
              user.operacao.servicos.map((service) => (
                <div
                  key={service.service}
                  className="flex items-center justify-between gap-3 border-b border-[#1E222A] pb-2 last:border-0"
                >
                  <div>
                    <p className="text-xs font-medium text-white">
                      {serviceLabel(service.service)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {service.requests_count} requisições · {service.quantity} itens
                    </p>
                  </div>
                  <p className="text-xs font-semibold text-white">{usd(service.cost_usd)}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400">
                Nenhum consumo de API atribuído neste mês.
              </p>
            )}
          </div>
        </div>

        <AdminUserCredentials
          key={user.id}
          userId={user.id}
          email={user.email}
          protegida={user.is_super_admin}
        />

        <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-4 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-white">
              Plano {user.plano_nome || user.plan || "não definido"}
            </h4>
            <p className="text-xs text-slate-400">
              {plan
                ? `${plan.periodo} · R$ ${plan.preco.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                : "Catálogo não vinculado à organização"}
            </p>
          </div>
          <PlanDetails user={user} plan={plan} />
        </div>

        <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-4 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-white">Números WhatsApp</h4>
            <p className="text-xs text-slate-400">Instâncias vinculadas diretamente a esta conta.</p>
          </div>
          <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
            {user.operacao.whatsapp.numeros.length ? (
              user.operacao.whatsapp.numeros.map((number) => (
                <div
                  key={number.id}
                  className="flex items-center justify-between rounded-lg border border-[#232732] bg-[#12141A] p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">{number.nome}</p>
                    <p className="text-[11px] text-slate-400">
                      {number.numero || "Número ainda não pareado"}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      number.status === "conectado"
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                        : "border-[#232732] bg-[#161820] text-slate-300",
                    )}
                  >
                    {number.status}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400">Nenhuma instância vinculada.</p>
            )}
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          Última atividade rastreada: {formatDate(user.operacao.ultima_atividade?.em)}
          {user.operacao.ultima_atividade
            ? ` · ${serviceLabel(user.operacao.ultima_atividade.servico)} · ${user.operacao.ultima_atividade.acao}`
            : ""}
          .
        </p>
      </DialogContent>
    </Dialog>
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
  const [showFiltersBar, setShowFiltersBar] = useState(false);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [detailUser, setDetailUser] = useState<UsuarioPlataforma | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<UsuarioPlataforma[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<{
    tipo: "sucesso" | "aviso" | "erro";
    titulo: string;
    mensagens: string[];
  } | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [accessUser, setAccessUser] = useState<UsuarioPlataforma | null>(null);
  const [accessPlanId, setAccessPlanId] = useState("");
  const [editPlanUser, setEditPlanUser] = useState<UsuarioPlataforma | null>(null);
  const [editPlanId, setEditPlanId] = useState("");
  const [editLeadsOverride, setEditLeadsOverride] = useState("");
  const [editSitesOverride, setEditSitesOverride] = useState("");
  const [editSitesBonus, setEditSitesBonus] = useState("");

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

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(currentPage, totalPages);
  const pageStart = (page - 1) * pageSize;
  const paginatedUsers = filtered.slice(pageStart, pageStart + pageSize);
  const visibleStart = filtered.length ? pageStart + 1 : 0;
  const visibleEnd = Math.min(pageStart + paginatedUsers.length, filtered.length);

  const selectable = paginatedUsers.filter(
    (user) => avaliarElegibilidadeExclusao(user, actorId).elegivel,
  );
  const selectedUsers = usuarios.filter((user) => selected.has(user.id));
  const allSelected = selectable.length > 0 && selectable.every((user) => selected.has(user.id));

  const batchSummary = useMemo(
    () => particionarLoteExclusao(deleteTargets, actorId),
    [actorId, deleteTargets],
  );

  // Indicadores reais
  const totalTodayCost =
    resumo?.custo_hoje_usd ??
    usuarios.reduce((total, user) => total + user.operacao.custo_hoje_usd, 0);
  const totalMonthCost =
    resumo?.custo_mes_usd ??
    usuarios.reduce((total, user) => total + user.operacao.custo_mes_usd, 0);
  const connectedWa =
    resumo?.whatsapp_conectados ??
    usuarios.reduce((total, user) => total + user.operacao.whatsapp.conectados, 0);
  const totalWa =
    resumo?.whatsapp_total ??
    usuarios.reduce((total, user) => total + user.operacao.whatsapp.total, 0);
  const waPercent = totalWa > 0 ? ((connectedWa / totalWa) * 100).toFixed(1) : "0,0";

  const liberatedCount = usuarios.filter((u) => u.acesso_liberado && !u.is_super_admin).length;
  const pendingCount = usuarios.filter((u) => !u.acesso_liberado && !u.is_super_admin).length;
  const adminCount = usuarios.filter((u) => u.is_super_admin).length;

  const topConsumers = useMemo(
    () =>
      [...usuarios]
        .sort((a, b) => b.operacao.custo_mes_usd - a.operacao.custo_mes_usd)
        .slice(0, 3),
    [usuarios],
  );

  const donutData = useMemo(() => {
    const total = usuarios.length || 1;
    return [
      {
        name: "Liberados",
        value: liberatedCount,
        pct: ((liberatedCount / total) * 100).toFixed(1),
        color: "#22C55E",
      },
      {
        name: "Pendentes",
        value: pendingCount,
        pct: ((pendingCount / total) * 100).toFixed(1),
        color: "#F97316",
      },
      {
        name: "Super Admin",
        value: adminCount,
        pct: ((adminCount / total) * 100).toFixed(1),
        color: "#3B82F6",
      },
    ];
  }, [adminCount, liberatedCount, pendingCount, usuarios.length]);

  const toggle = (id: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggleAll = (checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const user of selectable) {
        if (checked) next.add(user.id);
        else next.delete(user.id);
      }
      return next;
    });

  const notificarCentro = (
    tipo: "sucesso" | "aviso" | "erro",
    titulo: string,
    mensagens: string | string[],
  ) => {
    setFeedbackModal({
      tipo,
      titulo,
      mensagens: Array.isArray(mensagens) ? mensagens : [mensagens],
    });
  };

  const addUser = async () => {
    const validation = validarEmailAutentico(newEmail);
    if (!validation.valido) {
      notificarCentro("erro", "E-mail inválido", validation.motivo ?? "Informe um e-mail válido.");
      return;
    }
    setBusy(true);
    try {
      const result = await adminAcao("user_add", { email: newEmail.trim() });
      if (!result.ok) {
        notificarCentro(
          "erro",
          "Não foi possível criar a conta",
          result.detalhe ?? result.reason ?? "Falha ao criar conta.",
        );
        return;
      }
      setAddOpen(false);
      setNewEmail("");
      onMudou();
      notificarCentro("sucesso", "Conta criada", "A conta foi criada e liberada com sucesso.");
    } catch (error) {
      notificarCentro(
        "erro",
        "Erro ao criar conta",
        error instanceof Error ? error.message : "Erro ao criar conta.",
      );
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
        notificarCentro(
          "erro",
          "Não foi possível alterar o acesso",
          result.detalhe ?? result.reason ?? "Falha ao alterar o acesso.",
        );
        return;
      }
      setAccessUser(null);
      onMudou();
      notificarCentro(
        "sucesso",
        enabled ? "Acesso liberado" : "Acesso bloqueado",
        enabled
          ? `O acesso de ${user.email} foi liberado.`
          : `O acesso de ${user.email} foi bloqueado.`,
      );
    } catch (error) {
      notificarCentro(
        "erro",
        "Erro ao alterar acesso",
        error instanceof Error ? error.message : "Erro ao alterar acesso.",
      );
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
          notificarCentro(
            "erro",
            "Falha ao atualizar plano",
            r.detalhe ?? r.reason ?? "Falha ao atualizar o plano.",
          );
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
          notificarCentro(
            "erro",
            "Falha ao atualizar limite",
            r.detalhe ?? r.reason ?? "Falha ao atualizar limite de leads.",
          );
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
          notificarCentro(
            "erro",
            "Falha ao atualizar limite",
            r.detalhe ?? r.reason ?? "Falha ao atualizar limite de sites.",
          );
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
          notificarCentro(
            "erro",
            "Falha ao atualizar bônus",
            r.detalhe ?? r.reason ?? "Falha ao atualizar bônus de sites.",
          );
          return;
        }
      }
      setEditPlanUser(null);
      onMudou();
      notificarCentro("sucesso", "Plano atualizado", "Plano e cotas atualizados com sucesso.");
    } catch (error) {
      notificarCentro(
        "erro",
        "Erro ao salvar alterações",
        error instanceof Error ? error.message : "Erro ao salvar alterações.",
      );
    } finally {
      setBusy(false);
    }
  };

  const openBulkDelete = () => {
    setDeleteTargets(selectedUsers);
    setDeleteConfirm("");
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const deleteSingleUser = (user: UsuarioPlataforma) => {
    setDeleteTargets([user]);
    setDeleteConfirm("");
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const deleteUsers = async () => {
    const elegiveis = batchSummary.elegiveis;
    if (!elegiveis.length) {
      setDeleteError("Nenhuma conta selecionada está elegível para exclusão.");
      return;
    }

    setBusy(true);
    setDeleteError(null);
    try {
      const rawResult: RespostaExclusaoApi =
        elegiveis.length === 1
          ? await adminAcao("user_delete", {
              user_id: elegiveis[0].id,
              allow_with_data: true,
            })
          : await adminAcao("users_delete_bulk", {
              user_ids: elegiveis.map((u) => u.id),
              allow_with_data: true,
            });

      const summary = resumirRespostaExclusao(rawResult);

      if (summary.deleted > 0) {
        const removedSet = new Set(
          summary.deletedIds.length ? summary.deletedIds : elegiveis.map((u) => u.id),
        );
        setSelected((current) => new Set([...current].filter((id) => !removedSet.has(id))));
        setDeleteOpen(false);
        setDeleteTargets([]);
        setDeleteConfirm("");
        onMudou();

        const msgs = [
          ...summary.mensagensSucesso,
          ...summary.mensagensAviso,
          ...summary.mensagensErro,
        ];
        notificarCentro(
          summary.mensagensErro.length > 0 || summary.mensagensAviso.length > 0 ? "aviso" : "sucesso",
          "Resultado da exclusão",
          msgs,
        );
      } else {
        setDeleteError(
          summary.mensagensErro[0] ??
            summary.mensagensAviso[0] ??
            "Nenhuma conta pôde ser excluída.",
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao processar exclusão.";
      setDeleteError(msg);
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

  return (
    <div className="space-y-5">
      {/* LINHA 01 — Cabeçalho com glow laranja moderado */}
      <div className="relative overflow-hidden rounded-2xl border border-[#20242E] bg-[#12141A] p-5 sm:p-6 shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-96 rounded-full bg-[#F97316]/15 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-[#F97316]">
              <Activity className="h-3.5 w-3.5" />
              Operação da plataforma
            </p>
            <div className="flex items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316]">
                <Users className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  Todos os usuários
                </h1>
                <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">
                  Acompanhe planos, consumo real de APIs, cotas mensais e conexões WhatsApp por
                  conta.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#232732] bg-[#161820] px-4 text-xs font-semibold text-slate-200 transition-colors hover:border-[#F97316]/40 hover:text-white"
            >
              <Download className="h-4 w-4 text-slate-400" />
              Exportar
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-4 text-xs font-bold text-black shadow-lg shadow-[#F97316]/25 transition-colors hover:bg-[#FB923C]"
            >
              <Plus className="h-4 w-4" />
              Adicionar usuário
            </button>
          </div>
        </div>
      </div>

      {/* LINHA 02 — Quatro Indicadores Superiores */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 01 - CUSTO HOJE */}
        <div className="flex items-center justify-between rounded-2xl border border-[#F97316]/30 bg-gradient-to-br from-[#F97316]/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              CUSTO HOJE
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {usd(totalTodayCost)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {resumo?.usuarios_com_custo_hoje
                ? `${resumo.usuarios_com_custo_hoje} conta(s) com consumo hoje`
                : "Sem variação anterior disponível"}
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316]">
            <Coins className="h-5 w-5" />
          </span>
        </div>

        {/* Card 02 - CUSTO NO MÊS */}
        <div className="flex items-center justify-between rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              CUSTO NO MÊS
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {usd(totalMonthCost)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Ciclo mensal atual</p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-purple-500/35 bg-purple-500/15 text-purple-300">
            <Calendar className="h-5 w-5" />
          </span>
        </div>

        {/* Card 03 - WHATSAPP CONECTADO */}
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              WHATSAPP CONECTADO
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {connectedWa} / {totalWa}
            </p>
            <p className="mt-1 text-[11px] text-emerald-400 font-medium">
              {waPercent.replace(".", ",")}% das contas
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
            <MessageCircle className="h-5 w-5" />
          </span>
        </div>

        {/* Card 04 - BASE CADASTRADA */}
        <div className="flex items-center justify-between rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              BASE CADASTRADA
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {usuarios.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {pendingCount} conta{pendingCount === 1 ? "" : "s"} pendente{pendingCount === 1 ? "" : "s"}
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/15 text-sky-400">
            <Database className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* LINHA 03 — Análise de Consumo + Uso da Plataforma */}
      <div className="grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        {/* Painel Esquerdo: Análise de consumo */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <BarChart3 className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Análise de consumo</h2>
              <p className="text-xs text-slate-400">
                Tendência dos últimos 14 dias e maiores consumidores do mês.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-5 md:grid-cols-[1.45fr_1fr] md:items-center">
            <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
              {resumo?.serie_14d?.length ? (
                <ChartContainer
                  config={{ custo: { label: "Custo", color: "#F97316" } }}
                  className="h-44 w-full"
                >
                  <AreaChart data={resumo.serie_14d} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="prompt59-cost-grad" x1="0" y1="0" x2="0" y2="1">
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
                      fontSize={10}
                    />
                    <YAxis
                      tickFormatter={(value) => `US$ ${Number(value).toFixed(0)}`}
                      width={46}
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                      fontSize={10}
                    />
                    <ChartTooltip
                      content={<ChartTooltipContent formatter={(value) => usd(Number(value))} />}
                    />
                    <Area
                      type="monotone"
                      dataKey="custo_usd"
                      name="custo"
                      stroke="#F97316"
                      fill="url(#prompt59-cost-grad)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ChartContainer>
              ) : (
                <p className="flex h-44 items-center justify-center text-xs text-slate-400">
                  Sem série de consumo nos últimos 14 dias.
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Trophy className="h-3.5 w-3.5 text-[#F97316]" />
                Top consumidores (mês)
              </div>
              <div className="space-y-1.5">
                {topConsumers.map((user, idx) => (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => setDetailUser(user)}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-[#1E222A] bg-[#0E1015] px-3 py-2 text-left transition-colors hover:border-[#F97316]/40 hover:bg-[#161820]"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1E222A] text-[10px] font-bold text-slate-300">
                      {idx + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-white">
                      {user.full_name || user.email.split("@")[0]}
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-slate-200 tabular-nums">
                      {usd(user.operacao.custo_mes_usd)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Painel Direito: Uso da plataforma (Donut) */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <Database className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-sm font-bold text-white">Uso da plataforma</h2>
          </div>

          <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
            <div className="relative h-40 w-40 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={68}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold text-white tabular-nums">
                  {usuarios.length}
                </span>
                <span className="text-[11px] text-slate-400">Usuários</span>
              </div>
            </div>

            <div className="w-full flex-1 space-y-2.5 text-xs">
              {donutData.map((item) => (
                <div key={item.name} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-slate-300">{item.name}</span>
                  </div>
                  <span className="font-semibold text-white tabular-nums">
                    {item.value}{" "}
                    <span className="font-normal text-slate-400">
                      ({item.pct.replace(".", ",")}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* LINHA 04 — Contas da plataforma (Tabela Completa) */}
      <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl overflow-hidden">
        <div className="border-b border-[#1E222A] p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
                <Users className="h-4.5 w-4.5" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-white">Contas da plataforma</h2>
                <p className="text-xs text-slate-400">
                  Consulte cada conta, acompanhe recursos e gerencie acessos com segurança.
                </p>
              </div>
            </div>

            {/* Filtros superiores */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-60">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Buscar nome, e-mail ou organização..."
                  className="h-9 w-full rounded-lg border border-[#232732] bg-[#0B0C0E] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <select
                value={planFilter}
                onChange={(e) => {
                  setPlanFilter(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filtrar por plano"
                className="h-9 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs text-slate-200 focus:border-[#F97316] focus:outline-none"
              >
                <option value="todos">Todos os planos</option>
                {planOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value) as (typeof PAGE_SIZE_OPTIONS)[number]);
                  setCurrentPage(1);
                }}
                aria-label="Registros por página"
                className="h-9 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs text-slate-200 focus:border-[#F97316] focus:outline-none"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size} por página
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowFiltersBar((v) => !v)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors",
                  showFiltersBar || statusFilter !== "todos"
                    ? "border-[#F97316] bg-[#F97316]/15 text-white"
                    : "border-[#232732] bg-[#161820] text-slate-200 hover:border-[#F97316]/40",
                )}
              >
                <Filter className="h-3.5 w-3.5 text-[#F97316]" />
                Filtros
              </button>
            </div>
          </div>

          {(showFiltersBar || selectedUsers.length > 0) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#1E222A] pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["todos", "Todos"],
                    ["liberados", "Liberados"],
                    ["pendentes", "Pendentes"],
                    ["com_custo", "Com custo no mês"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(key);
                      setCurrentPage(1);
                    }}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[11px] font-medium transition-colors",
                      statusFilter === key
                        ? "border-[#F97316] bg-[#F97316]/20 text-white"
                        : "border-[#232732] bg-[#0E1015] text-slate-400 hover:text-white",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {selectedUsers.length > 0 && (
                <button
                  type="button"
                  onClick={openBulkDelete}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir selecionadas ({selectedUsers.length})
                </button>
              )}
            </div>
          )}
        </div>

        {/* Tabela 8 colunas com rolagem horizontal interna em telas menores */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#1E222A] bg-[#0E1015] text-[11px] font-semibold text-slate-400">
                <th className="w-10 px-4 py-3">
                  <Checkbox
                    checked={allSelected}
                    disabled={selectable.length === 0}
                    onCheckedChange={(checked) => toggleAll(checked === true)}
                    aria-label="Selecionar contas elegíveis desta página"
                  />
                </th>
                <th className="px-3 py-3">Usuário</th>
                <th className="px-3 py-3">Plano e status</th>
                <th className="px-3 py-3">Uso mensal</th>
                <th className="px-3 py-3">API</th>
                <th className="px-3 py-3">WhatsApp</th>
                <th className="px-3 py-3">Atividade</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E222A]">
              {paginatedUsers.map((user) => {
                const plan = userPlan(user, planos);
                const eligibility = avaliarElegibilidadeExclusao(user, actorId);
                const leadLimit = user.leads_override ?? plan?.limite_leads;
                const siteLimit = user.sites_override ?? plan?.limite_sites;
                const initial = (user.full_name || user.email).slice(0, 1).toUpperCase();

                return (
                  <tr key={user.id} className="transition-colors hover:bg-[#161820]/70">
                    <td className="px-4 py-3.5 align-middle">
                      <Checkbox
                        disabled={!eligibility.elegivel}
                        checked={selected.has(user.id)}
                        onCheckedChange={(checked) => toggle(user.id, checked === true)}
                        aria-label={`Selecionar ${user.email}`}
                        title={eligibility.motivoBloqueio ?? "Selecionar para exclusão em lote"}
                      />
                    </td>

                    {/* Usuário */}
                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#F97316]/30 bg-[#F97316]/15 font-bold text-[#F97316]">
                          {initial}
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-56 truncate font-semibold text-white">
                            {user.full_name || user.email.split("@")[0]}
                          </p>
                          <p className="max-w-56 truncate text-[11px] text-slate-400">
                            {user.email}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Plano e status */}
                    <td className="px-3 py-3.5 align-middle">
                      <div className="space-y-1.5">
                        <p className="font-medium text-white">
                          {user.plano_nome || user.plan || "Sem plano"}
                        </p>
                        <StatusBadge user={user} />
                      </div>
                    </td>

                    {/* Uso mensal */}
                    <td className="px-3 py-3.5 align-middle">
                      <div className="min-w-40 space-y-1.5">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-400">Leads</span>
                          <span className="font-medium text-white tabular-nums">
                            {compact(user.operacao.consumo_mes.leads)} / {compact(leadLimit)}
                          </span>
                        </div>
                        <Progress
                          value={usagePercent(user.operacao.consumo_mes.leads, leadLimit)}
                          className="h-1.5 bg-[#1E222A]"
                        />
                        <div className="flex gap-2.5 text-[10px] text-slate-400">
                          <span>
                            {user.operacao.consumo_mes.sites}/{compact(siteLimit)} sites
                          </span>
                          <span>
                            {user.operacao.consumo_mes.campanhas}/{compact(plan?.limite_campanhas)}{" "}
                            campanhas
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* API */}
                    <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                      <p className="font-semibold text-white tabular-nums">
                        {usd(user.operacao.custo_hoje_usd)} hoje
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        {usd(user.operacao.custo_mes_usd)} · {user.operacao.requisicoes_mes} req.
                      </p>
                    </td>

                    {/* WhatsApp */}
                    <td className="px-3 py-3.5 align-middle">
                      <p className="font-medium text-white tabular-nums">
                        {user.operacao.whatsapp.conectados}/{user.operacao.whatsapp.total} conectados
                      </p>
                      <p className="mt-0.5 max-w-36 truncate text-[11px] text-slate-400">
                        {user.operacao.whatsapp.numeros
                          .map((item) => item.numero)
                          .filter(Boolean)
                          .join(", ") || "Nenhum número"}
                      </p>
                    </td>

                    {/* Atividade */}
                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "h-2 w-2 shrink-0 rounded-full",
                            user.operacao.ultima_atividade ? "bg-emerald-400" : "bg-slate-600",
                          )}
                        />
                        <span className="text-[11px] text-slate-300">
                          {formatDate(user.operacao.ultima_atividade?.em)}
                        </span>
                      </div>
                    </td>

                    {/* Ações */}
                    <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailUser(user)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#232732] bg-[#161820] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#F97316]/50 hover:text-white"
                        >
                          Detalhes
                          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                        </button>

                        {!user.is_super_admin && (
                          <button
                            type="button"
                            onClick={() => openEditPlan(user)}
                            title="Editar plano e cotas"
                            aria-label={`Editar ${user.email}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232732] bg-[#161820] text-slate-300 hover:border-[#F97316]/50 hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!eligibility.elegivel || rowBusy === user.id}
                          onClick={() => deleteSingleUser(user)}
                          aria-label={`Excluir conta de ${user.email}`}
                          title={eligibility.motivoBloqueio ?? "Excluir conta"}
                          className={cn(
                            "inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors",
                            eligibility.elegivel
                              ? "border-red-500/40 bg-red-500/15 text-red-400 hover:bg-red-500/25"
                              : "cursor-not-allowed border-[#232732] bg-[#161820] text-slate-600 opacity-50",
                          )}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Mais ações para ${user.email}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232732] bg-[#161820] text-slate-300 hover:border-[#F97316]/50 hover:text-white"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="border-[#232732] bg-[#12141A] text-slate-200"
                          >
                            <DropdownMenuItem onClick={() => setDetailUser(user)}>
                              Ver detalhes completos
                            </DropdownMenuItem>
                            {!user.is_super_admin && (
                              <DropdownMenuItem onClick={() => openEditPlan(user)}>
                                Editar plano e cotas
                              </DropdownMenuItem>
                            )}
                            {!user.is_super_admin &&
                              (user.acesso_liberado ? (
                                <DropdownMenuItem
                                  onClick={() => changeAccess(user, false)}
                                  className="text-amber-300"
                                >
                                  <Lock className="mr-2 h-3.5 w-3.5" />
                                  Bloquear acesso
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem
                                  onClick={() => {
                                    setAccessUser(user);
                                    setAccessPlanId(user.plano_id ?? activePlans[0]?.id ?? "");
                                  }}
                                  className="text-emerald-400"
                                >
                                  <Unlock className="mr-2 h-3.5 w-3.5" />
                                  Liberar acesso
                                </DropdownMenuItem>
                              ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {!paginatedUsers.length && (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-xs text-slate-400">
                    Nenhum usuário encontrado com esses filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Rodapé da tabela: Paginação */}
        <div className="flex flex-col gap-3 border-t border-[#1E222A] bg-[#0E1015] px-5 py-3 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>
            Exibindo {visibleStart}–{visibleEnd} de {filtered.length} filtrados · {usuarios.length}{" "}
            no total.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setCurrentPage((value) => Math.max(1, value - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs font-medium text-slate-200 hover:border-[#F97316]/40 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <span className="min-w-24 text-center text-xs font-semibold text-white">
              Página {page} de {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setCurrentPage((value) => Math.min(totalPages, value + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#F97316] px-3 text-xs font-bold text-black hover:bg-[#FB923C] disabled:opacity-40"
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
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
            <Button
              variant="outline"
              onClick={() => setAddOpen(false)}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:bg-[#1E222A] hover:text-white"
            >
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
            <Button
              variant="outline"
              onClick={() => setAccessUser(null)}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:bg-[#1E222A] hover:text-white"
            >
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
            <Button
              variant="outline"
              onClick={() => setEditPlanUser(null)}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:bg-[#1E222A] hover:text-white"
            >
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
              Esta ação exclui definitivamente a conta, histórico, leads, campanhas e acessos do
              usuário selecionado. Contas de Super Admin são preservadas.
            </DialogDescription>
          </DialogHeader>

          {singleDeleteTarget ? (
            <div className="space-y-2 rounded-xl border border-[#232732] bg-[#0E1015] p-3.5 text-xs">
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
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={busy}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:bg-[#1E222A] hover:text-white"
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={
                busy ||
                batchSummary.elegiveis.length === 0 ||
                deleteConfirm.trim() !== "EXCLUIR"
              }
              onClick={deleteUsers}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar exclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pop-up centralizado de notificação (sem toasts no topo do navegador) */}
      <Dialog open={Boolean(feedbackModal)} onOpenChange={(open) => !open && setFeedbackModal(null)}>
        <DialogContent className="max-w-md border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle
              className={cn(
                "flex items-center gap-2",
                feedbackModal?.tipo === "erro"
                  ? "text-red-400"
                  : feedbackModal?.tipo === "aviso"
                    ? "text-amber-300"
                    : "text-emerald-400",
              )}
            >
              {feedbackModal?.tipo === "erro" ? (
                <AlertTriangle className="h-5 w-5" />
              ) : feedbackModal?.tipo === "aviso" ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
              {feedbackModal?.titulo}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5 text-xs text-slate-200">
            {feedbackModal?.mensagens.map((msg, i) => (
              <p key={i}>{msg}</p>
            ))}
          </div>
          <DialogFooter>
            <Button
              onClick={() => setFeedbackModal(null)}
              className="bg-[#F97316] font-bold text-black hover:bg-[#FB923C]"
            >
              Entendi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Detalhes completos do usuário */}
      <UserDetailsDialog
        user={detailUser}
        plan={detailUser ? userPlan(detailUser, planos) : undefined}
        open={Boolean(detailUser)}
        onOpenChange={(open) => !open && setDetailUser(null)}
      />
    </div>
  );
}
