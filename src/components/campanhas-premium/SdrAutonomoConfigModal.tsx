import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  Clock,
  Save,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getActiveOrganizationContext } from "@/lib/active-organization";
import { HelpTip } from "@/components/ui/help-tip";
import type { SdrAutonomoConfig } from "@/lib/ai-prospeccao";

export interface SdrModalState {
  initialMessage: string;
  sdrConfig: SdrAutonomoConfig;
  dispatchIntervalSeconds: number;
  dailyLimitPerChip: number;
  sendWindowStart: string;
  sendWindowEnd: string;
  allowedInstanceIds: string[];
}

interface ChipRow {
  id: string;
  nome: string;
  numero: string | null;
  status: string;
  is_notification_chip?: boolean;
}

interface SellerRow {
  user_id: string;
  papel: string;
  whatsapp_notificacao: string;
  receber_alertas_wa: boolean;
  nome: string;
}

interface SdrAutonomoConfigModalProps {
  open: boolean;
  value: SdrModalState;
  onChange: (next: SdrModalState) => void;
  onClose: () => void;
}

const TIMER_PRESETS = [
  { label: "30s", seconds: 30 },
  { label: "1 min", seconds: 60 },
  { label: "3 min ★", seconds: 180 },
  { label: "5 min ★", seconds: 300 },
  { label: "10 min", seconds: 600 },
];

const VARIABLES = ["{{empresa}}", "{{nome}}", "{{cargo}}", "{{telefone}}"];

