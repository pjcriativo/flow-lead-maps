// Treinamento do agente: a conta edita a CÓPIA dela do modelo. Campos simples compõem o system
// prompt; quem quiser abre o prompt completo e edita em texto livre. Nada muda sem salvar.
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, RotateCcw, Save, X } from "lucide-react";
import { toast } from "sonner";
import {
  MAX_PERGUNTAS_TREINAMENTO,
  MAX_PROMPT,
  promptDoTreinamento,
  SEM_PRECOS,
  type TreinamentoCampos,
} from "@/lib/wa-agentes";
import {
  modeloBase,
  restaurarPadrao,
  salvarTreinamento,
  type AgenteDaConta,
} from "@/services/agentes-conta";
import { listarScripts, type WaScript } from "@/services/whatsapp";

const TONS: { valor: TreinamentoCampos["tom"]; rotulo: string }[] = [
  { valor: "consultivo", rotulo: "Consultivo" },
  { valor: "amigavel", rotulo: "Amigável" },
  { valor: "direto", rotulo: "Direto" },
  { valor: "executivo", rotulo: "Executivo" },
];

const entrada =
  "mt-1 w-full rounded-xl border border-white/10 bg-[#161c28] px-3 py-2 text-xs font-normal text-white focus:border-home-orange/60 focus:outline-none";

