// Serviços: o que a empresa vende. O serviço escolhido no dia manda na busca, no filtro, no score,
// na mensagem e na qualificação. Redesign só aparece em serviço de site ou landing page.
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { listarServicos, salvarServico, type ServicoDaConta } from "@/services/prospeccao";
import { BOTAO, BOTAO_NEUTRO, CAMPO, PAINEL, Pagina, ROTULO, irPara, mensagemDe } from "./base";

type Rascunho = Omit<ServicoDaConta, "id"> & { id?: string };

const NOVO: Rascunho = {
  nome: "",
  paraQuem: "",
  problema: "",
  entrega: "",
  precoModo: "nao_mencionar",
  precoTexto: "",
  provas: "",
  nichos: [],
  ehSite: false,
  ativo: true,
};

export function ServicosView() {
  const [servicos, setServicos] = useState<ServicoDaConta[] | null>(null);
  const [edicao, setEdicao] = useState<Rascunho | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [falhou, setFalhou] = useState(false);

  const carregar = useCallback(() => {
    setFalhou(false);
    listarServicos()
      .then(setServicos)
      .catch((e) => {
        setServicos([]);
        setFalhou(true);
        toast.error(mensagemDe(e));
      });
  }, []);
  useEffect(carregar, [carregar]);

  const mudar = <K extends keyof Rascunho>(chave: K, valor: Rascunho[K]) =>
    setEdicao((r) => (r ? { ...r, [chave]: valor } : r));

  const salvar = async () => {
    if (!edicao?.nome.trim()) return toast.error("Dê um nome ao serviço.");
    setSalvando(true);
    try {
      await salvarServico(edicao);
      toast.success("Serviço salvo.");
      setEdicao(null);
      setServicos(null); // recarrega sem mostrar a lista antiga (ou "nenhum") no meio
      carregar();
    } catch (e) {
      toast.error(mensagemDe(e));
    } finally {
      setSalvando(false);
    }
  };

  const texto = (
    chave: "nome" | "paraQuem" | "problema" | "entrega",
    rotulo: string,
    ex: string,
  ) => (
    <label className={ROTULO}>
      {rotulo}
      <input
        className={CAMPO}
        maxLength={chave === "nome" ? 120 : 400}
        placeholder={`Ex: ${ex}`}
        value={edicao?.[chave] ?? ""}
        onChange={(e) => mudar(chave, e.target.value)}
      />
    </label>
  );

  return (
    <Pagina
      titulo="Serviços"
      descricao="O que você vende. Ao montar a semana, o serviço do dia define a busca, o score, a mensagem e o que o agente pode falar."
      acoes={
        <button type="button" className={BOTAO} onClick={() => setEdicao({ ...NOVO })}>
          <Plus className="h-4 w-4" /> Novo serviço
        </button>
      }
    >
      {edicao && (
        <section className={`${PAINEL} grid gap-3 sm:grid-cols-2`}>
          {texto("nome", "Nome do serviço", "Site com agendamento")}
          {texto("paraQuem", "Para quem serve", "Clínicas")}
          {texto(
            "problema",
            "Problema que resolve",
            "Paciente não consegue marcar fora do horário",
          )}
          {texto("entrega", "O que entrega", "Site com agenda on-line em 20 dias")}
          <label className={ROTULO}>
            Preço
            <select
              className={CAMPO}
              value={edicao.precoModo}
              onChange={(e) => mudar("precoModo", e.target.value as Rascunho["precoModo"])}
            >
              <option value="nao_mencionar">Não mencionar preço</option>
              <option value="preco">Preço fixo</option>
              <option value="faixa">Faixa de preço</option>
            </select>
          </label>
          <label className={ROTULO}>
            Valor cadastrado
            <input
              className={CAMPO}
              disabled={edicao.precoModo === "nao_mencionar"}
              placeholder={
                edicao.precoModo === "faixa" ? "Ex: de R$ 1.500 a R$ 3.000" : "Ex: R$ 2.000"
              }
              value={edicao.precoTexto}
              onChange={(e) => mudar("precoTexto", e.target.value)}
            />
          </label>
          <label className={`${ROTULO} sm:col-span-2`}>
            Provas e diferenciais
            <textarea
              className={CAMPO}
              rows={2}
              maxLength={800}
              value={edicao.provas}
              onChange={(e) => mudar("provas", e.target.value)}
            />
          </label>
          <label className={`${ROTULO} sm:col-span-2`}>
            Nichos sugeridos (separados por vírgula)
            <input
              className={CAMPO}
              placeholder="Ex: Dentista, Clínica de estética"
              value={edicao.nichos.join(", ")}
              onChange={(e) =>
                mudar(
                  "nichos",
                  e.target.value.split(",").map((n) => n.replace(/^\s+/, "")),
                )
              }
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-white">
            <input
              type="checkbox"
              checked={edicao.ehSite}
              onChange={(e) => mudar("ehSite", e.target.checked)}
            />
            É site ou landing page (prioriza quem não tem site)
          </label>
          <label className="flex items-center gap-2 text-xs text-white">
            <input
              type="checkbox"
              checked={edicao.ativo}
              onChange={(e) => mudar("ativo", e.target.checked)}
            />
            Serviço ativo
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className={BOTAO} disabled={salvando} onClick={salvar}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar serviço
            </button>
            <button type="button" className={BOTAO_NEUTRO} onClick={() => setEdicao(null)}>
              Cancelar
            </button>
          </div>
        </section>
      )}

      {servicos === null ? (
        <p className="text-xs text-home-muted">Carregando...</p>
      ) : servicos.length === 0 && !edicao ? (
        <section className={PAINEL}>
          <p className="text-xs text-home-muted">
            {falhou
              ? "Não foi possível carregar os serviços. Recarregue a página."
              : "Nenhum serviço cadastrado. Cadastre o primeiro para montar a semana."}
          </p>
        </section>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {servicos.map((s) => (
            <article key={s.id} className={PAINEL}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold text-white">{s.nome}</h2>
                {!s.ativo && <span className="text-[10px] text-home-muted">Inativo</span>}
              </div>
              <p className="mt-1 text-[11px] text-home-muted">{s.paraQuem || "Sem público"}</p>
              <p className="mt-2 text-xs text-white/80">{s.problema}</p>
              <p className="mt-2 text-[11px] font-semibold text-home-orange">
                {s.precoModo === "nao_mencionar" ? "Não mencionar preço" : s.precoTexto}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BOTAO_NEUTRO} onClick={() => setEdicao({ ...s })}>
                  Editar
                </button>
                {s.ehSite && (
                  <button type="button" className={BOTAO_NEUTRO} onClick={() => irPara("redesign")}>
                    Redesign de site
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </Pagina>
  );
}