export function SdrAutonomoConfigModal({
  open,
  value,
  onChange,
  onClose,
}: SdrAutonomoConfigModalProps) {
  const [tab, setTab] = useState<"sdr" | "timer" | "vendedores">("sdr");
  const [chips, setChips] = useState<ChipRow[]>([]);
  const [sellers, setSellers] = useState<SellerRow[]>([]);
  const [savingSellerId, setSavingSellerId] = useState<string | null>(null);
  const [savingNotifChipId, setSavingNotifChipId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      try {
        const org = await getActiveOrganizationContext();
        const [{ data: chipRows }, { data: memberRows }] = await Promise.all([
          supabase
            .from("wa_instancias")
            .select("id,nome,numero,status,is_notification_chip")
            .eq("org_id", org.orgId)
            .is("deleted_at", null)
            .order("atualizado_em", { ascending: false })
            .limit(20),
          supabase
            .from("memberships")
            .select("user_id,papel,whatsapp_notificacao,receber_alertas_wa")
            .eq("org_id", org.orgId)
            .limit(30),
        ]);
        if (!active) return;
        setChips((chipRows ?? []) as unknown as ChipRow[]);
        const members = (memberRows ?? []) as unknown as Array<{
          user_id: string;
          papel: string;
          whatsapp_notificacao?: string | null;
          receber_alertas_wa?: boolean | null;
        }>;
        const userIds = members.map((m) => m.user_id);
        const profileMap = new Map<string, { full_name?: string | null; email?: string | null }>();
        if (userIds.length > 0) {
          const { data: profRows } = await supabase
            .from("profiles")
            .select("id,full_name,email")
            .in("id", userIds);
          for (const p of (profRows ?? []) as Array<{
            id: string;
            full_name?: string | null;
            email?: string | null;
          }>) {
            profileMap.set(p.id, p);
          }
        }
        const mappedSellers: SellerRow[] = members.map((m) => {
          const prof = profileMap.get(m.user_id);
          return {
            user_id: m.user_id,
            papel: m.papel,
            whatsapp_notificacao: m.whatsapp_notificacao ?? "",
            receber_alertas_wa: m.receber_alertas_wa !== false,
            nome: prof?.full_name || prof?.email || "Vendedor",
          };
        });
        setSellers(mappedSellers);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const isAggressiveTimer = value.dispatchIntervalSeconds < 120;

  const updateSdr = (patch: Partial<SdrAutonomoConfig>) => {
    onChange({ ...value, sdrConfig: { ...value.sdrConfig, ...patch } });
  };

  const toggleAllowedChip = (chipId: string) => {
    const exists = value.allowedInstanceIds.includes(chipId);
    const next = exists
      ? value.allowedInstanceIds.filter((id) => id !== chipId)
      : [...value.allowedInstanceIds, chipId];
    onChange({ ...value, allowedInstanceIds: next });
  };

  const handleSaveSeller = async (seller: SellerRow) => {
    setSavingSellerId(seller.user_id);
    try {
      const org = await getActiveOrganizationContext();
      const digits = seller.whatsapp_notificacao.replace(/\D/g, "");
      const { data: saved, error } = await supabase.rpc(
        "wa_update_seller_notification" as never,
        {
          p_org: org.orgId,
          p_user_id: seller.user_id,
          p_whatsapp: digits || null,
          p_enabled: seller.receber_alertas_wa,
        } as never,
      );
      if (error || !saved) {
        throw error ?? new Error("Não foi possível atualizar o WhatsApp deste vendedor.");
      }
      toast.success(`WhatsApp de ${seller.nome} salvo.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar vendedor.");
    } finally {
      setSavingSellerId(null);
    }
  };

  const handleSetNotificationChip = async (chipId: string) => {
    setSavingNotifChipId(chipId);
    try {
      const org = await getActiveOrganizationContext();
      await supabase
        .from("wa_instancias")
        .update({ is_notification_chip: false } as never)
        .eq("org_id", org.orgId);
      const { error } = await supabase
        .from("wa_instancias")
        .update({ is_notification_chip: true } as never)
        .eq("org_id", org.orgId)
        .eq("id", chipId);
      if (error) throw error;
      setChips((prev) => prev.map((c) => ({ ...c, is_notification_chip: c.id === chipId })));
      toast.success("Chip notificador oficial da empresa atualizado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao definir chip notificador.");
    } finally {
      setSavingNotifChipId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0d111a] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">
                  Configurar SDR Autônomo &amp; Rodízio
                </h2>
                <HelpTip id="sdr_autonomo" />
              </div>
              <p className="text-xs text-slate-400">
                O SDR conduz a qualificação no WhatsApp, move para Qualificação e notifica o
                vendedor.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Abas minimalistas */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-slate-800 bg-slate-950/50 px-5 py-2.5">
          {(
            [
              { key: "sdr", label: "SDR & Roteiro", icon: Bot },
              { key: "timer", label: "Timer & Chips", icon: Clock },
              { key: "vendedores", label: "Vendedores & Alertas", icon: Users },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  tab === item.key
                    ? "bg-orange-500 text-white"
                    : "text-slate-400 hover:bg-slate-800/80 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Conteúdo rolável */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {tab === "sdr" && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-400">
                    Nome do SDR Autônomo
                  </label>
                  <input
                    value={value.sdrConfig.sdr_name}
                    onChange={(e) => updateSdr({ sdr_name: e.target.value })}
                    placeholder="Ex: Ana (SDR)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-400">
                    Tom de Voz
                  </label>
                  <select
                    value={value.sdrConfig.tone}
                    onChange={(e) =>
                      updateSdr({
                        tone: e.target.value as SdrAutonomoConfig["tone"],
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  >
                    <option value="consultivo">Consultivo (Recomendado)</option>
                    <option value="direto">Direto ao ponto</option>
                    <option value="amigavel">Amigável / Próximo</option>
                    <option value="executivo">Executivo / Formal</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-400">
                  Oferta / Serviço da Empresa
                </label>
                <input
                  value={value.sdrConfig.company_offer}
                  onChange={(e) => updateSdr({ company_offer: e.target.value })}
                  placeholder="O que você vende e qual o principal benefício"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-slate-400">Mensagem Inicial no WhatsApp</label>
                  <div className="flex flex-wrap gap-1">
                    {VARIABLES.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...value,
                            initialMessage: `${value.initialMessage} ${v}`.trim(),
                          })
                        }
                        className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-orange-300 hover:bg-slate-700"
                      >
                        +{v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={value.initialMessage}
                  onChange={(e) => onChange({ ...value, initialMessage: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-400">
                  Roteiro de Qualificação (perguntas-chave)
                  <HelpTip id="sdr_roteiro" />
                </label>
                <textarea
                  rows={2}
                  value={value.sdrConfig.qualification_questions}
                  onChange={(e) => updateSdr({ qualification_questions: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Como Contornar Objeções Comuns
                </label>
                <textarea
                  rows={2}
                  value={value.sdrConfig.objections}
                  onChange={(e) => updateSdr({ objections: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
            </>
          )}

          {tab === "timer" && (
            <>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                    <Clock className="h-4 w-4 text-orange-400" />
                    Intervalo entre Disparos (Timer)
                    <HelpTip id="timer_rodizio" />
                  </div>
                  <span className="text-xs text-slate-400">
                    Atual:{" "}
                    <strong className="text-white">
                      {value.dispatchIntervalSeconds >= 60
                        ? `${Math.round(value.dispatchIntervalSeconds / 60)} min (${value.dispatchIntervalSeconds}s)`
                        : `${value.dispatchIntervalSeconds}s`}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {TIMER_PRESETS.map((preset) => (
                    <button
                      key={preset.seconds}
                      type="button"
                      onClick={() =>
                        onChange({ ...value, dispatchIntervalSeconds: preset.seconds })
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        value.dispatchIntervalSeconds === preset.seconds
                          ? "bg-orange-500 text-white"
                          : "border border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1">
                    <span className="text-[11px] text-slate-400">Livre (seg):</span>
                    <input
                      type="number"
                      min={1}
                      max={3600}
                      value={value.dispatchIntervalSeconds}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          dispatchIntervalSeconds: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      className="w-16 bg-transparent text-xs font-semibold text-white outline-none"
                    />
                  </div>
                </div>

                {isAggressiveTimer ? (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      Ritmo agressivo selecionado. Nossa recomendação anti-bloqueio é{" "}
                      <strong>3 a 5 minutos entre envios</strong>, mas você tem autonomia total para
                      manter este intervalo.
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Dentro das boas práticas de contingência anti-bloqueio (3 a 5 min
                      recomendado).
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Teto diário por chip</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={value.dailyLimitPerChip}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        dailyLimitPerChip: Math.max(1, Number(e.target.value) || 40),
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Janela Início</label>
                  <input
                    type="time"
                    value={value.sendWindowStart}
                    onChange={(e) => onChange({ ...value, sendWindowStart: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Janela Fim</label>
                  <input
                    type="time"
                    value={value.sendWindowEnd}
                    onChange={(e) => onChange({ ...value, sendWindowEnd: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                  <Smartphone className="h-4 w-4 text-emerald-400" />
                  Chips Permitidos no Rodízio desta Campanha
                  <HelpTip id="chips_selecao" />
                </div>
                <p className="text-[11px] text-slate-400">
                  Se nenhum for marcado, todos os chips saudáveis entram no rodízio. Marque apenas
                  os desejados para isolar testes (ex: final 4998) e proteger o chip comercial.
                </p>
                {chips.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum chip com número encontrado.</p>
                ) : (
                  <div className="space-y-1.5">
                    {chips.map((chip) => {
                      const checked = value.allowedInstanceIds.includes(chip.id);
                      return (
                        <label
                          key={chip.id}
                          className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAllowedChip(chip.id)}
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                            <span className="font-medium text-white">
                              {chip.numero ?? chip.nome}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              ({chip.nome} · ID {chip.id.slice(0, 4)})
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              chip.status === "conectado"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {chip.status}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "vendedores" && (
            <>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                  <Bell className="h-4 w-4 text-orange-400" />
                  Distribuição &amp; Alerta no WhatsApp do Vendedor
                  <HelpTip id="notificacao_vendedores" />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateSdr({ notify_mode: "round_robin", notify_seller_id: null })
                    }
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                      value.sdrConfig.notify_mode === "round_robin"
                        ? "border-emerald-500 bg-emerald-500/10 text-white"
                        : "border-slate-700 bg-slate-950 text-slate-400"
                    }`}
                  >
                    <div className="font-semibold">Rodízio Automático (Round-Robin)</div>
                    <div className="text-[11px] opacity-80">
                      Alterna igualmente entre todos os vendedores com WhatsApp ativo.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSdr({ notify_mode: "specific" })}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                      value.sdrConfig.notify_mode === "specific"
                        ? "border-emerald-500 bg-emerald-500/10 text-white"
                        : "border-slate-700 bg-slate-950 text-slate-400"
                    }`}
                  >
                    <div className="font-semibold">Vendedor Específico</div>
                    <div className="text-[11px] opacity-80">
                      Direciona todas as notificações desta campanha para um vendedor.
                    </div>
                  </button>
                </div>

                {value.sdrConfig.notify_mode === "specific" && (
                  <select
                    value={value.sdrConfig.notify_seller_id ?? ""}
                    onChange={(e) => updateSdr({ notify_seller_id: e.target.value || null })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="">Selecione o vendedor...</option>
                    {sellers.map((s) => (
                      <option key={s.user_id} value={s.user_id}>
                        {s.nome} ({s.whatsapp_notificacao || "sem WhatsApp"})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Chip Oficial da Empresa (Notificador) */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2">
                <div className="text-xs font-medium text-white">
                  WhatsApp Oficial da Empresa (Remetente dos Alertas)
                </div>
                <p className="text-[11px] text-slate-400">
                  Escolha qual chip envia a notificação para os vendedores (evitando bloqueio no
                  WhatsApp pessoal da equipe).
                </p>
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={savingNotifChipId === chip.id}
                      onClick={() => handleSetNotificationChip(chip.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                        chip.is_notification_chip
                          ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
                          : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {chip.is_notification_chip && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {chip.numero ?? chip.nome}
                    </button>
                  ))}
                </div>
              </div>

              {/* Cadastro de WhatsApp dos Vendedores */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
                <div className="text-xs font-medium text-white">
                  WhatsApp dos Vendedores da Organização
                </div>
                {sellers.map((seller) => (
                  <div
                    key={seller.user_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5"
                  >
                    <div className="min-w-[140px]">
                      <div className="text-xs font-medium text-white">{seller.nome}</div>
                      <div className="text-[10px] uppercase text-slate-400">{seller.papel}</div>
                    </div>
                    <div className="flex flex-1 items-center justify-end gap-2">
                      <input
                        value={seller.whatsapp_notificacao}
                        onChange={(e) =>
                          setSellers((prev) =>
                            prev.map((s) =>
                              s.user_id === seller.user_id
                                ? { ...s, whatsapp_notificacao: e.target.value }
                                : s,
                            ),
                          )
                        }
                        placeholder="5541999999999"
                        className="w-40 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={savingSellerId === seller.user_id}
                        onClick={() => handleSaveSeller(seller)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-emerald-300 hover:bg-slate-700"
                      >
                        <Save className="h-3.5 w-3.5" /> Salvar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3.5">
          <span className="text-[11px] text-slate-400">
            Voz / Ligação IA: estrutura reservada para a próxima etapa.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Salvar Configuração
          </button>
        </div>
      </div>
    </div>
  );
}
