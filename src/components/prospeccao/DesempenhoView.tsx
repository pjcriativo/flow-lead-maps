// Desempenho da prospecção: dia, semana e mês, por nicho, serviço, cidade e vendedor.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AMOSTRA_MINIMA, type Grupo } from "@/lib/prospeccao";
import { carregarRelatorio, type Relatorio } from "@/services/prospeccao";
import { BOTAO_NEUTRO, PAINEL, Pagina, irPara, mensagemDe } from "./base";

const COLUNAS: [keyof Grupo, string][] = [
  ["captados", "Captados"],
  ["abordados", "Abordados"],
  ["responderam", "Responderam"],
  ["qualificados", "Qualificados"],
  ["reunioes", "Reuniões"],
  ["descadastros", "Pediram para parar"],
];

const data = (d: string) => d.split("-").reverse().join("/");

export function DesempenhoView() {
  const [dias, setDias] = useState(7);
  const [rel, setRel] = useState<Relatorio | null>(null);

  useEffect(() => {
    setRel(null);
    carregarRelatorio(dias)
      .then(setRel)
      .catch((e) => toast.error(mensagemDe(e)));
  }, [dias]);

  const tabela = (titulo: string, grupos: Grupo[], nome: (n: string) => string = (n) => n) => (
    <section className={`${PAINEL} overflow-x-auto`}>
      <h2 className="mb-2 text-sm font-bold text-white">{titulo}</h2>
      {!grupos.length ? (
        <p className="text-xs text-home-muted">Sem dados no período.</p>
      ) : (
        <table className="w-full text-left text-xs text-white">
          <thead className="text-[10px] uppercase text-home-muted">
            <tr>
              <th className="pb-2 pr-3 font-semibold" />
              {COLUNAS.map(([, r]) => (
                <th key={r} className="pb-2 pr-3 font-semibold">
                  {r}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => (
              <tr key={g.nome} className="border-t border-white/5">
                <td className="py-2 pr-3 font-semibold">{nome(g.nome)}</td>
                {COLUNAS.map(([c]) => (
                  <td key={c} className="py-2 pr-3">
                    {g[c]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );

  return (
    <Pagina
      titulo="Desempenho"
      descricao="O que a prospecção trouxe, pela data em que cada lead foi captado."
      acoes={[
        [1, "Hoje"],
        [7, "7 dias"],
        [30, "30 dias"],
      ].map(([n, r]) => (
        <button
          key={n}
          type="button"
          aria-pressed={dias === n}
          className={`${BOTAO_NEUTRO} ${dias === n ? "border-home-orange" : ""}`}
          onClick={() => setDias(n as number)}
        >
          {r}
        </button>
      ))}
    >
      {!rel ? (
        <Loader2 className="h-5 w-5 animate-spin text-home-orange" />
      ) : (
        <>
          <section className={PAINEL}>
            <h2 className="text-sm font-bold text-white">Sugestão para a semana</h2>
            {rel.sugestoes.nichos.length ? (
              <ul className="mt-2 space-y-1 text-xs text-white">
                {rel.sugestoes.nichos.map((n) => (
                  <li key={n.nicho}>
                    {n.nicho}: {n.taxaResposta}% de resposta, {n.reunioes} reunião(ões)
                  </li>
                ))}
                {rel.sugestoes.melhorHora !== null && (
                  <li className="text-home-orange">
                    Melhor horário de envio até aqui: {rel.sugestoes.melhorHora}h.
                  </li>
                )}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-home-muted">
                Ainda não há base para sugerir: é preciso pelo menos {AMOSTRA_MINIMA} abordagens em
                um nicho.
              </p>
            )}
            <button
              type="button"
              className={`${BOTAO_NEUTRO} mt-3`}
              onClick={() => irPara("semana")}
            >
              Abrir Minha semana
            </button>
          </section>
          {tabela("Por dia", rel.porDia, data)}
          {tabela("Por nicho", rel.porNicho)}
          {tabela("Por serviço", rel.porServico)}
          {tabela("Por cidade", rel.porCidade)}
          {tabela("Por vendedor", rel.porVendedor)}
        </>
      )}
    </Pagina>
  );
}
