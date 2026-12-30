// Aba Agentes: quem atende por você no WhatsApp. Os roteiros salvos (antiga aba Scripts)
// continuam disponíveis logo ao lado.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Bot, BookOpen, Eye, GraduationCap, Loader2, Play, Save, X } from "lucide-react";
import { toast } from "sonner";
import { AiWhatsAppCampaignDialog } from "@/components/campanhas-premium/AiWhatsAppCampaignDialog";
import { DEFAULT_SDR_CONFIG } from "@/lib/ai-prospeccao";
import { cn } from "@/lib/utils";
import {
  AGENTES_WA,
  campanhaDoTreinamento,
  preencher,
  type CampanhaDoAgente,
  type DadosDoAgente,
  type WaAgente,
} from "@/lib/wa-agentes";
import { WaFalhasProvedorIa } from "./WaFalhasProvedorIa";
import { salvarScriptWa, type WaScriptCategoria } from "@/services/whatsapp";
import {
  garantirAgenteDaConta,
  listarAgentesDaConta,
  type AgenteDaConta,
} from "@/services/agentes-conta";
import { WaTreinamentoAgente } from "./WaTreinamentoAgente";

const DADOS_EXEMPLO: DadosDoAgente = {
  nomeAgente: "Ana",
  minhaEmpresa: "sua empresa",
  oferta: "o seu serviço",
};

