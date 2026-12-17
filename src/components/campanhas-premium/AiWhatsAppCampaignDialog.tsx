import { AGENTES_WA, campanhaDoAgente, type WaAgente } from "@/lib/wa-agentes";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot, Loader2, MapPin, MessageSquare, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getActiveOrganizationContext } from "@/lib/active-organization";
import { streamSearchLeads } from "@/lib/leads-api";
import { criarListaComLeads } from "@/lib/lists-api";
import { resolveListName } from "@/lib/list-naming";
import {
  DEFAULT_AI_INITIAL_MESSAGE,
  DEFAULT_AI_SDR_PROMPT,
  DEFAULT_SDR_CONFIG,
  launchAiWhatsAppCampaign,
} from "@/lib/ai-prospeccao";
import type { CampanhaDoAgente } from "@/lib/wa-agentes";
import { consultarElegibilidadeCampanhaWa } from "@/services/whatsapp";
import { HelpTip } from "@/components/ui/help-tip";
import { SdrAutonomoConfigModal, type SdrModalState } from "./SdrAutonomoConfigModal";

interface LeadListOption {
  id: string;
  name: string;
  lead_count?: number;
}

interface AiWhatsAppCampaignDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  /** Agente escolhido na aba Agentes: já chega com mensagem, roteiro e instruções. */
  agente?: CampanhaDoAgente;
}