export function WaTreinamentoAgente({
  agente,
  onClose,
  onSalvo,
}: {
  agente: AgenteDaConta;
  onClose: () => void;
  onSalvo: (novo: AgenteDaConta) => void;
}) {
  const base = modeloBase(agente.baseId);
  const [atual, setAtual] = useState(agente);
  const [campos, setCampos] = useState<TreinamentoCampos>(agente.campos);
  const [promptLivre, setPromptLivre] = useState(agente.promptLivre);
  const [promptTexto, setPromptTexto] = useState(agente.prompt);
  const [ocupado, setOcupado] = useState<"salvar" | "restaurar" | null>(null);
  const [confirmacao, setConfirmacao] = useState<string | null>(null);
  const [roteiros, setRoteiros] = useState<WaScript[]>([]);
  useEffect(() => {
    listarScripts()
      .then((l) => setRoteiros(l.filter((r) => r.mensagem?.trim())))
      .catch(() => toast.error("Não foi possível carregar os seus roteiros."));
  }, []);

  const promptDosCampos = useMemo(
    () => (base ? promptDoTreinamento(base, campos) : agente.prompt),
    [base, campos, agente.prompt],
  );
  // Prompt livre antigo não pode negar preços que estão preenchidos no campo.
  const promptFinal = promptLivre
    ? campos.servicosPrecos.trim()
      ? promptTexto.replace(
          SEM_PRECOS,
          `Serviços e preços cadastrados (única fonte de valores):\n${campos.servicosPrecos.trim()}`,
        )
      : promptTexto
    : promptDosCampos;
  const alterado =
    promptFinal !== atual.prompt || JSON.stringify(campos) !== JSON.stringify(atual.campos);

  if (!base) return null;

  const mudar = <K extends keyof TreinamentoCampos>(k: K, v: TreinamentoCampos[K]) => {
    setConfirmacao(null);
    setCampos((c) => ({ ...c, [k]: v }));
  };

  const salvar = async () => {
    setOcupado("salvar");
    try {
      const novo = await salvarTreinamento(atual, { campos, prompt: promptFinal, promptLivre });
      setAtual(novo);
      setPromptTexto(novo.prompt);
      const msg = `Treinamento salvo (versão ${novo.versao}). Vale a partir das próximas respostas; conversas antigas não mudam.`;
      setConfirmacao(msg);
      toast.success(msg);
      onSalvo(novo);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o treinamento.");
    } finally {
      setOcupado(null);
    }
  };

  const [pedindoRestaurar, setPedindoRestaurar] = useState(false);
  const restaurar = async () => {
    setPedindoRestaurar(false);
    setConfirmacao(null);
    setOcupado("restaurar");
    try {
      const novo = await restaurarPadrao(atual);
      setAtual(novo);
      setCampos(novo.campos);
      setPromptLivre(false);
      setPromptTexto(novo.prompt);
      const msg = `Padrão do modelo restaurado (versão ${novo.versao}).`;
      setConfirmacao(msg);
      toast.success(msg);
      onSalvo(novo);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível restaurar o padrão.");
    } finally {
      setOcupado(null);
    }
  };

  const perguntas = [...campos.perguntas];
  while (perguntas.length < MAX_PERGUNTAS_TREINAMENTO) perguntas.push("");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Treinamento: ${atual.nome}`}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/10 bg-[#0d111a] p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Treinamento: {atual.nome}</h3>
            <p className="mt-0.5 text-[11px] text-home-muted">
              Esta é a cópia da sua conta (versão {atual.versao}). Editar aqui não altera o modelo
              da Flow Genius nem o agente de outras contas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="cursor-pointer text-home-muted hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-white/90">
            Quem atende
            <input
              className={entrada}
              maxLength={80}
              value={campos.nomeAgente}
              placeholder="Ex: Ana"
              onChange={(e) => mudar("nomeAgente", e.target.value)}
            />
          </label>
          <label className="block text-xs font-semibold text-white/90">
            Empresa
            <input
              className={entrada}
              maxLength={80}
              value={campos.minhaEmpresa}
              placeholder="Ex: Studio Norte"
              onChange={(e) => mudar("minhaEmpresa", e.target.value)}
            />
          </label>
          <label className="block text-xs font-semibold text-white/90 sm:col-span-2">
            Oferta
            <input
              className={entrada}
              maxLength={160}
              value={campos.oferta}
              placeholder="Ex: sites para clínicas"
              onChange={(e) => mudar("oferta", e.target.value)}
            />
          </label>
          <label className="block text-xs font-semibold text-white/90 sm:col-span-2">
            Serviços e preços cadastrados
            <textarea
              className={entrada}
              rows={4}
              maxLength={3000}
              value={campos.servicosPrecos}
              placeholder={
                "Escreva aqui um serviço e o preço por linha. Vazio = o agente não cita valores."
              }
              onChange={(e) => mudar("servicosPrecos", e.target.value)}
            />
            <span className="mt-1 block text-[11px] font-normal text-home-muted">
              O agente só cita valores escritos aqui. Quem pede preço continua indo em silêncio para
              o vendedor.
            </span>
          </label>
          <div className="text-xs font-semibold text-white/90 sm:col-span-2">
            <label className="block">
              Usar um roteiro de Meus roteiros
              <select
                className={entrada}
                value=""
                disabled={promptLivre}
                onChange={(e) => {
                  const r = roteiros.find((x) => x.id === e.target.value);
                  if (r) mudar("roteiro", (r.mensagem ?? "").slice(0, 4000));
                }}
              >
                <option value="">
                  {roteiros.length ? "Escolha para copiar o texto" : "Nenhum roteiro salvo ainda"}
                </option>
                {roteiros.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              aria-label="Roteiro que o agente segue"
              className={entrada}
              rows={4}
              maxLength={4000}
              disabled={promptLivre}
              value={campos.roteiro}
              placeholder="Roteiro que o agente segue nas respostas (opcional)"
              onChange={(e) => mudar("roteiro", e.target.value)}
            />
            <span className="mt-1 block text-[11px] font-normal text-home-muted">
              {promptLivre
                ? "Com o prompt em texto livre, escreva o roteiro direto no prompt abaixo."
                : "É uma cópia: se mudar o roteiro salvo, escolha de novo aqui e salve."}
            </span>
          </div>
          <label className="block text-xs font-semibold text-white/90">
            Tom de voz
            <select
              className={entrada}
              value={campos.tom}
              onChange={(e) => mudar("tom", e.target.value as TreinamentoCampos["tom"])}
            >
              {TONS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.rotulo}
                </option>
              ))}
            </select>
          </label>
          <div className="text-xs font-semibold text-white/90">
            Perguntas de qualificação (máx. {MAX_PERGUNTAS_TREINAMENTO})
            {perguntas.map((p, i) => (
              <input
                key={i}
                className={entrada}
                maxLength={160}
                value={p}
                aria-label={`Pergunta ${i + 1}`}
                placeholder={`Pergunta ${i + 1}`}
                onChange={(e) =>
                  mudar(
                    "perguntas",
                    perguntas.map((q, j) => (j === i ? e.target.value : q)).filter((q) => q.trim()),
                  )
                }
              />
            ))}
          </div>
          <label className="block text-xs font-semibold text-white/90 sm:col-span-2">
            Objeções e como responder
            <textarea
              className={entrada}
              rows={2}
              maxLength={800}
              value={campos.objecoes}
              onChange={(e) => mudar("objecoes", e.target.value)}
            />
          </label>
          <label className="block text-xs font-semibold text-white/90 sm:col-span-2">
            Quando passar para uma pessoa
            <textarea
              className={entrada}
              rows={2}
              maxLength={600}
              value={campos.quandoTransferir}
              onChange={(e) => mudar("quandoTransferir", e.target.value)}
            />
          </label>
          <label className="block text-xs font-semibold text-white/90 sm:col-span-2">
            Regra de agenda
            <textarea
              className={entrada}
              rows={2}
              maxLength={600}
              value={campos.regraAgenda}
              onChange={(e) => mudar("regraAgenda", e.target.value)}
            />
          </label>
        </div>

        <div className="mt-4 rounded-2xl border border-white/5 bg-[#101520] p-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-white">
            <input
              type="checkbox"
              checked={promptLivre}
              onChange={(e) => {
                setConfirmacao(null);
                if (e.target.checked) setPromptTexto(promptDosCampos);
                setPromptLivre(e.target.checked);
              }}
            />
            Editar o prompt completo em texto livre
          </label>
          <p className="mt-1 text-[11px] text-home-muted">
            {promptLivre
              ? "Os campos acima deixam de compor o prompt: vale o texto abaixo."
              : "Por baixo, os campos acima compõem este prompt, que é o que o agente usa nas respostas."}
          </p>
          <textarea
            aria-label="Prompt completo do agente"
            className={`${entrada} font-mono`}
            rows={9}
            maxLength={MAX_PROMPT}
            readOnly={!promptLivre}
            value={promptLivre ? promptTexto : promptDosCampos}
            onChange={(e) => {
              setConfirmacao(null);
              setPromptTexto(e.target.value);
            }}
          />
        </div>

        {confirmacao && (
          <p
            role="status"
            className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {confirmacao}
          </p>
        )}
        {alterado && !confirmacao && (
          <p className="mt-3 text-[11px] text-amber-300">
            Alterações ainda não salvas: o agente continua com o treinamento anterior.
          </p>
        )}

        {pedindoRestaurar && (
          <div
            role="alertdialog"
            aria-label="Confirmar restauração"
            className="mt-3 rounded-xl border border-home-orange/40 bg-home-orange/10 p-3"
          >
            <p className="text-xs text-white">
              Restaurar o padrão do modelo? As suas instruções editadas deste agente serão apagadas
              e a versão sobe. Campanhas e histórico continuam.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={restaurar}
                className="cursor-pointer rounded-xl bg-home-orange px-3 py-1.5 text-xs font-bold text-white"
              >
                Sim, restaurar
              </button>
              <button
                type="button"
                onClick={() => setPedindoRestaurar(false)}
                className="cursor-pointer rounded-xl border border-white/10 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={ocupado !== null}
            onClick={() => setPedindoRestaurar(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/5 disabled:opacity-50"
          >
            {ocupado === "restaurar" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            Restaurar padrão do modelo
          </button>
          <button
            type="button"
            disabled={ocupado !== null || !alterado}
            onClick={salvar}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-home-orange px-4 py-2 text-xs font-bold text-white hover:bg-home-orange/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado === "salvar" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Salvar treinamento
          </button>
        </div>
      </div>
    </div>
  );
}
