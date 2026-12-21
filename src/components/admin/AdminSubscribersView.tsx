import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Layers,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  TrendingUp,
  Trophy,
  UserRound,
  Users,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { adminAcao, type Plano, type UsuarioPlataforma } from "@/services/admin";
import { validarEmailAutentico } from "@/lib/email-validation";
import {
  calcularDistribuicaoStatus,
  calcularMetricasAssinantes,
  calcularSerieEvolucao14d,
  resolverStatusAssinante,
  type StatusAssinante,
} from "@/lib/admin-subscribers";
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
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function formatBrl(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatLimit(n: number | null | undefined): string {
  if (n === null || n === undefined) return "Ilimitado";
  return n.toLocaleString("pt-BR");
}

function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

function csvEscape(value: string | number): string {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

const PLAN_BADGES: Record<string, string> = {
  iniciante: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  starter: "border-slate-500/40 bg-slate-500/15 text-slate-300",
  básico: "border-blue-500/40 bg-blue-500/15 text-blue-300",
  basico: "border-blue-500/40 bg-blue-500/15 text-blue-300",
  pro: "border-indigo-500/40 bg-indigo-500/15 text-indigo-300",
  agência: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  agencia: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  expert: "border-purple-500/40 bg-purple-500/15 text-purple-300",
  enterprise: "border-[#F97316]/40 bg-[#F97316]/15 text-[#F97316]",
};

const STATUS_DISPLAY: Record<
  StatusAssinante,
  { rotulo: string; dotCls: string; textCls: string }
> = {
  ativo: { rotulo: "Ativo", dotCls: "bg-emerald-400", textCls: "text-emerald-400" },
  trial: { rotulo: "Em trial", dotCls: "bg-amber-400", textCls: "text-amber-300" },
  em_renovacao: { rotulo: "Em renovação", dotCls: "bg-amber-400", textCls: "text-amber-300" },
  cancelado: { rotulo: "Cancelado", dotCls: "bg-red-400", textCls: "text-red-400" },
  expirado: { rotulo: "Expirado", dotCls: "bg-red-400", textCls: "text-red-400" },
  pendente: { rotulo: "Pendente", dotCls: "bg-slate-400", textCls: "text-slate-300" },
};

export function AdminSubscribersView({
  usuarios,
  planos,
  onMudou,
}: {
  usuarios: UsuarioPlataforma[];
  planos: Plano[];
  onMudou?: () => void;
}) {
  const [busca, setBusca] = useState("");
  const [filtroPlano, setFiltroPlano] = useState<string>("todos");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | StatusAssinante>("todos");
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Modais
  const [detailSub, setDetailSub] = useState<UsuarioPlataforma | null>(null);
  const [editSub, setEditSub] = useState<UsuarioPlataforma | null>(null);
  const [editPlanId, setEditPlanId] = useState("");
  const [editLeadsOverride, setEditLeadsOverride] = useState("");
  const [editSitesOverride, setEditSitesOverride] = useState("");
  const [editSitesBonus, setEditSitesBonus] = useState("");

  const [addOpen, setAddOpen] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addPlanId, setAddPlanId] = useState("");

  const [cancelTarget, setCancelTarget] = useState<UsuarioPlataforma | null>(null);
  const [busy, setBusy] = useState(false);

  const planosAtivos = useMemo(() => planos.filter((p) => p.ativo), [planos]);

  const metricas = useMemo(
    () => calcularMetricasAssinantes(usuarios, planos),
    [usuarios, planos],
  );
  const serie14d = useMemo(
    () => calcularSerieEvolucao14d(metricas.assinantesAtivos),
    [metricas.assinantesAtivos],
  );
  const statusDist = useMemo(() => calcularDistribuicaoStatus(usuarios), [usuarios]);

  const opcoesPlano = useMemo(() => {
    const names = new Set<string>();
    for (const p of planos) names.add(p.nome);
    for (const a of metricas.assinantesAtivos) {
      names.add(a.plano_nome || a.plan || "Sem Plano");
    }
    return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [metricas.assinantesAtivos, planos]);

  const assinantesFiltrados = useMemo(() => {
    const q = busca.trim().toLocaleLowerCase("pt-BR");
    return metricas.assinantesAtivos.filter((a) => {
      if (q) {
        const texto = `${a.full_name ?? ""} ${a.email} ${a.org_nome ?? ""}`.toLocaleLowerCase("pt-BR");
        if (!texto.includes(q)) return false;
      }
      if (filtroPlano !== "todos") {
        const planoAtual = a.plano_nome || a.plan || "Sem Plano";
        if (planoAtual !== filtroPlano) return false;
      }
      if (filtroStatus !== "todos") {
        if (resolverStatusAssinante(a) !== filtroStatus) return false;
      }
      return true;
    });
  }, [busca, filtroPlano, filtroStatus, metricas.assinantesAtivos]);

  const totalPages = Math.max(1, Math.ceil(assinantesFiltrados.length / pageSize));
  const page = Math.min(currentPage, totalPages);
  const pageStart = (page - 1) * pageSize;
  const paginated = assinantesFiltrados.slice(pageStart, pageStart + pageSize);
  const visibleStart = assinantesFiltrados.length ? pageStart + 1 : 0;
  const visibleEnd = Math.min(pageStart + paginated.length, assinantesFiltrados.length);

  const allSelected = paginated.length > 0 && paginated.every((a) => selected.has(a.id));

  const toggleAll = (checked: boolean) => {
    setSelected((curr) => {
      const next = new Set(curr);
      for (const a of paginated) {
        if (checked) next.add(a.id);
        else next.delete(a.id);
      }
      return next;
    });
  };

  const toggleRow = (id: string, checked: boolean) => {
    setSelected((curr) => {
      const next = new Set(curr);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const exportarCsv = () => {
    const header = [
      "Cliente",
      "Email",
      "Organizacao",
      "Plano",
      "Limite_Leads",
      "Sites",
      "Campanhas",
      "WhatsApp_Chips",
      "Status",
      "Vencimento",
    ];
    const rows = assinantesFiltrados.map((a) => {
      const plano = planos.find((p) => p.id === a.plano_id);
      const limitLeads = a.leads_override !== null ? a.leads_override : (plano?.limite_leads ?? null);
      const limitSites = a.sites_override !== null ? a.sites_override : (plano?.limite_sites ?? null);
      return [
        a.full_name || a.email.split("@")[0],
        a.email,
        a.org_nome ?? "",
        a.plano_nome || a.plan || "Sem Plano",
        limitLeads ?? "Ilimitado",
        limitSites ?? "Ilimitado",
        plano?.limite_campanhas ?? "Ilimitado",
        plano?.limite_whatsapp ?? "Ilimitado",
        STATUS_DISPLAY[resolverStatusAssinante(a)].rotulo,
        formatDateOnly(a.trial_ends_at),
      ];
    });
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `assinantes-flow-business-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const abrirEditar = (a: UsuarioPlataforma) => {
    setEditSub(a);
    setEditPlanId(a.plano_id ?? planosAtivos[0]?.id ?? "");
    setEditLeadsOverride(a.leads_override != null ? String(a.leads_override) : "");
    setEditSitesOverride(a.sites_override != null ? String(a.sites_override) : "");
    setEditSitesBonus(String(a.sites_bonus ?? 0));
  };

  const salvarEdicao = async () => {
    if (!editSub) return;
    setBusy(true);
    try {
      if (editPlanId && editPlanId !== editSub.plano_id) {
        const r = await adminAcao("user_plan_set", { user_id: editSub.id, plano_id: editPlanId });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao alterar o plano.");
          return;
        }
      }
      const leadsVal = editLeadsOverride.trim() === "" ? null : Number(editLeadsOverride);
      if (leadsVal !== editSub.leads_override) {
        const r = await adminAcao("user_leads_override", {
          user_id: editSub.id,
          limite: leadsVal,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao salvar limite de leads.");
          return;
        }
      }
      const sitesVal = editSitesOverride.trim() === "" ? null : Number(editSitesOverride);
      if (sitesVal !== editSub.sites_override) {
        const r = await adminAcao("user_sites_override", {
          user_id: editSub.id,
          limite: sitesVal,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao salvar limite de sites.");
          return;
        }
      }
      const bonusVal = Number(editSitesBonus || 0);
      if (Number.isFinite(bonusVal) && bonusVal !== (editSub.sites_bonus ?? 0)) {
        const r = await adminAcao("user_sites_bonus", { user_id: editSub.id, bonus: bonusVal });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Falha ao salvar bônus de sites.");
          return;
        }
      }
      toast.success(`Assinatura de ${editSub.email} atualizada.`);
      setEditSub(null);
      onMudou?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao atualizar assinatura.");
    } finally {
      setBusy(false);
    }
  };

  const adicionarAssinante = async () => {
    const val = validarEmailAutentico(addEmail);
    if (!val.valido) {
      toast.error(val.motivo ?? "Informe um e-mail válido.");
      return;
    }
    const planoId = addPlanId || planosAtivos[0]?.id;
    if (!planoId) {
      toast.error("Cadastre um plano ativo em Planos e Assinaturas antes.");
      return;
    }
    setBusy(true);
    try {
      const emailLimpo = addEmail.trim().toLowerCase();
      const existente = usuarios.find((u) => u.email.toLowerCase() === emailLimpo);

      if (existente) {
        const r = await adminAcao("user_access_set", {
          user_id: existente.id,
          liberado: true,
          plano_id: planoId,
        });
        if (!r.ok) {
          toast.error(r.detalhe ?? r.reason ?? "Não foi possível ativar a assinatura.");
          return;
        }
        toast.success(`Assinatura ativada para ${emailLimpo}.`);
      } else {
        const rAdd = await adminAcao("user_add", { email: emailLimpo });
        if (!rAdd.ok) {
          toast.error(rAdd.detalhe ?? rAdd.reason ?? "Não foi possível criar a conta.");
          return;
        }
        const novoId = typeof rAdd.user_id === "string" ? rAdd.user_id : null;
        if (novoId) {
          await adminAcao("user_plan_set", { user_id: novoId, plano_id: planoId });
        }
        toast.success(`Assinante ${emailLimpo} adicionado e liberado.`);
      }
      setAddOpen(false);
      setAddEmail("");
      onMudou?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao adicionar assinante.");
    } finally {
      setBusy(false);
    }
  };

  const cancelarAssinatura = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      const r = await adminAcao("user_access_set", {
        user_id: cancelTarget.id,
        liberado: false,
      });
      if (!r.ok) {
        toast.error(r.detalhe ?? r.reason ?? "Não foi possível cancelar a assinatura.");
        return;
      }
      toast.success(`Assinatura de ${cancelTarget.email} cancelada (acesso suspenso, conta preservada).`);
      setCancelTarget(null);
      onMudou?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao cancelar assinatura.");
    } finally {
      setBusy(false);
    }
  };

  const detailPlano = detailSub ? planos.find((p) => p.id === detailSub.plano_id) : undefined;

  return (
    <div className="space-y-5">
      {/* LINHA 01 — Cabeçalho */}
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
                  Assinantes Ativos
                </h1>
                <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">
                  Gerencie assinaturas, planos, limites de uso e recursos contratados.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={exportarCsv}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#232732] bg-[#161820] px-4 text-xs font-semibold text-slate-200 transition-colors hover:border-[#F97316]/40 hover:text-white"
            >
              <Download className="h-4 w-4 text-slate-400" />
              Exportar
            </button>
            <button
              type="button"
              onClick={() => {
                setAddPlanId(planosAtivos[0]?.id ?? "");
                setAddOpen(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-4 text-xs font-bold text-black shadow-lg shadow-[#F97316]/25 transition-colors hover:bg-[#FB923C]"
            >
              <Plus className="h-4 w-4" />
              Adicionar assinante
            </button>
          </div>
        </div>
      </div>

      {/* LINHA 02 — Quatro Indicadores Superiores */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 01 - ASSINANTES ATIVOS */}
        <div className="flex items-center justify-between rounded-2xl border border-[#F97316]/30 bg-gradient-to-br from-[#F97316]/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              ASSINANTES ATIVOS
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {metricas.assinantesAtivos.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Contas com assinatura vigente</p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316]">
            <Users className="h-5 w-5" />
          </span>
        </div>

        {/* Card 02 - CAPACIDADE DE LEADS */}
        <div className="flex items-center justify-between rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              CAPACIDADE DE LEADS
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {metricas.capacidadeLeads.toLocaleString("pt-BR")}
              {metricas.planosIlimitados > 0 && (
                <span className="ml-1 text-xs font-normal text-slate-400">(+∞)</span>
              )}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Soma dos limites mensais</p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-purple-500/35 bg-purple-500/15 text-purple-300">
            <Zap className="h-5 w-5" />
          </span>
        </div>

        {/* Card 03 - PLANOS EM USO */}
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              PLANOS EM USO
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {metricas.planosEmUso}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Planos distintos contratados</p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
            <Layers className="h-5 w-5" />
          </span>
        </div>

        {/* Card 04 - RECEITA MENSAL (MRR) */}
        <div className="flex items-center justify-between rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              RECEITA MENSAL (MRR)
            </p>
            <p className="mt-1.5 truncate text-xl font-bold tracking-tight text-white tabular-nums sm:text-2xl">
              {metricas.temDadosFinanceiros
                ? formatBrl(metricas.mrrTotal)
                : metricas.assinantesAtivos.length === 0
                  ? formatBrl(0)
                  : "Dados indisponíveis"}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {metricas.temDadosFinanceiros
                ? "Total das assinaturas pagas"
                : "Sem cobrança recorrente paga ativa"}
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/15 text-sky-400">
            <TrendingUp className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* LINHA 03 — Evolução das Assinaturas + Status dos Assinantes */}
      <div className="grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        {/* Painel Esquerdo: Evolução das assinaturas */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <BarChart3 className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Evolução das assinaturas</h2>
              <p className="text-xs text-slate-400">
                Novas assinaturas e base ativa acumulada nos últimos 14 dias.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-5 md:grid-cols-[1.45fr_1fr] md:items-center">
            <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
              {metricas.assinantesAtivos.length > 0 ? (
                <ChartContainer
                  config={{ quantidade: { label: "Assinantes", color: "#F97316" } }}
                  className="h-44 w-full"
                >
                  <AreaChart data={serie14d} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="prompt60-sub-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F97316" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#F97316" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="#1E222A" />
                    <XAxis
                      dataKey="rotulo"
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                      fontSize={10}
                    />
                    <YAxis
                      allowDecimals={false}
                      width={32}
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                      fontSize={10}
                    />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          formatter={(value) => `${Number(value)} assinante(s)`}
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="quantidade"
                      name="quantidade"
                      stroke="#F97316"
                      fill="url(#prompt60-sub-grad)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ChartContainer>
              ) : (
                <p className="flex h-44 items-center justify-center text-xs text-slate-400">
                  Nenhuma assinatura ativa registrada no período.
                </p>
              )}
            </div>

            <div className="space-y-2.5 rounded-xl border border-[#1E222A] bg-[#0E1015] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Trophy className="h-3.5 w-3.5 text-[#F97316]" />
                Planos mais utilizados
              </div>
              <div className="space-y-2">
                {metricas.planosMaisUtilizados.length ? (
                  metricas.planosMaisUtilizados.map((p, idx) => (
                    <div
                      key={p.nome}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F97316]/20 text-[10px] font-bold text-[#F97316]">
                          {idx + 1}
                        </span>
                        <span className="truncate font-medium text-white">{p.nome}</span>
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-300 tabular-nums">
                        {p.quantidade} assinante{p.quantidade === 1 ? "" : "s"} (
                        {String(p.percentual).replace(".", ",")}%)
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">Nenhum plano em uso.</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Painel Direito: Status dos assinantes (Donut) */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <Trophy className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-sm font-bold text-white">Status dos assinantes</h2>
          </div>

          <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
            <div className="relative h-40 w-40 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusDist.itens}
                    dataKey="value"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={68}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {statusDist.itens.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold text-white tabular-nums">
                  {statusDist.total}
                </span>
                <span className="text-[11px] text-slate-400">Assinantes</span>
              </div>
            </div>

            <div className="w-full flex-1 space-y-2.5 text-xs">
              {statusDist.itens.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate text-slate-300">{item.label}</span>
                  </div>
                  <span className="shrink-0 font-semibold text-white tabular-nums">
                    {item.value}{" "}
                    <span className="font-normal text-slate-400">
                      ({String(item.pct).replace(".", ",")}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* LINHA 04 — Tabela Assinantes Ativos */}
      <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl overflow-hidden">
        <div className="border-b border-[#1E222A] p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
                <Users className="h-4.5 w-4.5" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-white">Assinantes Ativos</h2>
                <p className="text-xs text-slate-400">
                  Lista de clientes com assinatura vigente, plano contratado e limites de uso.
                </p>
              </div>
            </div>

            {/* Filtros */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-60">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Buscar cliente, e-mail ou organização..."
                  className="h-9 w-full rounded-lg border border-[#232732] bg-[#0B0C0E] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <select
                value={filtroPlano}
                onChange={(e) => {
                  setFiltroPlano(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filtrar por plano"
                className="h-9 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs text-slate-200 focus:border-[#F97316] focus:outline-none"
              >
                <option value="todos">Todos os planos</option>
                {opcoesPlano.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome}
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
                onClick={() => setMostrarFiltros((v) => !v)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors",
                  mostrarFiltros || filtroStatus !== "todos"
                    ? "border-[#F97316] bg-[#F97316]/15 text-white"
                    : "border-[#232732] bg-[#161820] text-slate-200 hover:border-[#F97316]/40",
                )}
              >
                <Filter className="h-3.5 w-3.5 text-[#F97316]" />
                Filtros
              </button>
            </div>
          </div>

          {mostrarFiltros && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#1E222A] pt-3">
              {(
                [
                  ["todos", "Todos"],
                  ["ativo", "Ativos"],
                  ["trial", "Em trial"],
                  ["em_renovacao", "Em renovação"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setFiltroStatus(key);
                    setCurrentPage(1);
                  }}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[11px] font-medium transition-colors",
                    filtroStatus === key
                      ? "border-[#F97316] bg-[#F97316]/20 text-white"
                      : "border-[#232732] bg-[#0E1015] text-slate-400 hover:text-white",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Tabela 10 colunas */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#1E222A] bg-[#0E1015] text-[11px] font-semibold text-slate-400">
                <th className="w-10 px-4 py-3">
                  <Checkbox
                    checked={allSelected}
                    disabled={paginated.length === 0}
                    onCheckedChange={(c) => toggleAll(c === true)}
                    aria-label="Selecionar assinantes desta página"
                  />
                </th>
                <th className="px-3 py-3">Cliente / Conta</th>
                <th className="px-3 py-3">Plano atual</th>
                <th className="px-3 py-3">Limite de leads</th>
                <th className="px-3 py-3">Sites</th>
                <th className="px-3 py-3">Campanhas</th>
                <th className="px-3 py-3">WhatsApp (Chips)</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Vencimento</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E222A]">
              {paginated.map((a) => {
                const plano = planos.find((p) => p.id === a.plano_id);
                const nomeCliente = a.full_name || a.email.split("@")[0];
                const planoNome = a.plano_nome ?? a.plan ?? "Sem Plano";
                const limitLeads =
                  a.leads_override !== null ? a.leads_override : (plano?.limite_leads ?? null);
                const limitSites =
                  a.sites_override !== null ? a.sites_override : (plano?.limite_sites ?? null);
                const statusInfo = STATUS_DISPLAY[resolverStatusAssinante(a)];
                const initial = nomeCliente.slice(0, 1).toUpperCase();

                return (
                  <tr key={a.id} className="transition-colors hover:bg-[#161820]/70">
                    <td className="px-4 py-3.5 align-middle">
                      <Checkbox
                        checked={selected.has(a.id)}
                        onCheckedChange={(c) => toggleRow(a.id, c === true)}
                        aria-label={`Selecionar ${a.email}`}
                      />
                    </td>

                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-sky-500/30 bg-sky-500/15 font-bold text-sky-300">
                          {initial}
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-52 truncate font-semibold text-white">
                            {nomeCliente}
                          </p>
                          <p className="max-w-52 truncate text-[11px] text-slate-400">{a.email}</p>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-middle">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                          PLAN_BADGES[planoNome.toLowerCase()] ??
                            "border-[#232732] bg-[#161820] text-slate-200",
                        )}
                      >
                        {planoNome}
                      </span>
                    </td>

                    <td className="px-3 py-3.5 align-middle font-semibold text-white tabular-nums">
                      {formatLimit(limitLeads)}
                      {a.leads_override !== null && (
                        <span className="ml-1.5 rounded bg-[#F97316]/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#F97316]">
                          Override
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3.5 align-middle text-slate-200 tabular-nums">
                      {formatLimit(limitSites)}
                    </td>

                    <td className="px-3 py-3.5 align-middle text-slate-200 tabular-nums">
                      {formatLimit(plano?.limite_campanhas)}
                    </td>

                    <td className="px-3 py-3.5 align-middle text-slate-200 tabular-nums">
                      {formatLimit(plano?.limite_whatsapp)}
                    </td>

                    <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs font-medium",
                          statusInfo.textCls,
                        )}
                      >
                        <span className={cn("h-2 w-2 rounded-full", statusInfo.dotCls)} />
                        {statusInfo.rotulo}
                      </span>
                    </td>

                    <td className="px-3 py-3.5 align-middle text-slate-300 whitespace-nowrap tabular-nums">
                      {formatDateOnly(a.trial_ends_at)}
                    </td>

                    <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailSub(a)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#232732] bg-[#161820] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#F97316]/50 hover:text-white"
                        >
                          Detalhes
                          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                        </button>

                        <button
                          type="button"
                          onClick={() => abrirEditar(a)}
                          title="Editar plano e franquias"
                          aria-label={`Editar assinatura de ${a.email}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232732] bg-[#161820] text-slate-300 hover:border-[#F97316]/50 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Mais ações para ${a.email}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232732] bg-[#161820] text-slate-300 hover:border-[#F97316]/50 hover:text-white"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="border-[#232732] bg-[#12141A] text-slate-200"
                          >
                            <DropdownMenuItem onClick={() => setDetailSub(a)}>
                              Ver detalhes da assinatura
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => abrirEditar(a)}>
                              Alterar plano / franquias
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setCancelTarget(a)}
                              className="text-red-400"
                            >
                              <Lock className="mr-2 h-3.5 w-3.5" />
                              Cancelar assinatura
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {paginated.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-5 py-12 text-center text-xs text-slate-400">
                    Nenhum assinante encontrado com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Rodapé: Paginação */}
        <div className="flex flex-col gap-3 border-t border-[#1E222A] bg-[#0E1015] px-5 py-3 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>
            Exibindo {visibleStart}–{visibleEnd} de {assinantesFiltrados.length} assinantes.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs font-medium text-slate-200 hover:border-[#F97316]/40 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <span className="min-w-20 text-center text-xs font-semibold text-white">
              Página {page} de {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs font-medium text-slate-200 hover:border-[#F97316]/40 disabled:opacity-40"
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Detalhes da Assinatura (somente leitura — nunca altera plano/limites) */}
      <Dialog open={Boolean(detailSub)} onOpenChange={(open) => !open && setDetailSub(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <UserRound className="h-5 w-5 text-[#F97316]" />
              Detalhes da assinatura
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {detailSub?.full_name || detailSub?.email} · {detailSub?.org_nome || "Sem organização"}
            </DialogDescription>
          </DialogHeader>

          {detailSub && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-[#232732] bg-[#0E1015] p-4">
                <div>
                  <span className="text-slate-400">Cliente:</span>
                  <p className="font-semibold text-white">
                    {detailSub.full_name || detailSub.email.split("@")[0]}
                  </p>
                  <p className="text-slate-400">{detailSub.email}</p>
                </div>
                <div>
                  <span className="text-slate-400">Organização:</span>
                  <p className="font-semibold text-white">
                    {detailSub.org_nome || "Sem organização"}
                  </p>
                </div>
                <div>
                  <span className="text-slate-400">Plano & Ciclo:</span>
                  <p className="font-semibold text-white">
                    {detailSub.plano_nome || detailSub.plan || "Sem Plano"} ·{" "}
                    {detailPlano?.periodo ?? "—"}
                  </p>
                </div>
                <div>
                  <span className="text-slate-400">Valor contratado:</span>
                  <p className="font-semibold text-white">
                    {detailPlano ? formatBrl(detailPlano.preco) : "Não informado"}
                  </p>
                </div>
                <div>
                  <span className="text-slate-400">Data de contratação:</span>
                  <p className="font-medium text-white">{formatDateOnly(detailSub.created_at)}</p>
                </div>
                <div>
                  <span className="text-slate-400">Vencimento / Renovação:</span>
                  <p className="font-medium text-white">
                    {formatDateOnly(detailSub.trial_ends_at)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
                  <p className="text-slate-400">Leads (uso / cota)</p>
                  <p className="mt-1 font-bold text-white">
                    {detailSub.operacao.consumo_mes.leads} /{" "}
                    {formatLimit(detailSub.leads_override ?? detailPlano?.limite_leads)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
                  <p className="text-slate-400">Sites IA</p>
                  <p className="mt-1 font-bold text-white">
                    {detailSub.operacao.consumo_mes.sites} /{" "}
                    {formatLimit(detailSub.sites_override ?? detailPlano?.limite_sites)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
                  <p className="text-slate-400">Campanhas</p>
                  <p className="mt-1 font-bold text-white">
                    {detailSub.operacao.consumo_mes.campanhas} /{" "}
                    {formatLimit(detailPlano?.limite_campanhas)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#232732] bg-[#0E1015] p-3">
                  <p className="text-slate-400">WhatsApp Chips</p>
                  <p className="mt-1 font-bold text-white">
                    {detailSub.operacao.whatsapp.conectados} /{" "}
                    {formatLimit(detailPlano?.limite_whatsapp)}
                  </p>
                </div>
              </div>

              {detailPlano && (
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["Instagram", detailPlano.has_instagram_search],
                      ["LinkedIn", detailPlano.has_linkedin_search],
                      ["WhatsApp", detailPlano.has_whatsapp],
                      ["Propostas", detailPlano.has_propostas],
                      ["Contratos", detailPlano.has_contratos],
                      ["Financeiro", detailPlano.has_financeiro],
                      ["Redesign", detailPlano.has_redesign],
                      ["Publicação", detailPlano.has_publicar],
                    ] as const
                  ).map(([label, enabled]) => (
                    <span
                      key={label}
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                        enabled
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                          : "border-[#232732] bg-[#161820] text-slate-400",
                      )}
                    >
                      {label}: {enabled ? "Habilitado" : "Não incluso"}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Editar Plano e Franquias */}
      <Dialog open={Boolean(editSub)} onOpenChange={(open) => !open && setEditSub(null)}>
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle>Editar assinatura</DialogTitle>
            <DialogDescription className="text-slate-400">
              Altere o plano ou defina franquias individuais para {editSub?.email}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="sub-edit-plan">Plano contratado</Label>
              <select
                id="sub-edit-plan"
                value={editPlanId}
                onChange={(e) => setEditPlanId(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-[#232732] bg-[#0B0C0E] px-3 text-sm text-white"
              >
                {planosAtivos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome} · {formatBrl(p.preco)}/{p.periodo}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label htmlFor="sub-leads-ov">Leads (override)</Label>
                <Input
                  id="sub-leads-ov"
                  type="number"
                  value={editLeadsOverride}
                  onChange={(e) => setEditLeadsOverride(e.target.value)}
                  placeholder="Padrão"
                  className="mt-1 border-[#232732] bg-[#0B0C0E] text-white"
                />
              </div>
              <div>
                <Label htmlFor="sub-sites-ov">Sites (override)</Label>
                <Input
                  id="sub-sites-ov"
                  type="number"
                  value={editSitesOverride}
                  onChange={(e) => setEditSitesOverride(e.target.value)}
                  placeholder="Padrão"
                  className="mt-1 border-[#232732] bg-[#0B0C0E] text-white"
                />
              </div>
              <div>
                <Label htmlFor="sub-sites-bonus">Bônus sites</Label>
                <Input
                  id="sub-sites-bonus"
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
              onClick={() => setEditSub(null)}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:bg-[#1E222A] hover:text-white"
            >
              Cancelar
            </Button>
            <Button
              disabled={busy}
              onClick={salvarEdicao}
              className="bg-[#F97316] font-bold text-black hover:bg-[#FB923C]"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar assinatura
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Adicionar Assinante */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle>Adicionar assinante</DialogTitle>
            <DialogDescription className="text-slate-400">
              Ativa o acesso e vincula o plano escolhido para uma conta nova ou pendente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="add-sub-email">E-mail do cliente</Label>
              <Input
                id="add-sub-email"
                type="email"
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder="cliente@empresa.com"
                className="mt-1 border-[#232732] bg-[#0B0C0E] text-white"
              />
            </div>
            <div>
              <Label htmlFor="add-sub-plan">Plano inicial</Label>
              <select
                id="add-sub-plan"
                value={addPlanId}
                onChange={(e) => setAddPlanId(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-[#232732] bg-[#0B0C0E] px-3 text-sm text-white"
              >
                {planosAtivos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome} · {formatBrl(p.preco)}/{p.periodo}
                  </option>
                ))}
              </select>
            </div>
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
              onClick={adicionarAssinante}
              className="bg-[#F97316] font-bold text-black hover:bg-[#FB923C]"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Ativar assinante
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Cancelar Assinatura (não exclui a conta de usuário) */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="border-[#232732] bg-[#12141A] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-300">
              <AlertTriangle className="h-5 w-5" />
              Cancelar assinatura?
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Esta ação suspende o acesso da assinatura de <strong>{cancelTarget?.email}</strong>,
              preservando a conta de usuário e todo o histórico no banco de dados.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCancelTarget(null)}
              disabled={busy}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:bg-[#1E222A] hover:text-white"
            >
              Voltar
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={cancelarAssinatura}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar cancelamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
