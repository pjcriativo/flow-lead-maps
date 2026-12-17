import { useEffect, useMemo, useState } from "react";
import { foiColetado } from "@/lib/wa-consentimento";
import { AlertTriangle, CheckCircle2, Loader2, Send, Smartphone } from "lucide-react";
import { HelpTip } from "@/components/ui/help-tip";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { fetchLeadsByIds, getLeadWorkspaceContext, type Lead } from "@/lib/leads-api";
import { adicionarLeadsALista } from "@/lib/lists-api";
import {
  criarRascunhoCampanhaWa,
  liberarDisparoCampanhaWa,
  listarChips,
  prepararCampanhaWa,
  type WaChip,
} from "@/services/whatsapp";

interface LeadBulkMessageDialogProps {
  open: boolean;
  leadIds: string[];
  onOpenChange: (open: boolean) => void;
  onDispatched: () => Promise<void> | void;
}

const DEFAULT_MESSAGE =
  "Olá, {nome}! Tudo bem? Vi o perfil da {empresa} e gostaria de apresentar uma proposta rápida.";
const DEFAULT_REASON = "Disparo comercial autorizado pela central de leads";

export function LeadBulkMessageDialog({
  open,
  leadIds,
  onOpenChange,
  onDispatched,
}: LeadBulkMessageDialogProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [chips, setChips] = useState<WaChip[]>([]);
  const [campaignName, setCampaignName] = useState("");
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [confirmOptIn, setConfirmOptIn] = useState(false);
  const [releaseNow, setReleaseNow] = useState(true);
  const [releaseReason, setReleaseReason] = useState(DEFAULT_REASON);

  useEffect(() => {
    if (!open || !leadIds.length) return;
    let cancelled = false;
    const nowLabel = new Date().toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    setCampaignName(`Disparo Leads - ${nowLabel}`);
    setMessage(DEFAULT_MESSAGE);
    setConfirmOptIn(false);
    setReleaseNow(true);
    setReleaseReason(DEFAULT_REASON);
    setLoading(true);

    Promise.all([fetchLeadsByIds(leadIds), listarChips().catch(() => [] as WaChip[])])
      .then(([loadedLeads, loadedChips]) => {
        if (cancelled) return;
        setLeads(loadedLeads);
        setChips(loadedChips);
      })
      .catch((error) => {
        if (cancelled) return;
        toast.error(error instanceof Error ? error.message : "Falha ao carregar dados do envio.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, leadIds]);

  const stats = useMemo(() => {
    let withPhone = 0;
    let missingOptIn = 0;
    let confirmaveis = 0;
    let optedOut = 0;
    for (const lead of leads) {
      const digits = String(lead.whatsapp ?? lead.phone ?? "").replace(/\D/g, "");
      if (digits.length >= 10 && digits.length <= 15 && !/^0+$/.test(digits)) {
        withPhone++;
        if (lead.whatsapp_opt_out) {
          optedOut++;
        } else if (
          !lead.whatsapp_opt_in ||
          !lead.whatsapp_opt_in_at ||
          !String(lead.whatsapp_consent_source ?? "").trim() ||
          !String(lead.whatsapp_consent_purpose ?? "").trim()
        ) {
          missingOptIn++;
          if (!foiColetado(lead)) confirmaveis++;
        }
      }
    }
    return {
      total: leads.length,
      withPhone,
      withoutPhone: Math.max(0, leads.length - withPhone),
      missingOptIn,
      confirmaveis,
      optedOut,
    };
  }, [leads]);

  const connectedDispatchChips = useMemo(
    () =>
      chips.filter((c) => c.funcao === "disparo" && c.status === "conectado" && Boolean(c.numero)),
    [chips],
  );

  const insertVariable = (variable: string) => {
    setMessage((prev) => `${prev}${prev.endsWith(" ") || prev === "" ? "" : " "}{${variable}}`);
  };

  const handleSubmit = async () => {
    if (!campaignName.trim()) {
      toast.error("Informe um nome para a campanha de disparo.");
      return;
    }
    if (!message.trim()) {
      toast.error("Escreva a mensagem que será enviada.");
      return;
    }
    if (connectedDispatchChips.length === 0) {
      toast.error(
        "Nenhum chip de disparo conectado. Conecte um chip com função 'Disparo' na aba WhatsApp > Conexão.",
      );
      return;
    }
    if (releaseNow && releaseReason.trim().length < 10) {
      toast.error("Informe um motivo de liberação com pelo menos 10 caracteres.");
      return;
    }

    setSubmitting(true);
    try {
      const context = await getLeadWorkspaceContext();

      if (confirmOptIn && stats.confirmaveis > 0) {
        const idsToOptIn = leads
          .filter((l) => {
            const digits = String(l.whatsapp ?? l.phone ?? "").replace(/\D/g, "");
            return (
              digits.length >= 10 &&
              digits.length <= 15 &&
              !/^0+$/.test(digits) &&
              !l.whatsapp_opt_out &&
              !l.whatsapp_opt_in &&
              !foiColetado(l)
            );
          })
          .map((l) => l.id);

        if (idsToOptIn.length > 0) {
          const { error: optInError } = await supabase
            .from("leads")
            .update({
              whatsapp_opt_in: true,
              whatsapp_opt_in_at: new Date().toISOString(),
              whatsapp_consent_source: "acao_lote_leads",
              whatsapp_consent_purpose: "prospeccao_comercial",
              updated_at: new Date().toISOString(),
            })
            .in("id", idsToOptIn)
            .eq("org_id", context.orgId);
          if (optInError) throw optInError;
        }
      }

      const firstCity = leads.find((l) => l.city)?.city ?? "";
      const firstNiche = leads.find((l) => l.category)?.category ?? "";
      const { data: createdList, error: listError } = await supabase
        .from("lead_lists")
        .insert({
          name: campaignName.trim(),
          city: firstCity,
          niche: firstNiche,
          user_id: context.userId,
          org_id: context.orgId,
        })
        .select("id")
        .single();
      if (listError || !createdList)
        throw listError ?? new Error("Falha ao criar lista do disparo.");

      await adicionarLeadsALista(
        createdList.id,
        leads.map((l) => l.id),
      );

      const draft = await criarRascunhoCampanhaWa({
        name: campaignName.trim(),
        listId: createdList.id,
        message: message.trim(),
        campaignType: "prospeccao",
        timezone: "America/Sao_Paulo",
      });

      const prep = await prepararCampanhaWa({
        campaignId: draft.id,
        purpose: "prospeccao",
        timezone: "America/Sao_Paulo",
      });

      if (releaseNow && prep.queued > 0) {
        await liberarDisparoCampanhaWa(draft.id, releaseReason.trim());
        toast.success(
          `Disparo liberado com rodízio em ${connectedDispatchChips.length} chip(s): ${prep.queued} mensagem(ns) na fila${
            prep.blocked > 0 ? `, ${prep.blocked} bloqueada(s)` : ""
          }.`,
        );
      } else {
        toast.success(`Campanha preparada: ${prep.queued} na fila, ${prep.blocked} bloqueada(s).`);
      }

      await onDispatched();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao criar disparo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-home-border bg-home-background text-white sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Send className="size-4 text-home-orange" />
            <span>Disparar mensagem WhatsApp ({leadIds.length} lead(s))</span>
            <HelpTip id="leads_disparo_lote" />
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-home-muted">
            <Loader2 className="mr-2 size-4 animate-spin" /> Carregando leads e chips...
          </div>
        ) : (
          <div className="space-y-4 text-xs">
            {/* Status do Rodízio de Chips */}
            <div
              className={`rounded-xl border p-3 ${
                connectedDispatchChips.length > 0
                  ? "border-emerald-500/30 bg-emerald-500/10"
                  : "border-rose-500/30 bg-rose-500/10"
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-white">
                <Smartphone className="size-4 text-emerald-400" />
                {connectedDispatchChips.length > 0
                  ? `Rodízio ativo: ${connectedDispatchChips.length} chip(s) de disparo conectado(s)`
                  : "Nenhum chip de disparo conectado"}
              </div>
              <p className="mt-1 text-[11px] text-home-muted">
                {connectedDispatchChips.length > 0
                  ? `Os envios serão distribuídos automaticamente entre: ${connectedDispatchChips
                      .map((c) => `${c.nome}${c.numero ? ` (${c.numero})` : ""}`)
                      .join(", ")}.`
                  : "Conecte pelo menos 1 chip com função 'Disparo' em WhatsApp > Conexão para liberar envios."}
              </p>
            </div>

            {/* Resumo dos Leads */}
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-home-border bg-home-surface/50 p-3 text-center">
              <div>
                <div className="text-base font-bold text-white">{stats.withPhone}</div>
                <div className="text-[10px] text-home-muted">Com telefone válido</div>
              </div>
              <div>
                <div className="text-base font-bold text-amber-400">{stats.missingOptIn}</div>
                <div className="text-[10px] text-home-muted">Sem opt-in ainda</div>
              </div>
              <div>
                <div className="text-base font-bold text-rose-400">{stats.withoutPhone}</div>
                <div className="text-[10px] text-home-muted">Sem número</div>
              </div>
            </div>

            {/* Nome da Campanha */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-home-muted">Nome da campanha</label>
              <input
                type="text"
                value={campaignName}
                onChange={(event) => setCampaignName(event.target.value)}
                className="h-9.5 w-full rounded-xl border border-home-border bg-home-surface px-3 text-xs text-white outline-none focus:border-home-orange"
              />
            </div>

            {/* Mensagem */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-home-muted">Mensagem</label>
                <div className="flex flex-wrap gap-1">
                  {["nome", "empresa", "cargo", "telefone"].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => insertVariable(v)}
                      className="rounded-md border border-home-border bg-home-surface px-1.5 py-0.5 text-[10px] font-semibold text-cyan-400 hover:bg-home-surface-strong"
                    >
                      {`{${v}}`}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={4}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                className="w-full rounded-xl border border-home-border bg-home-surface p-3 text-xs text-white outline-none focus:border-home-orange"
              />
            </div>

            {/* Consentimento Opt-in */}
            {stats.confirmaveis > 0 ? (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <input
                  type="checkbox"
                  checked={confirmOptIn}
                  onChange={(event) => setConfirmOptIn(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-home-border bg-home-surface text-home-orange"
                />
                <span className="space-y-0.5">
                  <span className="flex items-center gap-1.5 font-bold text-amber-200">
                    <AlertTriangle className="size-3.5 text-amber-400" />
                    Confirmar opt-in WhatsApp de {stats.confirmaveis} lead(s)
                  </span>
                  <span className="block text-[11px] text-amber-200/80">
                    Necessário para que estes leads entrem na fila de disparo sem serem bloqueados.
                  </span>
                </span>
              </label>
            ) : null}

            {/* Liberar imediatamente */}
            <div className="space-y-2 rounded-xl border border-home-border bg-home-surface/40 p-3">
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-white">
                <input
                  type="checkbox"
                  checked={releaseNow}
                  onChange={(event) => setReleaseNow(event.target.checked)}
                  className="size-4 rounded border-home-border bg-home-surface text-home-orange"
                />
                <span>Liberar disparo imediatamente após preparar fila</span>
              </label>
              {releaseNow ? (
                <input
                  type="text"
                  value={releaseReason}
                  onChange={(event) => setReleaseReason(event.target.value)}
                  placeholder="Motivo da liberação (mín. 10 caracteres)"
                  className="h-8.5 w-full rounded-lg border border-home-border bg-home-surface px-3 text-[11px] text-white outline-none focus:border-home-orange"
                />
              ) : null}
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="h-9 rounded-xl border border-home-border px-4 text-xs font-semibold text-home-muted hover:text-white disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={
              loading || submitting || stats.withPhone === 0 || connectedDispatchChips.length === 0
            }
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-home-orange px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="size-3.5" />
            )}
            {submitting ? "Preparando disparo..." : "Preparar e disparar"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