export function WaAgentes({ roteiros }: { roteiros: ReactNode }) {
  const [visao, setVisao] = useState<"agentes" | "treinamento">("agentes");
  const [contas, setContas] = useState<AgenteDaConta[]>([]);
  const [treinando, setTreinando] = useState<AgenteDaConta | null>(null);
  const [abrindo, setAbrindo] = useState<string | null>(null);

  const recarregar = useCallback(() => {
    listarAgentesDaConta()
      .then(setContas)
      .catch(() => toast.error("Não foi possível carregar os seus agentes treinados."));
  }, []);
  useEffect(recarregar, [recarregar]);
  const daConta = (id: string) => contas.find((c) => c.baseId === id);

  const treinar = async (agente: WaAgente) => {
    setAbrindo(agente.id);
    try {
      setTreinando(await garantirAgenteDaConta(agente));
      recarregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível abrir o treinamento.");
    } finally {
      setAbrindo(null);
    }
  };
  const [area, setArea] = useState<WaScriptCategoria | "todos">("todos");
  const [previa, setPrevia] = useState<WaAgente | null>(null);
  const [usando, setUsando] = useState<WaAgente | null>(null);
  const [campanha, setCampanha] = useState<CampanhaDoAgente | null>(null);

  const visiveis = AGENTES_WA.filter((a) => area === "todos" || a.id === area);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "agentes", label: "Agentes", icon: <Bot className="h-3.5 w-3.5" /> },
            {
              id: "treinamento",
              label: "Treinamento do agente",
              icon: <BookOpen className="h-3.5 w-3.5" />,
            },
          ] as const
        ).map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setVisao(v.id)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold",
              visao === v.id
                ? "border-home-orange bg-home-orange/10 text-white"
                : "border-white/5 bg-[#101520] text-home-muted hover:text-white",
            )}
          >
            {v.icon} {v.label}
          </button>
        ))}
      </div>

      <WaFalhasProvedorIa />

      {visao === "treinamento" ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-bold text-white">Treinamento do agente</h2>
              <p className="text-xs text-home-muted">
                Os seis agentes vêm prontos e treinados pela Flow Genius. Ao treinar um, a sua conta
                ganha uma cópia só sua: editar não muda o modelo nem o agente de outras contas, e
                você pode restaurar o padrão quando quiser.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {AGENTES_WA.map((agente) => {
                const conta = daConta(agente.id);
                return (
                  <article
                    key={agente.id}
                    className="flex flex-col rounded-2xl border border-white/5 bg-[#101520] p-4"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      {agente.area}
                    </p>
                    <h3 className="text-sm font-bold text-white">{agente.nome}</h3>
                    <p className="mt-1 text-[11px] text-home-muted">
                      {conta
                        ? `Treinamento da sua conta · versão ${conta.versao}`
                        : "Usando o treinamento padrão do modelo"}
                    </p>
                    <button
                      type="button"
                      disabled={abrindo === agente.id}
                      onClick={() => void treinar(agente)}
                      className="mt-3 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-xl bg-home-orange px-3.5 py-2 text-xs font-bold text-white hover:bg-home-orange/90 disabled:opacity-50"
                    >
                      {abrindo === agente.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <GraduationCap className="h-3.5 w-3.5" />
                      )}
                      {conta ? "Editar treinamento" : "Treinar este agente"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-bold text-white">Seus scripts salvos</h3>
            <p className="text-xs text-home-muted">
              Os scripts que você já tinha continuam aqui e nas respostas rápidas da aba Conversas.
            </p>
            {roteiros}
          </section>
        </div>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[
              { id: "todos" as const, area: "Todos" },
              ...AGENTES_WA.map((a) => ({ id: a.id, area: a.area })),
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setArea(f.id)}
                className={cn(
                  "cursor-pointer whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold",
                  area === f.id
                    ? "border-emerald-500 bg-emerald-500/15 text-white"
                    : "border-white/5 bg-[#101520] text-home-muted hover:text-white",
                )}
              >
                {f.area}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visiveis.map((agente) => (
              <article
                key={agente.id}
                className="flex flex-col rounded-2xl border border-white/5 bg-[#101520] p-5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                    <Bot className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      {agente.area}
                    </p>
                    <h3 className="text-sm font-bold text-white">{agente.nome}</h3>
                  </div>
                </div>

                <p className="mt-3 text-sm text-white/90">{agente.promessa}</p>

                <dl className="mt-3 space-y-2 text-xs">
                  <div>
                    <dt className="font-bold text-white">Para quem</dt>
                    <dd className="text-home-muted">{agente.paraQuem}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-white">O que pergunta</dt>
                    <dd className="text-home-muted">{agente.perguntas.join(" · ")}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-white">Objetivo</dt>
                    <dd className="text-home-muted">{agente.objetivo}</dd>
                  </div>
                </dl>

                {agente.emBreve && (
                  <p className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-[11px] text-amber-300">
                    Em breve: {agente.emBreve}.
                  </p>
                )}

                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <button
                    type="button"
                    onClick={() => setUsando(agente)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-home-orange px-3.5 py-2 text-xs font-bold text-white hover:bg-home-orange/90"
                  >
                    {agente.disparo ? (
                      <>
                        <Play className="h-3.5 w-3.5" /> Usar este agente
                      </>
                    ) : (
                      <>
                        <Save className="h-3.5 w-3.5" /> Usar como resposta rápida
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={abrindo === agente.id}
                    onClick={() => void treinar(agente)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/5 disabled:opacity-50"
                  >
                    <GraduationCap className="h-3.5 w-3.5" />
                    {daConta(agente.id) ? `Treinado · v${daConta(agente.id)?.versao}` : "Treinar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrevia(agente)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/5"
                  >
                    <Eye className="h-3.5 w-3.5" /> Ver como conversa
                  </button>
                </div>
              </article>
            ))}
          </div>

          <p className="text-xs text-home-muted">
            A resposta escrita por IA depende de crédito no provedor configurado. Sem ele, quem
            responder recebe uma mensagem padrão avisando que a equipe vai dar sequência.
          </p>
        </>
      )}

      {previa && <PreviaConversa agente={previa} onClose={() => setPrevia(null)} />}

      {treinando && (
        <WaTreinamentoAgente
          agente={treinando}
          onClose={() => setTreinando(null)}
          onSalvo={(novo) => {
            setTreinando(novo);
            recarregar();
          }}
        />
      )}

      {usando && (
        <UsarAgente
          agente={usando}
          existente={daConta(usando.id)}
          onClose={() => setUsando(null)}
          onCampanha={(c) => {
            setUsando(null);
            setCampanha(c);
          }}
        />
      )}

      {campanha && (
        <AiWhatsAppCampaignDialog
          open
          agente={campanha}
          onClose={() => setCampanha(null)}
          onCreated={() => setCampanha(null)}
        />
      )}
    </div>
  );
}

function Janela({
  titulo,
  onClose,
  children,
}: {
  titulo: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-3xl border border-white/10 bg-[#0d111a] p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-white">{titulo}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="cursor-pointer text-home-muted hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PreviaConversa({ agente, onClose }: { agente: WaAgente; onClose: () => void }) {
  return (
    <Janela titulo={agente.nome} onClose={onClose}>
      <p className="mt-1 text-[11px] text-home-muted">
        Exemplo ilustrativo de conversa. Nada é enviado.
      </p>
      <div className="mt-4 space-y-2 rounded-2xl bg-[#0b141a] p-3">
        {agente.conversa.map((balao, i) => (
          <div
            key={i}
            className={cn("flex", balao.de === "agente" ? "justify-end" : "justify-start")}
          >
            <p
              className={cn(
                "max-w-[85%] rounded-2xl px-3 py-2 text-xs text-white",
                balao.de === "agente" ? "bg-[#005c4b]" : "bg-[#202c33]",
              )}
            >
              {preencher(balao.texto, DADOS_EXEMPLO)}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-home-muted">Nunca: {agente.nunca}</p>
    </Janela>
  );
}

function UsarAgente({
  agente,
  existente,
  onClose,
  onCampanha,
}: {
  agente: WaAgente;
  existente?: AgenteDaConta;
  onClose: () => void;
  onCampanha: (campanha: CampanhaDoAgente) => void;
}) {
  const [dados, setDados] = useState<DadosDoAgente>({
    nomeAgente: existente?.campos.nomeAgente ?? "",
    minhaEmpresa: existente?.campos.minhaEmpresa ?? "",
    oferta: existente?.campos.oferta ?? "",
  });
  const [salvando, setSalvando] = useState(false);
  const completo = Object.values(dados).every((v) => v.trim().length > 0);

  const continuar = async () => {
    setSalvando(true);
    try {
      if (agente.disparo) {
        // O agente da campanha é a cópia treinada da conta: é o treinamento salvo que vale.
        const conta = existente ?? (await garantirAgenteDaConta(agente, dados));
        const pronta = campanhaDoTreinamento(
          agente,
          conta.campos,
          conta.prompt,
          DEFAULT_SDR_CONFIG,
        );
        onCampanha({ ...pronta, agenteContaId: conta.id });
        return;
      }
      await salvarScriptWa({
        nome: agente.nome,
        categoria: agente.id,
        mensagem: preencher(agente.abertura, dados),
        ativo: true,
      });
      toast.success("Salvo. Já aparece nas respostas rápidas da aba Conversas.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar o roteiro.");
    } finally {
      setSalvando(false);
    }
  };

  const campos: { chave: keyof DadosDoAgente; label: string; exemplo: string }[] = [
    { chave: "nomeAgente", label: "Nome de quem atende", exemplo: "Ana" },
    { chave: "minhaEmpresa", label: "Nome da sua empresa", exemplo: "Studio Norte" },
    { chave: "oferta", label: "O que você oferece", exemplo: "sites para clínicas" },
  ];

  return (
    <Janela titulo={agente.nome} onClose={onClose}>
      <div className="mt-4 space-y-3">
        {campos.map((c) => (
          <label key={c.chave} className="block text-xs font-semibold text-white/90">
            {c.label}
            <input
              value={dados[c.chave]}
              disabled={!!existente}
              maxLength={80}
              placeholder={`Ex: ${c.exemplo}`}
              onChange={(e) => setDados((d) => ({ ...d, [c.chave]: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/10 bg-[#161c28] px-3 py-2 text-xs font-normal text-white focus:border-home-orange/60 focus:outline-none"
            />
          </label>
        ))}
        {existente && (
          <p className="text-[11px] text-emerald-300">
            Usando o treinamento da sua conta (versão {existente.versao}). Para mudar nome, empresa
            ou oferta, edite em Treinamento do agente.
          </p>
        )}
        <div className="rounded-xl border border-white/5 bg-[#161c28] p-3 text-xs text-white/90">
          {preencher(agente.abertura, completo ? dados : DADOS_EXEMPLO)}
        </div>
        <button
          type="button"
          disabled={!completo || salvando}
          onClick={continuar}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-home-orange px-4 py-2.5 text-xs font-bold text-white hover:bg-home-orange/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
          {agente.disparo ? "Continuar para a campanha" : "Salvar resposta rápida"}
        </button>
        {agente.disparo && (
          <p className="text-[11px] text-home-muted">
            Na próxima tela você escolhe a lista e revisa antes de disparar.
          </p>
        )}
      </div>
    </Janela>
  );
}
