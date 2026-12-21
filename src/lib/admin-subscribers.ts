import type { Plano, UsuarioPlataforma } from "@/services/admin";

export type StatusAssinante = "ativo" | "trial" | "em_renovacao" | "cancelado" | "expirado" | "pendente";

export function resolverStatusAssinante(user: UsuarioPlataforma): StatusAssinante {
  const raw = (user.plan_status ?? "").toLowerCase().trim();
  if (raw === "cancelado" || raw === "canceled") return "cancelado";
  if (raw === "expirado" || raw === "expired") return "expirado";
  if (raw === "em_renovacao" || raw === "past_due") return "em_renovacao";
  if (raw === "trial" || raw === "trialing") return "trial";
  if (user.acesso_liberado) return "ativo";
  return "pendente";
}

export function calcularMetricasAssinantes(
  usuarios: UsuarioPlataforma[],
  planos: Plano[],
) {
  const assinantesAtivos = usuarios.filter((u) => u.acesso_liberado && !u.is_super_admin);

  let capacidadeLeads = 0;
  let planosIlimitados = 0;
  const planosDistintos = new Set<string>();
  const porPlano: Record<string, number> = {};
  const orgsContadasMrr = new Set<string>();
  let mrrTotal = 0;
  let temDadosFinanceiros = false;

  for (const a of assinantesAtivos) {
    const plano = planos.find((p) => p.id === a.plano_id);
    const limitLeads = a.leads_override !== null ? a.leads_override : (plano?.limite_leads ?? null);
    if (limitLeads === null) {
      planosIlimitados++;
    } else {
      capacidadeLeads += limitLeads;
    }

    const planoNome = a.plano_nome || a.plan || "Sem Plano";
    planosDistintos.add(planoNome);
    porPlano[planoNome] = (porPlano[planoNome] || 0) + 1;

    // MRR: evita contagem duplicada por org e exclui contas em trial/teste
    const orgKey = a.org_id || a.id;
    const status = resolverStatusAssinante(a);
    if (!orgsContadasMrr.has(orgKey) && status !== "trial" && plano && plano.preco > 0) {
      orgsContadasMrr.add(orgKey);
      temDadosFinanceiros = true;
      mrrTotal += plano.periodo === "anual" ? plano.preco / 12 : plano.preco;
    }
  }

  const planosMaisUtilizados = Object.entries(porPlano)
    .map(([nome, quantidade]) => ({
      nome,
      quantidade,
      percentual:
        assinantesAtivos.length > 0
          ? Number(((quantidade / assinantesAtivos.length) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.quantidade - a.quantidade);

  return {
    assinantesAtivos,
    capacidadeLeads,
    planosIlimitados,
    planosEmUso: planosDistintos.size,
    mrrTotal,
    temDadosFinanceiros,
    planosMaisUtilizados,
  };
}

export function calcularSerieEvolucao14d(
  assinantesAtivos: UsuarioPlataforma[],
  referencia: Date = new Date(),
): { data: string; rotulo: string; quantidade: number }[] {
  const dias: { data: string; rotulo: string; quantidade: number }[] = [];
  const base = new Date(referencia);
  base.setHours(0, 0, 0, 0);

  for (let i = 13; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    const rotulo = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;

    // Acumulado real de assinantes ativos criados até aquela data
    const endOfDay = new Date(d);
    endOfDay.setHours(23, 59, 59, 999);
    const quantidade = assinantesAtivos.filter((u) => {
      const created = new Date(u.created_at);
      return !Number.isNaN(created.getTime()) && created <= endOfDay;
    }).length;

    dias.push({ data: iso, rotulo, quantidade });
  }

  return dias;
}

export function calcularDistribuicaoStatus(usuarios: UsuarioPlataforma[]) {
  const base = usuarios.filter((u) => !u.is_super_admin);
  let ativos = 0;
  let emRenovacao = 0;
  let cancelados = 0;

  for (const u of base) {
    const st = resolverStatusAssinante(u);
    if (st === "ativo") ativos++;
    else if (st === "em_renovacao" || st === "trial") emRenovacao++;
    else cancelados++;
  }

  const total = base.length;
  const pct = (n: number) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);

  return {
    total,
    itens: [
      { key: "ativos", label: "Ativos", value: ativos, pct: pct(ativos), color: "#22C55E" },
      {
        key: "renovacao",
        label: "Em renovação / Trial",
        value: emRenovacao,
        pct: pct(emRenovacao),
        color: "#F59E0B",
      },
      {
        key: "cancelados",
        label: "Cancelados / Pendentes",
        value: cancelados,
        pct: pct(cancelados),
        color: "#EF4444",
      },
    ],
  };
}
