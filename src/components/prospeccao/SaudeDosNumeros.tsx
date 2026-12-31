// Saúde e ritmo de cada número, com dados reais do dia. Celular de alerta aparece à parte.
import type { EstadoChip } from "@/lib/prospeccao";
import type { SaudeChip } from "@/services/prospeccao";
import { PAINEL } from "./base";

const ESTADOS: Record<EstadoChip, { rotulo: string; classe: string }> = {
  aquecendo: { rotulo: "Aquecendo", classe: "border-amber-500/30 bg-amber-500/15 text-amber-300" },
  saudavel: {
    rotulo: "Saudável",
    classe: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  },
  em_pausa: { rotulo: "Em pausa", classe: "border-white/15 bg-white/5 text-white/80" },
  em_risco: { rotulo: "Em risco", classe: "border-rose-500/30 bg-rose-500/15 text-rose-300" },
  fora: { rotulo: "Fora do rodízio", classe: "border-white/10 bg-white/5 text-home-muted" },
};

export function SaudeDosNumeros({ chips, alertas }: { chips: SaudeChip[]; alertas: string[] }) {
  return (
    <section className={PAINEL}>
      <h2 className="text-sm font-bold text-white">Saúde dos números hoje</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-150 text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-home-muted">
            <tr>
              <th className="pb-2">Número</th>
              <th className="pb-2">Estado</th>
              <th className="pb-2">Abordagens / teto</th>
              <th className="pb-2">Entregues</th>
              <th className="pb-2">Respostas</th>
              <th className="pb-2">Pediram para parar</th>
              <th className="pb-2">Erros</th>
            </tr>
          </thead>
          <tbody className="text-white/90">
            {chips.map((c) => (
              <tr key={c.id} className="border-t border-white/5">
                <td className="py-2">
                  Final {c.final || "sem número"}
                  <span className="ml-2 text-[10px] text-home-muted">ID {c.id.slice(0, 4)}</span>
                </td>
                <td className="py-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ESTADOS[c.estado].classe}`}
                  >
                    {ESTADOS[c.estado].rotulo}
                  </span>
                </td>
                <td className="py-2">
                  {c.estado === "fora" ? "não usa" : `${c.abordagens} / ${c.teto}`}
                </td>
                <td className="py-2">{c.entregues}</td>
                <td className="py-2">{c.respostas}</td>
                <td className="py-2">{c.pedidosParaParar}</td>
                <td className="py-2">{c.erros}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!chips.length && <p className="mt-2 text-xs text-home-muted">Nenhum número conectado.</p>}
      <p className="mt-3 text-[11px] text-home-muted">
        Celular de alerta do vendedor:{" "}
        {alertas.length ? alertas.map((a) => `final ${a}`).join(", ") : "nenhum cadastrado"}. O aviso
        leva o link para abrir a conversa no sistema. O telefone do lead não vai no aviso.
      </p>
    </section>
  );
}