export function AiWhatsAppCampaignDialog({
  open,
  onClose,
  onCreated,
  agente,
}: AiWhatsAppCampaignDialogProps) {
  // Começa pela lista existente: a busca no Maps tem custo.
  const [sourceMode, setSourceMode] = useState<"google_maps" | "existing_list">("existing_list");
  const [lists, setLists] = useState<LeadListOption[]>([]);
  const [selectedListId, setSelectedListId] = useState("");
  // Contatos autorizados da lista escolhida; null enquanto conta.
  const [contacts, setContacts] = useState<{
    listId: string;
    total: number;
    autorizados: number;
  } | null>(null);
  const [nicho, setNicho] = useState("");
  const [cidade, setCidade] = useState("");
  const [uf, setUf] = useState("");
  const [limite, setLimite] = useState(30);
  const [campaignName, setCampaignName] = useState("");
  const [sdrConfigOpen, setSdrConfigOpen] = useState(false);
  const [sdrModalState, setSdrModalState] = useState<SdrModalState>({
    initialMessage: agente?.initialMessage ?? DEFAULT_AI_INITIAL_MESSAGE,
    sdrConfig: agente?.sdrConfig ?? DEFAULT_SDR_CONFIG,
    dispatchIntervalSeconds: 180,
    dailyLimitPerChip: 40,
    sendWindowStart: "08:30",
    sendWindowEnd: "18:30",
    allowedInstanceIds: [],
  });
  const [submitting, setSubmitting] = useState(false);
  // "Quem responde por você": agente que abre a conversa nesta campanha.
  const [escolhido, setEscolhido] = useState<WaAgente | null>(null);
  const [dadosAgente, setDadosAgente] = useState({ minhaEmpresa: "", oferta: "" });
  const agenteAtual = escolhido ?? agente;

  const aplicarAgente = (novo: WaAgente, dados: typeof dadosAgente) => {
    setEscolhido(novo);
    setDadosAgente(dados);
    setSdrModalState((estado) => {
      const pronto = campanhaDoAgente(
        novo,
        { nomeAgente: estado.sdrConfig.sdr_name.replace(/\s*\(SDR\)/i, ""), ...dados },
        estado.sdrConfig,
      );
      return { ...estado, initialMessage: pronto.initialMessage, sdrConfig: pronto.sdrConfig };
    });
  };
  const [progressLabel, setProgressLabel] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      try {
        const org = await getActiveOrganizationContext();
        const { data } = await supabase
          .from("lead_lists")
          .select("id,name")
          .eq("org_id", org.orgId)
          .order("created_at", { ascending: false })
          .limit(40);
        if (active && data) {
          setLists(data as unknown as LeadListOption[]);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !selectedListId) return;
    let active = true;
    setContacts(null);
    consultarElegibilidadeCampanhaWa(selectedListId)
      .then((r) => {
        if (active)
          setContacts({ listId: selectedListId, total: r.total, autorizados: r.eligible });
      })
      .catch(() => {
        if (active) toast.error("Não foi possível conferir os contatos da lista.");
      });
    return () => {
      active = false;
    };
  }, [open, selectedListId]);

  if (!open) return null;

  const atual = contacts?.listId === selectedListId ? contacts : null;
  const total = atual ? atual.autorizados : null;
  const canLaunch = sourceMode === "google_maps" || (total ?? 0) > 0;

  const handleLaunch = async () => {
    if (sourceMode === "existing_list" && !sdrModalState.initialMessage.trim()) {
      toast.error("Informe a mensagem inicial do SDR Autônomo.");
      return;
    }
    setSubmitting(true);
    try {
      const org = await getActiveOrganizationContext();
      if (sourceMode === "google_maps") {
        if (!nicho.trim() || !cidade.trim()) {
          toast.error("Informe o nicho e a cidade para prospectar.");
          setSubmitting(false);
          return;
        }
        setProgressLabel("Buscando empresas no Google Maps...");
        const foundIds: string[] = [];
        await streamSearchLeads(
          {
            orgId: org.orgId,
            nicho: nicho.trim(),
            cidade: cidade.trim(),
            uf: uf.trim(),
            limite,
            buscarEmails: true,
            filtrosCaptura: [],
            fonte: "apify",
          },
          (ev) => {
            if (ev.type === "lead" && ev.lead.id) {
              foundIds.push(ev.lead.id);
            } else if (ev.type === "progress") {
              setProgressLabel(`Encontrando leads (${ev.found}/${ev.target})...`);
            }
          },
        );
        if (foundIds.length === 0) {
          toast.error("Nenhum lead novo encontrado para esse filtro.");
          setSubmitting(false);
          setProgressLabel("");
          return;
        }
        setProgressLabel("Salvando a lista...");
        const listName = resolveListName("", nicho.trim(), cidade.trim(), uf.trim());
        const lista = await criarListaComLeads({
          name: listName,
          niche: nicho.trim(),
          city: cidade.trim(),
          uf: uf.trim(),
          fonte: "apify",
          radius: 10,
          leadIds: foundIds,
          orgId: org.orgId,
        });
        // Só cria a lista. O disparo é um segundo clique, depois da conferência.
        setLists((atual) => [{ id: lista.id, name: listName }, ...atual]);
        setSelectedListId(lista.id);
        setSourceMode("existing_list");
        toast.success(
          `${foundIds.length} empresa(s) na lista "${listName}". Elas ainda não autorizaram receber mensagens.`,
        );
        return;
      }

      if (!selectedListId || !total) {
        toast.error("Selecione uma lista com contatos autorizados.");
        return;
      }
      const chosen = lists.find((l) => l.id === selectedListId);

      setProgressLabel("Ativando rodízio de chips e SDR Autônomo...");
      const result = await launchAiWhatsAppCampaign({
        orgId: org.orgId,
        listId: selectedListId,
        campaignName: campaignName.trim() || `IA · ${chosen?.name ?? "Campanha WhatsApp"}`,
        initialMessage: sdrModalState.initialMessage.trim(),
        aiPrompt: escolhido
          ? campanhaDoAgente(
              escolhido,
              { nomeAgente: sdrModalState.sdrConfig.sdr_name, ...dadosAgente },
              sdrModalState.sdrConfig,
            ).aiPrompt
          : (agente?.aiPrompt ?? DEFAULT_AI_SDR_PROMPT),
        dispatchIntervalSeconds: sdrModalState.dispatchIntervalSeconds,
        dailyLimitPerChip: sdrModalState.dailyLimitPerChip,
        allowedInstanceIds: sdrModalState.allowedInstanceIds,
        sdrConfig: sdrModalState.sdrConfig,
        sendWindowStart: sdrModalState.sendWindowStart,
        sendWindowEnd: sdrModalState.sendWindowEnd,
      });

      toast.success(
        `${result.queued} mensagem(ns) na fila${result.blocked ? `, ${result.blocked} bloqueada(s)` : ""}. O envio segue o intervalo e o horário ${sdrModalState.sendWindowStart}–${sdrModalState.sendWindowEnd}.`,
      );
      onCreated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao iniciar campanha IA.");
    } finally {
      setSubmitting(false);
      setProgressLabel("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#0d111a] p-6 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-white">
                  Ative o SDR Autônomo (WhatsApp)
                </h2>
                <HelpTip id="sdr_autonomo" />
              </div>
              <p className="text-xs text-slate-400">
                A busca no Maps só monta a lista. O disparo vai apenas para quem autorizou e começa
                depois da sua confirmação; quem responder é atendido pelo SDR.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-900/70 p-1">
            <button
              type="button"
              onClick={() => setSourceMode("google_maps")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                sourceMode === "google_maps"
                  ? "bg-orange-500 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" /> Prospectar no Google Maps agora
            </button>
            <button
              type="button"
              onClick={() => setSourceMode("existing_list")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                sourceMode === "existing_list"
                  ? "bg-orange-500 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" /> Usar Lista Existente
            </button>
          </div>

          {sourceMode === "google_maps" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Nicho / Segmento</label>
                <input
                  value={nicho}
                  onChange={(e) => setNicho(e.target.value)}
                  placeholder="Ex: Clínicas odontológicas"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Cidade / UF</label>
                <div className="flex gap-2">
                  <input
                    value={cidade}
                    onChange={(e) => setCidade(e.target.value)}
                    placeholder="São Paulo"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                  <input
                    value={uf}
                    onChange={(e) => setUf(e.target.value.toUpperCase())}
                    maxLength={2}
                    placeholder="SP"
                    className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-center text-sm text-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Quantidade de Leads</label>
                <input
                  type="number"
                  min={5}
                  max={200}
                  value={limite}
                  onChange={(e) => setLimite(Number(e.target.value) || 30)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs text-slate-400">Lista de Leads</label>
              <select
                value={selectedListId}
                onChange={(e) => setSelectedListId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                <option value="" disabled>
                  Escolha uma lista
                </option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} {typeof l.lead_count === "number" ? `(${l.lead_count} leads)` : ""}
                  </option>
                ))}
              </select>
              {selectedListId && (
                <p className="mt-1.5 text-xs text-slate-400">
                  {atual === null
                    ? "Conferindo autorizações..."
                    : `${atual.autorizados} de ${atual.total} contato(s) autorizaram receber mensagens. Quem não autorizou fica de fora; contato vindo do Maps não conta como autorização.`}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs text-slate-400">Nome da Campanha (opcional)</label>
            <input
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Gerado automaticamente se ficar vazio"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>

          {!agente && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs text-slate-400">Quem responde por você</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {AGENTES_WA.filter((a) => a.disparo).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={escolhido?.id === a.id}
                    onClick={() => aplicarAgente(a, dadosAgente)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs ${
                      escolhido?.id === a.id
                        ? "border-emerald-500 bg-emerald-500/15 text-white"
                        : "border-slate-700 bg-slate-900 text-slate-300"
                    }`}
                  >
                    <span className="block font-semibold">{a.nome}</span>
                    <span className="text-slate-400">{a.area}</span>
                  </button>
                ))}
              </div>
              {escolhido && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    aria-label="Nome da sua empresa"
                    value={dadosAgente.minhaEmpresa}
                    maxLength={80}
                    onChange={(e) =>
                      aplicarAgente(escolhido, { ...dadosAgente, minhaEmpresa: e.target.value })
                    }
                    placeholder="Nome da sua empresa"
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                  <input
                    aria-label="O que você oferece"
                    value={dadosAgente.oferta}
                    maxLength={80}
                    onChange={(e) =>
                      aplicarAgente(escolhido, { ...dadosAgente, oferta: e.target.value })
                    }
                    placeholder="O que você oferece"
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
              )}
            </fieldset>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-white">
                <span>
                  SDR:{" "}
                  <strong className="text-emerald-300">{sdrModalState.sdrConfig.sdr_name}</strong>
                </span>
                <span className="text-slate-600">•</span>
                <span>
                  Timer:{" "}
                  <strong className="text-orange-300">
                    {sdrModalState.dispatchIntervalSeconds >= 60
                      ? `${Math.round(sdrModalState.dispatchIntervalSeconds / 60)} min`
                      : `${sdrModalState.dispatchIntervalSeconds}s`}
                  </strong>
                </span>
                <HelpTip id="timer_rodizio" />
                {agenteAtual && (
                  <span className="text-emerald-300">Agente: {agenteAtual.nome}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSdrConfigOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Configurar SDR, Timer &amp; Vendedores
              </button>
            </div>
            <p className="text-xs text-slate-400 line-clamp-2">
              Mensagem inicial: {sdrModalState.initialMessage}
            </p>
          </div>
        </div>

        <SdrAutonomoConfigModal
          open={sdrConfigOpen}
          value={sdrModalState}
          onChange={setSdrModalState}
          onClose={() => setSdrConfigOpen(false)}
        />

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <span className="text-xs text-emerald-400">
            {progressLabel ||
              "Rodízio automático de chips + encaminhamento automático para o Kanban"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleLaunch}
              disabled={submitting || !canLaunch}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Executando...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {sourceMode === "google_maps"
                    ? "Buscar empresas (busca paga)"
                    : total
                      ? `Disparar para ${total} contato(s)`
                      : "Disparar"}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
