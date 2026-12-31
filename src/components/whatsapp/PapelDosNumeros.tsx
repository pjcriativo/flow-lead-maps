// O mesmo quadro no Painel, em Campanhas e em Números: papel de cada número e disparos de hoje,
// vindos de uma única fonte (o painel da prospecção).
import { useEffect, useState } from "react";
import { papelDoNumero, resumoDoRodizio, type NumeroDoRodizio } from "@/lib/wa-visao";
import { carregarPainel } from "@/services/prospeccao";
import { listarChips } from "@/services/whatsapp";

type Linha = NumeroDoRodizio & { id: string; abordagens: number; entregues: number };

export function PapelDosNumeros() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    Promise.all([carregarPainel(), listarChips()])
      .then(([painel, chips]) => {
        const teste = painel.config?.modoTeste ?? [];
        setLinhas(
          chips.map((chip) => {
            const saude = painel.chips.find((c) => c.id === chip.id);
            const final = String(chip.numero ?? "").slice(-4);
            return {
              id: chip.id,
              final: final || "sem número",
              funcao: chip.funcao,
              conectado: chip.status === "conectado",
              naProspeccao: Boolean(saude && saude.estado !== "fora"),
              clienteDeTeste: teste.includes(final),
              abordagens: saude?.abordagens ?? 0,
              entregues: saude?.entregues ?? 0,
            };
          }),
        );
      })
      .catch(() => setErro(true));
  }, []);

  return (
    <section className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-4 text-xs">
      <h2 className="text-sm font-bold text-white">Rodízio dos números</h2>
      {erro ? (
        <p className="mt-2 text-home-orange">Não foi possível carregar o rodízio agora.</p>
      ) : !linhas ? (
        <p className="mt-2 text-home-muted">Carregando…</p>
      ) : (
        <>
          <p className="mt-1 text-home-muted">{resumoDoRodizio(linhas)}</p>
          <ul className="mt-2 divide-y divide-white/5">
            {linhas.map((n) => (
              <li key={n.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span className="text-white">
                  <strong>Final {n.final}</strong> · {papelDoNumero(n)}
                </span>
                <span className="text-home-muted">
                  Disparos hoje: {n.abordagens} · entregues: {n.entregues}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-home-muted">
            Disparos hoje (horário de Brasília): mensagens enviadas pela prospecção e por campanhas.
            Respostas dentro da conversa não contam.
          </p>
        </>
      )}
    </section>
  );
}
