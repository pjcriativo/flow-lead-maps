// Leads da prospecção: origem, autorização, estado atual e histórico de cada um.
import { Fragment, useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ESTADOS_LEAD, type EstadoLead } from "@/lib/prospeccao";
import {
  listarLeadsDaProspeccao,
  registrarAutorizacao,
  type LeadDaProspeccao,
} from "@/services/prospeccao";
import { BOTAO, BOTAO_NEUTRO, CAMPO, PAINEL, Pagina, ROTULO, mensagemDe } from "./base";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function EstadoLeadsView() {
  const [leads, setLeads] = useState<LeadDaProspeccao[] | null>(null);
  const [captadosHoje, setCaptadosHoje] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<EstadoLead | "todos">("todos");
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const resposta = await listarLeadsDaProspeccao();
      setLeads(resposta.leads);
      setCaptadosHoje(resposta.captadosHoje ?? null);
    } catch (e) {
      setLeads([]);
      toast.error(mensagemDe(e));
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const visiveis = (leads ?? []).filter((l) => filtro === "todos" || l.estado === filtro);
  const contagem = (e: EstadoLead) => (leads ?? []).filter((l) => l.estado === e).length;

  return (
    <Pagina
      titulo="Estado dos leads"
      descricao="Cada contato da prospecção tem um estado só. Estar no Maps não é autorização: registre uma a uma, com a origem."
    >
      {!leads ? (
        <Loader2 className="h-5 w-5 animate-spin text-home-orange" />
      ) : (
        <>
          <p className="text-xs text-home-muted">
            {captadosHoje !== null && (
              <>
                Captados hoje: <strong className="text-white">{captadosHoje}</strong> ·{" "}
              </>
            )}
            na prospecção (todos os dias): <strong className="text-white">{leads.length}</strong>
          </p>
          <div className="flex flex-wrap gap-2">
            {(["todos", ...Object.keys(ESTADOS_LEAD)] as (EstadoLead | "todos")[])
              .filter((e) => e === "todos" || contagem(e) > 0)
              .map((e) => (
                <button
                  key={e}
                  type="button"
                  aria-pressed={filtro === e}
                  className={`${BOTAO_NEUTRO} ${filtro === e ? "border-home-orange" : ""}`}
                  onClick={() => setFiltro(e)}
                >
                  {e === "todos"
                    ? `Todos (${leads.length})`
                    : `${ESTADOS_LEAD[e]} (${contagem(e)})`}
                </button>
              ))}
          </div>
          <section className={`${PAINEL} overflow-x-auto`}>
            {!visiveis.length ? (
              <p className="text-xs text-home-muted">
                Nenhum lead da prospecção ainda. Eles aparecem quando a semana ativada buscar o
                primeiro dia.
              </p>
            ) : (
              <table className="w-full text-left text-xs text-white">
                <thead className="text-[10px] uppercase text-home-muted">
                  <tr>
                    {["Empresa", "Origem", "Autorização", "Estado", ""].map((c) => (
                      <th key={c} className="pb-2 pr-3 font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visiveis.slice(0, 300).map((l) => (
                    <Fragment key={l.id}>
                      <tr className="border-t border-white/5">
                        <td className="py-2 pr-3">
                          {l.empresa}
                          <span className="block text-[10px] text-home-muted">
                            {[l.cidade, l.temNumero ? `final ${l.telefoneFinal}` : "sem telefone"]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </td>
                        <td className="py-2 pr-3">{l.origem}</td>
                        <td className="py-2 pr-3">
                          {l.estado === "descadastrado" ? (
                            <span className="text-home-orange">Revogada (descadastrado)</span>
                          ) : l.autorizacao ? (
                            <span title={l.autorizacao.finalidade ?? undefined}>
                              {l.autorizacao.origem}
                            </span>
                          ) : (
                            <span className="text-home-muted">Sem registro</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 font-semibold text-home-orange">
                          {ESTADOS_LEAD[l.estado]}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            className={BOTAO_NEUTRO}
                            aria-expanded={aberto === l.id}
                            onClick={() => setAberto(aberto === l.id ? null : l.id)}
                          >
                            Ver
                          </button>
                        </td>
                      </tr>
                      {aberto === l.id && (
                        <tr>
                          <td colSpan={5} className="pb-4">
                            <ul className="space-y-1 text-[11px] text-home-muted">
                              {l.historico.map((h) => (
                                <li key={`${h.em}-${h.estado}`}>
                                  {quando(h.em)} · {ESTADOS_LEAD[h.estado]} · {h.motivo} · por{" "}
                                  {h.comando}
                                </li>
                              ))}
                            </ul>
                            {!l.autorizacao && l.temNumero && l.estado !== "descadastrado" && (
                              <Autorizar leadId={l.id} onFeito={carregar} />
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </Pagina>
  );
}

function Autorizar({ leadId, onFeito }: { leadId: string; onFeito: () => Promise<void> }) {
  const [origem, setOrigem] = useState("");
  const [finalidade, setFinalidade] = useState("prospeccao_comercial");
  const [ocupado, setOcupado] = useState(false);
  return (
    <form
      className="mt-3 grid max-w-2xl items-end gap-2 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        setOcupado(true);
        try {
          await registrarAutorizacao(leadId, origem, finalidade);
          toast.success("Autorização registrada.");
          await onFeito();
        } catch (erro) {
          toast.error(mensagemDe(erro));
        } finally {
          setOcupado(false);
        }
      }}
    >
      <label className={ROTULO}>
        Como a pessoa autorizou
        <input
          className={CAMPO}
          required
          value={origem}
          placeholder="Ex: pediu contato pelo site"
          onChange={(e) => setOrigem(e.target.value)}
        />
      </label>
      <label className={ROTULO}>
        Finalidade
        <input
          className={CAMPO}
          required
          value={finalidade}
          onChange={(e) => setFinalidade(e.target.value)}
        />
      </label>
      <button type="submit" className={BOTAO} disabled={ocupado}>
        Registrar
      </button>
    </form>
  );
}
