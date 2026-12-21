import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Database,
  DollarSign,
  Download,
  Layers,
  PieChart as PieChartIcon,
  RefreshCw,
  Repeat2,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import { obterResumoConsumoApi, type ApiUsageResumo } from "@/services/api-consumption";
import {
  calcularMargemContribuicao,
  calcularReceitaEfetivaPeriodo,
  gerarSerieConsumoPeriodo,
} from "@/lib/admin-financial-margin";
import { cn } from "@/lib/utils";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";

const SERVICE_LABELS: Record<string, { label: string; provider: string; color: string }> = {
  apify_maps: { label: "Apify (Google Maps)", provider: "Apify", color: "#F97316" },
  apify_instagram: { label: "Apify (Instagram)", provider: "Apify", color: "#FB923C" },
  openai_enrichment: { label: "OpenAI (Enriquecimento)", provider: "OpenAI", color: "#A855F7" },
  openrouter: { label: "OpenRouter", provider: "OpenRouter", color: "#EC4899" },
  kie_ai: { label: "Kie.ai", provider: "Kie.ai", color: "#06B6D4" },
  aisa: { label: "AIsa", provider: "AIsa", color: "#14B8A6" },
  whatsapp_evolution: { label: "Evolution API (WhatsApp)", provider: "WhatsApp", color: "#22C55E" },
  twilio: { label: "Twilio", provider: "Twilio", color: "#EF4444" },
  google_places: { label: "Google Places API", provider: "Google Places", color: "#F59E0B" },
  osm_free: { label: "OpenStreetMap (grátis)", provider: "Outros", color: "#64748B" },
  geoapify_free: { label: "Geoapify (grátis)", provider: "Outros", color: "#3B82F6" },
};

const PLAN_BADGES: Record<string, string> = {
  starter: "border-slate-500/40 bg-slate-500/15 text-slate-300",
  basico: "border-slate-500/40 bg-slate-500/15 text-slate-300",
  básico: "border-slate-500/40 bg-slate-500/15 text-slate-300",
  iniciante: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  pro: "border-indigo-500/40 bg-indigo-500/15 text-indigo-300",
  agencia: "border-slate-400/40 bg-slate-400/15 text-slate-200",
  agência: "border-slate-400/40 bg-slate-400/15 text-slate-200",
  expert: "border-purple-500/40 bg-purple-500/15 text-purple-300",
  enterprise: "border-[#F97316]/40 bg-[#F97316]/15 text-[#F97316]",
  "super admin": "border-blue-500/40 bg-blue-500/20 text-blue-300",
  "sem plano": "border-[#232732] bg-[#161820] text-slate-400",
};

type PeriodoKey = "7d" | "30d" | "mes_atual" | "90d" | "365d";

function resolverDiasPeriodo(periodo: PeriodoKey): number {
  if (periodo === "7d") return 7;
  if (periodo === "30d") return 30;
  if (periodo === "mes_atual") return Math.max(1, new Date().getDate());
  if (periodo === "90d") return 90;
  return 365;
}

