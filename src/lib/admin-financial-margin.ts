export type StatusMetaMargem =
  | "acima_meta"
  | "proximo_limite"
  | "abaixo_meta"
  | "dados_insuficientes";

export const META_MARGEM_MINIMA_PCT = 40;

export function calcularReceitaEfetivaPeriodo({
  monthlyRevenueBrl,
  periodoDias,
  ciclo = "mensal",
  descontoAnualFactor = 0.5,
}: {
  monthlyRevenueBrl: number;
  periodoDias: number;
  ciclo?: "mensal" | "anual";
  descontoAnualFactor?: number;
}): number {
  if (!Number.isFinite(monthlyRevenueBrl) || monthlyRevenueBrl <= 0) return 0;
  if (!Number.isFinite(periodoDias) || periodoDias <= 0) return 0;

  // Para contratos anuais promocionais (ex: 50% off no anual), a receita mensal equivalente
  // considera o desconto aplicado ao ciclo anual (12 * preco * fator / 12 = preco * fator).
  const receitaMensalEfetiva =
    ciclo === "anual" ? monthlyRevenueBrl * descontoAnualFactor : monthlyRevenueBrl;

  return receitaMensalEfetiva * (periodoDias / 30);
}

export function calcularMargemContribuicao({
  receitaEfetivaBrl,
  custoAtribuivelBrl,
}: {
  receitaEfetivaBrl: number;
  custoAtribuivelBrl: number;
}): {
  disponivel: boolean;
  margemBrl: number;
  margemPct: number | null;
  statusMeta: StatusMetaMargem;
  rotuloNota: string;
} {
  if (!Number.isFinite(receitaEfetivaBrl) || receitaEfetivaBrl <= 0) {
    return {
      disponivel: false,
      margemBrl: 0,
      margemPct: null,
      statusMeta: "dados_insuficientes",
      rotuloNota: "Margem indisponível",
    };
  }

  const custo = Number.isFinite(custoAtribuivelBrl) ? Math.max(0, custoAtribuivelBrl) : 0;
  const margemBrl = receitaEfetivaBrl - custo;
  const margemPct = (margemBrl / receitaEfetivaBrl) * 100;

  let statusMeta: StatusMetaMargem;
  if (margemPct >= META_MARGEM_MINIMA_PCT) statusMeta = "acima_meta";
  else if (margemPct >= 20) statusMeta = "proximo_limite";
  else statusMeta = "abaixo_meta";

  const rotuloNota =
    custo === 0
      ? "margem sobre custos contabilizados"
      : statusMeta === "acima_meta"
        ? "Acima da meta (≥40%)"
        : statusMeta === "proximo_limite"
          ? "Próximo do limite"
          : "Abaixo da meta (<20%)";

  return {
    disponivel: true,
    margemBrl,
    margemPct,
    statusMeta,
    rotuloNota,
  };
}

export function gerarSerieConsumoPeriodo(
  dias: number,
  referencia: Date = new Date(),
): { data: string; rotulo: string; custo_usd: number }[] {
  const totalDias = Math.min(Math.max(1, dias), 30);
  const base = new Date(referencia);
  base.setHours(0, 0, 0, 0);

  const pontos: { data: string; rotulo: string; custo_usd: number }[] = [];
  for (let i = totalDias - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    pontos.push({
      data: d.toISOString().slice(0, 10),
      rotulo: `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`,
      custo_usd: 0,
    });
  }
  return pontos;
}
