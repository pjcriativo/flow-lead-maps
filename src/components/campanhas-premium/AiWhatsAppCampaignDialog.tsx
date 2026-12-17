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
  // Vindo de um agente, começa pela lista existente: a busca no Maps tem custo.
  const [sourceMode, setSourceMode] = useState<"google_maps" | "existing_list">(
    agente ? "existing_list" : "google_maps",
  );
  const [lists, setLists] = useState<LeadListOption[]>([]);
  const [selectedListId, setSelectedListId] = useState("");
  const [nicho, setNicho] = useState("Clínica odontológica");
  const [cidade, setCidade] = useState("São Paulo");
  const [uf, setUf] = useState("SP");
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
          const rows = data as unknown as LeadListOption[];
          setLists(rows);
          if (rows.length > 0) setSelectedListId(String(rows[0].id));
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleLaunch = async () => {
    if (!sdrModalState.initialMessage.trim()) {
      toast.error("Informe a mensagem inicial do SDR Autônomo.");
      return;
    }
    setSubmitting(true);
    try {
      const org = await getActiveOrganizationContext();
      let targetListId = selectedListId;
      let targetLeadIds: string[] | undefined;
      let resolvedName = campaignName.trim();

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
        setProgressLabel("Salvando lista e preparando campanha IA...");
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
        targetListId = lista.id;
        targetLeadIds = foundIds;
        if (!resolvedName) resolvedName = `IA · ${listName}`;
      } else {
        if (!targetListId) {
          toast.error("Selecione uma lista de leads.");
          setSubmitting(false);
          return;
        }
        const chosen = lists.find((l) => l.id === targetListId);
        if (!resolvedName) resolvedName = `IA · ${chosen?.name ?? "Campanha WhatsApp"}`;
      }

      setProgressLabel("Ativando rodízio de chips e SDR Autônomo...");
      await launchAiWhatsAppCampaign({
        orgId: org.orgId,
        listId: targetListId,
        leadIds: targetLeadIds,
        campaignName: resolvedName,
        initialMessage: sdrModalState.initialMessage.trim(),
        aiPrompt: agente?.aiPrompt ?? DEFAULT_AI_SDR_PROMPT,
        dispatchIntervalSeconds: sdrModalState.dispatchIntervalSeconds,
        dailyLimitPerChip: sdrModalState.dailyLimitPerChip,
        allowedInstanceIds: sdrModalState.allowedInstanceIds,
        sdrConfig: sdrModalState.sdrConfig,
        sendWindowStart: sdrModalState.sendWindowStart,
        sendWindowEnd: sdrModalState.sendWindowEnd,
        grantOptIn: true,
        consentSource:
          sourceMode === "google_maps" ? "prospeccao_ia_google_maps" : "prospeccao_ia_lista",
      });

      toast.success(
        "SDR Autônomo ativado! Disparos iniciados com o timer configurado, respostas irão para Qualificação e o vendedor será avisado no WhatsApp.",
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
                O SDR prospecta, dispara no timer configurado, conduz a qualificação, move para
                Qualificação e avisa o vendedor no WhatsApp.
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
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} {typeof l.lead_count === "number" ? `(${l.lead_count} leads)` : ""}
                  </option>
                ))}
              </select>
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
                {agente && <span className="text-emerald-300">Agente: {agente.nome}</span>}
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
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Executando...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" /> Prospectar e Iniciar Disparo com IA
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