export function AdminApiUsageDashboard() {
  const [resumo, setResumo] = useState<ApiUsageResumo | null>(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<PeriodoKey>("30d");
  const [busca, setBusca] = useState("");
  const [expandedUser, setExpandedUser] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const dias = resolverDiasPeriodo(periodo);

  const carregarDados = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setErro(null);
    try {
      const data = await obterResumoConsumoApi(dias);
      if (requestId === requestIdRef.current) setResumo(data);
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setErro(message);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [dias]);

  useEffect(() => {
    void carregarDados();
  }, [carregarDados]);

  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const usd = (v: number) =>
    v.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });

  const topUsersFiltrados = useMemo(() => {
    return (
      resumo?.top_users.filter((u) => {
        if (!busca.trim()) return true;
        const b = busca.toLowerCase();
        return (
          u.user_name.toLowerCase().includes(b) ||
          u.user_email.toLowerCase().includes(b) ||
          u.plan.toLowerCase().includes(b)
        );
      }) ?? []
    );
  }, [resumo, busca]);

  // Distribuição por provedor (real — sem serviços fictícios)
  const providerBreakdown = useMemo(() => {
    const list = resumo?.service_breakdown ?? [];
    const totalReqs = list.reduce((acc, s) => acc + s.requests_count, 0);
    const grouped = new Map<string, { name: string; costUsd: number; requests: number; color: string }>();

    for (const s of list) {
      const info = SERVICE_LABELS[s.service];
      const provName = info?.provider ?? s.service;
      const prev = grouped.get(provName) ?? {
        name: provName,
        costUsd: 0,
        requests: 0,
        color: info?.color ?? "#3B82F6",
      };
      prev.costUsd += s.cost_usd;
      prev.requests += s.requests_count;
      grouped.set(provName, prev);
    }

    const items = [...grouped.values()].filter((g) => g.costUsd > 0 || g.requests > 0);
    return {
      totalReqs,
      items: items.map((item) => ({
        ...item,
        pct: totalReqs > 0 ? ((item.requests / totalReqs) * 100).toFixed(1) : "0,0",
      })),
    };
  }, [resumo]);

  const top5Clients = useMemo(() => {
    if (!resumo?.top_users) return [];
    const totalAtribuido = resumo.attributed_cost_usd || resumo.total_cost_usd || 0;
    return [...resumo.top_users]
      .filter((u) => u.total_cost_usd > 0)
      .sort((a, b) => b.total_cost_usd - a.total_cost_usd)
      .slice(0, 5)
      .map((u) => ({
        ...u,
        sharePct: totalAtribuido > 0 ? ((u.total_cost_usd / totalAtribuido) * 100).toFixed(1) : "0,0",
      }));
  }, [resumo]);

  const usoApify = resumo?.apify_account.usage_usd ?? 0;
  const limiteApify = resumo?.apify_account.limit_usd ?? 0;
  const saldoApify = resumo?.apify_account.remaining_usd ?? 0;
  const creditosIncluidosApify = resumo?.apify_account.included_credits_usd ?? 0;
  const contasApify = resumo?.apify_account.accounts ?? [];
  const leituraFinanceiraDisponivel =
    resumo?.apify_account.financial_complete === true &&
    contasApify.length > 0 &&
    [
      resumo?.apify_account.usage_usd,
      resumo?.apify_account.limit_usd,
      resumo?.apify_account.remaining_usd,
    ].every((value) => typeof value === "number" && Number.isFinite(value));

  const custoPeriodo = resumo?.total_cost_usd ?? 0;
  const maiorConsumidor = resumo?.top_users.find((user) => user.total_cost_usd > 0);
  const percentageApify =
    limiteApify > 0 ? Math.min(100, Math.max(0, (usoApify / limiteApify) * 100)) : 0;

  const serieConsumo = useMemo(() => gerarSerieConsumoPeriodo(dias), [dias]);
  const economy = resumo?.lead_economy ?? null;
  const reusePercentage = Math.round((economy?.reuse_rate ?? 0) * 100);

  const exportarCSV = () => {
    if (!topUsersFiltrados.length) return;
    const headers = [
      "Cliente",
      "Email",
      "Plano",
      "Leads Gerados no Periodo",
      "Uso no Mes",
      "Limite Mensal",
      "Runs API",
      "Itens Apify Cobrados",
      "Custo USD",
      "Custo BRL",
      "Receita Efetiva no Periodo BRL",
      "Margem Contribuicao BRL",
      "Margem Percentual",
    ];

    const rows = topUsersFiltrados.map((u) => {
      const receita = calcularReceitaEfetivaPeriodo({
        monthlyRevenueBrl: u.monthly_revenue_brl,
        periodoDias: dias,
      });
      const margem = calcularMargemContribuicao({
        receitaEfetivaBrl: receita,
        custoAtribuivelBrl: u.total_cost_brl,
      });
      return [
        `"${u.user_name.replaceAll('"', '""')}"`,
        `"${u.user_email}"`,
        `"${u.plan}"`,
        u.leads_generated_period,
        u.leads_used,
        u.monthly_limit ?? "Ilimitado",
        u.requests_count,
        u.items_charged,
        u.total_cost_usd.toFixed(4),
        u.total_cost_brl.toFixed(2),
        receita.toFixed(2),
        margem.disponivel ? margem.margemBrl.toFixed(2) : "Indisponivel",
        margem.disponivel && margem.margemPct !== null ? `${margem.margemPct.toFixed(1)}%` : "N/A",
      ];
    });

    const csv = [headers, ...rows].map((row) => row.join(",")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `relatorio_financeiro_api_${dias}d.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 pb-10">
      {/* LINHA 01 — Cabeçalho com glow laranja */}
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
                <BarChart3 className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  Análise Financeira & API
                </h1>
                <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">
                  Dashboard consolidado de custos de infraestrutura e margem operacional por
                  cliente.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value as PeriodoKey)}
              aria-label="Selecionar período"
              className="h-10 rounded-lg border border-[#232732] bg-[#161820] px-3.5 text-xs font-semibold text-white focus:border-[#F97316] focus:outline-none"
            >
              <option value="7d">Últimos 7 dias</option>
              <option value="30d">Últimos 30 dias</option>
              <option value="mes_atual">Mês atual</option>
              <option value="90d">Últimos 90 dias</option>
              <option value="365d">Últimos 12 meses</option>
            </select>

            <button
              type="button"
              onClick={carregarDados}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-4 text-xs font-bold text-black shadow-lg shadow-[#F97316]/25 transition-colors hover:bg-[#FB923C] disabled:opacity-50"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              Atualizar
            </button>
          </div>
        </div>
      </div>

      {erro && (
        <div
          role="alert"
          className="flex gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
          <div>
            <p className="font-bold text-white">Não foi possível atualizar o consumo</p>
            <p className="mt-0.5">{erro}</p>
          </div>
        </div>
      )}

      {/* BLOCO — Status Financeiro Apify (Ao Vivo) */}
      <div className="rounded-2xl border border-[#F97316]/30 bg-gradient-to-r from-[#F97316]/10 via-[#12141A] to-[#12141A] p-5 shadow-xl">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316]">
              <Server className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Status Financeiro Apify (Ao Vivo)</h2>
              {loading ? (
                <p className="text-xs text-slate-400">Sincronizando saldos reais…</p>
              ) : leituraFinanceiraDisponivel ? (
                <p className="mt-0.5 text-xs text-slate-300">
                  Uso no ciclo (conta Apify):{" "}
                  <strong className="text-white">{usd(usoApify)}</strong> de {usd(limiteApify)} ·
                  Atribuído à plataforma:{" "}
                  <strong className="text-[#F97316]">
                    {usd(resumo?.attributed_apify_cost_usd ?? 0)}
                  </strong>
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-400">
                  Leitura financeira parcial/indisponível
                  {resumo?.apify_account.synced_at
                    ? ` · última consulta: ${new Date(resumo.apify_account.synced_at).toLocaleString("pt-BR")}`
                    : ""}
                </p>
              )}
            </div>
          </div>

          {leituraFinanceiraDisponivel && (
            <div className="w-full md:max-w-md space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span className={percentageApify > 80 ? "text-red-400" : "text-slate-300"}>
                  {percentageApify.toFixed(1).replace(".", ",")}% utilizado
                </span>
                <span className="text-slate-300">Disponível: {usd(saldoApify)}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#1E222A]">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-500",
                    percentageApify > 90
                      ? "bg-red-500"
                      : percentageApify > 75
                        ? "bg-amber-500"
                        : "bg-emerald-500",
                  )}
                  style={{ width: `${percentageApify}%` }}
                />
              </div>
              {limiteApify > creditosIncluidosApify + 0.01 && (
                <p className="text-right text-[10px] text-amber-300">
                  *Teto configurado permite excedente além dos créditos incluídos
                </p>
              )}
            </div>
          )}
        </div>
        {resumo?.apify_account.sync_error && (
          <p className="mt-3 inline-block rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
            Atenção: {resumo.apify_account.sync_error}
          </p>
        )}
      </div>

      {/* QUATRO INDICADORES SUPERIORES */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 01 - CUSTO DO PERÍODO */}
        <div className="flex items-center justify-between rounded-2xl border border-[#F97316]/30 bg-gradient-to-br from-[#F97316]/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              CUSTO DO PERÍODO
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {loading ? "…" : usd(custoPeriodo)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Livro-caixa dos últimos {dias} dias
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316]">
            <DollarSign className="h-5 w-5" />
          </span>
        </div>

        {/* Card 02 - ITENS COBRADOS PELA APIFY */}
        <div className="flex items-center justify-between rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              ITENS COBRADOS PELA APIFY
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {loading ? "…" : (resumo?.total_leads_crawled ?? 0).toLocaleString("pt-BR")}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Soma exata informada nos runs do período
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-purple-500/35 bg-purple-500/15 text-purple-300">
            <Zap className="h-5 w-5" />
          </span>
        </div>

        {/* Card 03 - RUNS REGISTRADOS */}
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              RUNS REGISTRADOS
            </p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-white tabular-nums">
              {loading ? "…" : (resumo?.total_requests ?? 0).toLocaleString("pt-BR")}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Quantidade de chamadas efetuadas</p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
            <Activity className="h-5 w-5" />
          </span>
        </div>

        {/* Card 04 - TOP CONSUMIDOR */}
        <div className="flex items-center justify-between rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-[#12141A] to-[#12141A] p-4 shadow-lg">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              TOP CONSUMIDOR
            </p>
            <p className="mt-1.5 truncate text-lg font-bold text-white">
              {loading ? "…" : maiorConsumidor?.user_name || "Nenhum no período"}
            </p>
            <p className="mt-1 text-xs font-semibold text-[#F97316] tabular-nums">
              {loading ? "…" : maiorConsumidor ? usd(maiorConsumidor.total_cost_usd) : "US$ 0,00"}
            </p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/15 text-sky-400">
            <Users className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* EVOLUÇÃO DO CONSUMO + ECONOMIA DA BASE PRÓPRIA */}
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        {/* Evolução do consumo (custo diário) */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <BarChart3 className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Evolução do consumo (custo diário)</h2>
              <p className="text-xs text-slate-400">
                Custo de infraestrutura nos últimos {dias} dias do período selecionado.
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-[#1E222A] bg-[#0E1015] p-3">
            {custoPeriodo === 0 ? (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={serieConsumo} margin={{ left: 0, right: 8, top: 10, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#1E222A" />
                    <XAxis
                      dataKey="rotulo"
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                      fontSize={10}
                    />
                    <YAxis
                      domain={[0, 1]}
                      tickFormatter={(v) => `US$ ${Number(v).toFixed(2).replace(".", ",")}`}
                      width={56}
                      tickLine={false}
                      axisLine={false}
                      stroke="#64748B"
                      fontSize={10}
                    />
                    <RechartsTooltip
                      formatter={(v: number) => usd(v)}
                      contentStyle={{
                        backgroundColor: "#12141A",
                        borderColor: "#232732",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#fff",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="custo_usd"
                      name="Custo diário"
                      stroke="#F97316"
                      strokeWidth={2}
                      fill="transparent"
                      dot={{ r: 2.5, fill: "#F97316" }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex h-52 flex-col items-center justify-center text-center px-4">
                <TrendingUp className="h-7 w-7 text-[#F97316]" />
                <p className="mt-2 text-sm font-bold text-white">
                  Custo consolidado no período: {usd(custoPeriodo)}
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-400">
                  O endpoint consolidado retorna o total do intervalo ({dias}d) sem série diária
                  granular; nenhuma curva artificial é desenhada.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Economia da base própria */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <Layers className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Economia da base própria</h2>
              <p className="text-xs text-slate-400">
                Leads inéditos reaproveitados antes da Apify e cobranças evitadas no período.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
                  <Database className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    BASE DISPONÍVEL
                  </p>
                  <p className="text-lg font-bold text-white tabular-nums">
                    {loading ? "…" : (economy?.catalog_total ?? 0).toLocaleString("pt-BR")}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">Empresas públicas catalogadas</p>
            </div>

            <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                  <Repeat2 className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    LEADS REAPROVEITADOS
                  </p>
                  <p className="text-lg font-bold text-white tabular-nums">
                    {loading ? "…" : (economy?.reused_leads ?? 0).toLocaleString("pt-BR")}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                {loading ? "Calculando…" : `${reusePercentage}% dos candidatos entregues`}
              </p>
            </div>

            <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-500/15 text-purple-300">
                  <Zap className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    RUNS EVITADOS
                  </p>
                  <p className="text-lg font-bold text-white tabular-nums">
                    {loading ? "…" : (economy?.paid_runs_avoided ?? 0).toLocaleString("pt-BR")}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Buscas sem cobrança · custo/lead: {usd(economy?.cost_per_new_lead_usd ?? 0)}
              </p>
            </div>

            <div className="rounded-xl border border-[#1E222A] bg-[#0E1015] p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F97316]/15 text-[#F97316]">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    REPETIDOS BLOQUEADOS
                  </p>
                  <p className="text-lg font-bold text-white tabular-nums">
                    {loading ? "…" : (economy?.duplicates_avoided ?? 0).toLocaleString("pt-BR")}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">Não voltaram para os clientes</p>
            </div>
          </div>
        </div>
      </div>

      {/* DISTRIBUIÇÃO POR PROVEDOR + TOP 5 CLIENTES */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Distribuição por Provedor */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <PieChartIcon className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Distribuição por Provedor</h2>
              <p className="text-xs text-slate-400">
                Uso de infraestrutura por provedor no período.
              </p>
            </div>
          </div>

          <div className="mt-4">
            {loading ? (
              <p className="py-12 text-center text-xs text-slate-400">Carregando…</p>
            ) : providerBreakdown.items.length > 0 ? (
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <div className="relative h-40 w-40 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={providerBreakdown.items}
                        dataKey="requests"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={68}
                        paddingAngle={3}
                        stroke="none"
                      >
                        {providerBreakdown.items.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold text-white tabular-nums">
                      {providerBreakdown.totalReqs}
                    </span>
                    <span className="text-[11px] text-slate-400">Execuções</span>
                  </div>
                </div>

                <div className="w-full flex-1 space-y-2 text-xs">
                  {providerBreakdown.items.map((item) => (
                    <div key={item.name} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate text-slate-300">{item.name}</span>
                      </div>
                      <span className="shrink-0 font-semibold text-white tabular-nums">
                        {usd(item.costUsd)}{" "}
                        <span className="font-normal text-slate-400">
                          ({item.pct.replace(".", ",")}%)
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full border-8 border-[#1E222A]">
                  <span className="text-xl font-bold text-white">0</span>
                  <span className="text-[10px] text-slate-400">Execuções</span>
                </div>
                <p className="mt-3 text-xs text-slate-400">Sem dados suficientes no período.</p>
              </div>
            )}
          </div>
        </div>

        {/* Top 5 Clientes (Custo US$) */}
        <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-5 shadow-xl">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <Trophy className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Top 5 Clientes (Custo US$)</h2>
              <p className="text-xs text-slate-400">
                Clientes com maior custo de infraestrutura no período.
              </p>
            </div>
          </div>

          <div className="mt-4">
            {loading ? (
              <p className="py-12 text-center text-xs text-slate-400">Carregando…</p>
            ) : top5Clients.length > 0 ? (
              <div className="space-y-2">
                {top5Clients.map((client, idx) => (
                  <div
                    key={client.user_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#1E222A] bg-[#0E1015] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F97316]/15 text-[11px] font-bold text-[#F97316]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{client.user_name}</p>
                        <p className="truncate text-[11px] text-slate-400">{client.user_email}</p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-bold text-white tabular-nums">
                        {usd(client.total_cost_usd)}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {client.sharePct.replace(".", ",")}% do total
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Layers className="h-8 w-8 text-slate-600" />
                <p className="mt-2 text-xs text-slate-400">Nenhum consumo registrado.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {(resumo?.unattributed_cost_usd ?? 0) > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <p className="font-bold text-amber-100">
            Consumo legado sem usuário identificado: {usd(resumo?.unattributed_cost_usd ?? 0)}
          </p>
          <p className="mt-1">
            A Apify confirmou esse custo, mas a execução antiga não gravou qual usuário iniciou a
            busca. O valor permanece separado para preservar o isolamento por organização.
          </p>
        </div>
      )}

      {/* RELATÓRIO DETALHADO POR CLIENTE */}
      <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-[#1E222A] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
              <Users className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Relatório Detalhado por Cliente</h2>
              <p className="text-xs text-slate-400">
                Visão completa de uso, chamadas, custos atribuídos e margem de contribuição (meta ≥
                40%).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-60">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar cliente, e-mail ou plano..."
                className="h-9 w-full rounded-lg border border-[#232732] bg-[#0B0C0E] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={exportarCSV}
              disabled={!topUsersFiltrados.length}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#232732] bg-[#161820] px-3.5 text-xs font-semibold text-slate-200 transition-colors hover:border-[#F97316]/40 hover:text-white disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Exportar CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left text-xs whitespace-nowrap">
            <thead>
              <tr className="border-b border-[#1E222A] bg-[#0E1015] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="w-10 px-4 py-3" />
                <th className="px-4 py-3">Cliente / Conta</th>
                <th className="px-4 py-3">Plano</th>
                <th className="px-4 py-3 text-center">Leads gerados / uso mensal</th>
                <th className="px-4 py-3 text-center">Runs API</th>
                <th className="px-4 py-3 text-center">Itens Apify cobrados</th>
                <th className="px-4 py-3 text-right">Custo Infra (BRL / USD)</th>
                <th className="px-4 py-3 text-right">Margem est. no período</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E222A]">
              {topUsersFiltrados.map((u) => {
                const receitaEfetiva = calcularReceitaEfetivaPeriodo({
                  monthlyRevenueBrl: u.monthly_revenue_brl,
                  periodoDias: dias,
                });
                const margem = calcularMargemContribuicao({
                  receitaEfetivaBrl: receitaEfetiva,
                  custoAtribuivelBrl: u.total_cost_brl,
                });
                const isExpanded = expandedUser === u.user_id;

                return (
                  <Fragment key={u.user_id}>
                    <tr
                      onClick={() => setExpandedUser(isExpanded ? null : u.user_id)}
                      className="cursor-pointer transition-colors hover:bg-[#161820]/70"
                    >
                      <td className="px-4 py-3.5 text-slate-400">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-[#F97316]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-500" />
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-white">{u.user_name}</p>
                          {margem.disponivel && margem.statusMeta === "abaixo_meta" && (
                            <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-400">
                              <AlertTriangle className="h-3 w-3" /> Abaixo da meta
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">{u.user_email}</p>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase",
                            PLAN_BADGES[u.plan.toLowerCase()] ?? PLAN_BADGES.starter,
                          )}
                        >
                          {u.plan}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-center">
                        <p className="font-bold text-white tabular-nums">
                          {u.leads_generated_period.toLocaleString("pt-BR")}{" "}
                          <span className="text-[10px] font-normal text-slate-400">
                            em {dias}d
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                          mês: {u.leads_used.toLocaleString("pt-BR")} /{" "}
                          {u.monthly_limit === null
                            ? "ilimitado"
                            : u.monthly_limit.toLocaleString("pt-BR")}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-center font-bold text-white tabular-nums">
                        {u.requests_count}
                      </td>

                      <td className="px-4 py-3.5 text-center font-semibold text-slate-200 tabular-nums">
                        {u.items_charged.toLocaleString("pt-BR")}
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <p className="font-bold text-white tabular-nums">{brl(u.total_cost_brl)}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {usd(u.total_cost_usd)}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        {margem.disponivel && margem.margemPct !== null ? (
                          <div>
                            <p
                              className={cn(
                                "font-bold tabular-nums",
                                margem.statusMeta === "acima_meta"
                                  ? "text-emerald-400"
                                  : margem.statusMeta === "proximo_limite"
                                    ? "text-amber-300"
                                    : "text-red-400",
                              )}
                            >
                              {brl(margem.margemBrl)}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {margem.margemPct.toFixed(0)}% · {margem.rotuloNota}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">Margem indisponível</span>
                        )}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-[#0E1015]">
                        <td colSpan={8} className="px-8 py-4">
                          <div className="rounded-xl border border-[#232732] bg-[#12141A] p-4 space-y-3">
                            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              <Activity className="h-3.5 w-3.5 text-[#F97316]" />
                              Detalhamento de Consumo por Provedor — {u.user_name}
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                              {u.services.length > 0 ? (
                                u.services.map((service) => {
                                  const serviceInfo = SERVICE_LABELS[service.service];
                                  return (
                                    <div
                                      key={service.service}
                                      className="rounded-lg border border-[#232732] bg-[#0E1015] p-3"
                                    >
                                      <p className="text-[11px] text-slate-400">
                                        {serviceInfo?.label ?? service.service}
                                      </p>
                                      <p className="mt-0.5 text-xs font-bold text-white">
                                        {service.requests_count.toLocaleString("pt-BR")} run(s) ·{" "}
                                        {service.quantity.toLocaleString("pt-BR")} un.
                                      </p>
                                      <p className="mt-0.5 text-[11px] font-semibold text-[#F97316]">
                                        {usd(service.cost_usd)} · {brl(service.cost_brl)}
                                      </p>
                                    </div>
                                  );
                                })
                              ) : (
                                <div className="rounded-lg border border-[#232732] bg-[#0E1015] p-3 text-xs text-slate-400 sm:col-span-2">
                                  Nenhum lançamento de API atribuído a este usuário no período.
                                </div>
                              )}

                              {receitaEfetiva > 0 && (
                                <div className="rounded-lg border border-[#232732] bg-[#0E1015] p-3">
                                  <p className="text-[11px] text-slate-400">
                                    Receita efetiva proporcional ({dias}d)
                                  </p>
                                  <p className="mt-0.5 text-xs font-bold text-white">
                                    {brl(receitaEfetiva)}
                                  </p>
                                  <p className="text-[10px] text-slate-400">
                                    Mensalidade ref.: {brl(u.monthly_revenue_brl)}
                                  </p>
                                  <p className="mt-0.5 text-[11px] font-semibold text-emerald-400">
                                    {margem.rotuloNota}
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}

              {topUsersFiltrados.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-xs text-slate-400">
                    Nenhum cliente encontrado no período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
