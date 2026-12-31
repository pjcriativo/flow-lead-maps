// Fluxo receptivo (quem chama primeiro) e a fonte paga da busca. Os dois nascem desligados.
import { useState } from "react";
import { ArrowDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { AgenteDaConta } from "@/services/agentes-conta";
import { configurarFontePaga, configurarReceptivo, type Painel } from "@/services/prospeccao";
import { BOTAO, CAMPO, PAINEL, ROTULO, mensagemDe } from "./base";
import { pedirConfirmacao } from "@/components/ui/confirmacao";

const PASSOS = [
  "A pessoa chama primeiro",
  "Boas-vindas",
  "Dúvidas frequentes",
  "Qualificação (até 3 perguntas)",
  "Agendar ou transferir",
  "Pipeline",
];

export function FluxoReceptivo({
  agentes,
  painel,
  onSalvo,
}: {
  agentes: AgenteDaConta[];
  painel: Painel | null;
  onSalvo: () => Promise<void>;
}) {
  if (!painel?.receptivo) {
    return <Loader2 className="h-5 w-5 animate-spin text-home-orange" />;
  }
  return <Formulario agentes={agentes} inicial={painel.receptivo} onSalvo={onSalvo} />;
}

function Formulario({
  agentes,
  inicial,
  onSalvo,
}: {
  agentes: AgenteDaConta[];
  inicial: NonNullable<Painel["receptivo"]>;
  onSalvo: () => Promise<void>;
}) {
  const [agenteId, setAgenteId] = useState(inicial.agenteContaId ?? "");
  const [numeros, setNumeros] = useState(inicial.numeros.join(", "));
  const [regras, setRegras] = useState(inicial.regras);
  const [ativo, setAtivo] = useState(inicial.ativo);
  const [ocupado, setOcupado] = useState(false);

  const salvar = async (ligar: boolean) => {
    const lista = numeros.split(/[,;\n]+/).filter((n) => n.trim());
    if (
      ligar &&
      !lista.length &&
      !(await pedirConfirmacao(
        "Sem modo de teste, a IA passa a responder qualquer pessoa nova que chamar. Ligar assim mesmo?",
      ))
    )
      return;
    setOcupado(true);
    try {
      await configurarReceptivo({
        ativo: ligar,
        agenteContaId: agenteId || null,
        numeros: lista,
        regras,
      });
      setAtivo(ligar);
      toast.success(ligar ? "Atendimento receptivo ligado." : "Salvo. Receptivo desligado.");
      await onSalvo();
    } catch (e) {
      toast.error(mensagemDe(e));
    } finally {
      setOcupado(false);
    }
  };

  const texto = (chave: "boasVindas" | "duvidas" | "perguntas", rotulo: string, ex: string) => (
    <label className={ROTULO}>
      {rotulo}
      <textarea
        className={CAMPO}
        rows={3}
        maxLength={2000}
        placeholder={ex}
        value={regras[chave] ?? ""}
        onChange={(e) => setRegras((r) => ({ ...r, [chave]: e.target.value }))}
      />
    </label>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <section className={PAINEL}>
        <ol className="flex flex-col items-center">
          {PASSOS.map((p, i) => (
            <li key={p} className="flex w-full flex-col items-center">
              {i > 0 && <ArrowDown aria-hidden="true" className="my-1 h-4 w-4 text-white/25" />}
              <span className="w-full rounded-xl border border-white/10 bg-[#161c28] p-3 text-center text-xs font-bold text-white">
                {p}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section className={`${PAINEL} space-y-3`}>
        <p className="text-xs text-home-muted">
          Estado: <strong className="text-white">{ativo ? "ligado" : "desligado"}</strong>. A IA só
          assume conversa nova, começada pela própria pessoa. Conversa que já teve envio, campanha
          ou atendimento humano fica como está.
        </p>
        <label className={ROTULO}>
          Agente que atende
          <select className={CAMPO} value={agenteId} onChange={(e) => setAgenteId(e.target.value)}>
            <option value="">Escolha um agente treinado</option>
            {agentes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome} · versão {a.versao}
              </option>
            ))}
          </select>
          {!agentes.length && (
            <span className="mt-1 block text-[11px] font-normal text-home-muted">
              Treine um agente em WhatsApp, aba Agentes.
            </span>
          )}
        </label>
        {texto("boasVindas", "Boas-vindas", "Ex: Oi! Aqui é a Ana, da Clínica Norte.")}
        {texto("duvidas", "Dúvidas frequentes e respostas", "Atendem sábado? Sim, das 8h às 12h.")}
        {texto("perguntas", "Perguntas de qualificação", "O que procura; para quando; cidade")}
        <label className="flex items-center gap-2 text-xs text-white">
          <input
            type="checkbox"
            checked={regras.agendar !== false}
            onChange={(e) => setRegras((r) => ({ ...r, agendar: e.target.checked }))}
          />
          Pode agendar na agenda interna
        </label>
        <label className={ROTULO}>
          Modo de teste (só estes números)
          <input
            className={CAMPO}
            value={numeros}
            placeholder="Vazio = qualquer pessoa nova"
            onChange={(e) => setNumeros(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTAO} disabled={ocupado} onClick={() => salvar(true)}>
            {ativo ? "Salvar e manter ligado" : "Ligar receptivo"}
          </button>
          <button type="button" className={BOTAO} disabled={ocupado} onClick={() => salvar(false)}>
            {ativo ? "Desligar" : "Só salvar"}
          </button>
        </div>
      </section>
    </div>
  );
}

/** Só aparece para o administrador interno: a busca paga usa o saldo da plataforma. */
export function FontePaga({ painel, onSalvo }: { painel: Painel; onSalvo: () => Promise<void> }) {
  const [teto, setTeto] = useState(painel.fontePaga?.tetoUsd || 0);
  const ligada = painel.fontePaga?.ligada ?? false;
  const salvar = async (ligar: boolean) => {
    if (
      ligar &&
      !(await pedirConfirmacao(
        `A busca automática vai gastar saldo pago da Apify, até US$ ${teto} por mês. Ligar?`,
      ))
    )
      return;
    try {
      await configurarFontePaga(ligar, teto);
      toast.success(ligar ? "Fonte paga ligada." : "Fonte paga desligada.");
      await onSalvo();
    } catch (e) {
      toast.error(mensagemDe(e));
    }
  };
  return (
    <section className={`${PAINEL} space-y-2`}>
      <h2 className="text-sm font-bold text-white">Busca paga (Apify), só administrador</h2>
      <p className="text-xs text-home-muted">
        {ligada
          ? `Ligada, com teto de US$ ${painel.fontePaga?.tetoUsd} por mês.`
          : "Desligada. A busca usa só as fontes gratuitas, que costumam trazer poucos resultados. A simulação nunca gasta."}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className={ROTULO}>
          Teto mensal (US$)
          <input
            type="number"
            min={0}
            max={500}
            className={`${CAMPO} w-32`}
            value={teto}
            onChange={(e) => setTeto(Number(e.target.value))}
          />
        </label>
        <button type="button" className={BOTAO} disabled={teto <= 0} onClick={() => salvar(true)}>
          {ligada ? "Atualizar teto" : "Ligar"}
        </button>
        {ligada && (
          <button type="button" className={BOTAO} onClick={() => salvar(false)}>
            Desligar
          </button>
        )}
      </div>
    </section>
  );
}
