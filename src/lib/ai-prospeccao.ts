import { supabase } from "@/integrations/supabase/client";
import { mensagemDaEdge } from "@/lib/edge-error";

export interface SdrAutonomoConfig {
  sdr_name: string;
  company_offer: string;
  tone: "consultivo" | "direto" | "amigavel" | "executivo";
  qualification_questions: string;
  objections: string;
  notify_mode: "round_robin" | "specific";
  notify_seller_id?: string | null;
}

export interface LaunchAiCampaignInput {
  orgId: string;
  listId: string;
  leadIds?: string[];
  campaignName: string;
  initialMessage: string;
  aiPrompt: string;
  aiMaxTurns?: number;
  dispatchIntervalSeconds?: number;
  dailyLimitPerChip?: number;
  allowedInstanceIds?: string[];
  sdrConfig?: Partial<SdrAutonomoConfig>;
  sendWindowStart?: string;
  sendWindowEnd?: string;
  grantOptIn?: boolean;
  consentSource?: string;
}

export interface LaunchAiCampaignResult {
  campaignId: string;
  optInGranted: number;
  queued: number;
  blocked: number;
}

export const DEFAULT_AI_INITIAL_MESSAGE =
  "Olá! Vi a {{empresa}} e queria mostrar como podemos ajudar a gerar mais clientes e agendamentos no seu negócio. Posso te explicar rapidamente?";

export const DEFAULT_SDR_CONFIG: SdrAutonomoConfig = {
  sdr_name: "Ana (SDR)",
  company_offer: "Captação e qualificação automática de clientes B2B com IA",
  tone: "consultivo",
  qualification_questions:
    "1) Hoje vocês já investem em captação de novos clientes? 2) Quem decide sobre novos projetos comerciais?",
  objections:
    "Se perguntar preço, explicar que depende da demanda e sugerir uma demonstração rápida de 10 minutos.",
  notify_mode: "round_robin",
  notify_seller_id: null,
};

export const DEFAULT_AI_SDR_PROMPT =
  "Você é um SDR Autônomo consultivo. Conduza toda a qualificação e negociação inicial de forma cordial e objetiva, respondendo dúvidas e avançando o lead para proposta ou reunião.";

async function invokeCampaignControl(
  orgId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("wa-campaign-control", {
    body: { ...body, org_id: orgId },
  });
  if (error) {
    throw new Error(await mensagemDaEdge(error, "O motor de campanhas não respondeu."));
  }
  if (!data || typeof data !== "object") {
    throw new Error("Resposta inválida do motor de campanhas.");
  }
  return data as Record<string, unknown>;
}

/**
 * Orquestra em 1 clique o fluxo completo de Prospecção com IA:
 * 1) Concede opt-in B2B aos leads da lista (se autorizado)
 * 2) Cria campanha WhatsApp vinculada ao Agente IA (ai_auto_reply = true)
 * 3) Prepara a fila de envios (wa_envios)
 * 4) Libera imediatamente para o rodízio de chips (wa-send-worker)
 *
 * Se 3 ou 4 falharem, o rascunho é cancelado: cada nova tentativa cria outra campanha, e duas
 * filas para a mesma lista enviariam a mesma mensagem duas vezes.
 */
export async function launchAiWhatsAppCampaign(
  input: LaunchAiCampaignInput,
): Promise<LaunchAiCampaignResult> {
  let leadIds = input.leadIds ?? [];
  if (leadIds.length === 0 && input.grantOptIn !== false) {
    const { data: rows } = await supabase
      .from("leads")
      .select("id")
      .eq("org_id", input.orgId)
      .eq("list_id", input.listId);
    leadIds = (rows ?? []).map((r) => String((r as { id: string }).id));
  }

  let optInGranted = 0;
  if (input.grantOptIn !== false && leadIds.length > 0) {
    const { data: granted, error: optErr } = await supabase.rpc(
      "wa_grant_prospeccao_optin" as never,
      {
        p_org: input.orgId,
        p_lead_ids: leadIds,
        p_source: input.consentSource ?? "prospeccao_ia_google_maps",
      } as never,
    );
    if (optErr) throw optErr;
    optInGranted = Number(granted ?? 0);
  }

  const created = await invokeCampaignControl(input.orgId, {
    action: "create_draft",
    name: input.campaignName,
    list_id: input.listId,
    message: input.initialMessage,
    campaign_type: "prospeccao",
    ai_auto_reply: true,
    ai_prompt: input.aiPrompt,
    ai_max_turns: input.aiMaxTurns ?? 8,
    ai_target_stage: "enriched",
    dispatch_interval_seconds: input.dispatchIntervalSeconds ?? 180,
    daily_limit_per_chip: input.dailyLimitPerChip ?? 40,
    allowed_instance_ids:
      input.allowedInstanceIds && input.allowedInstanceIds.length > 0
        ? input.allowedInstanceIds
        : undefined,
    sdr_config: input.sdrConfig,
    send_window_start: input.sendWindowStart,
    send_window_end: input.sendWindowEnd,
  });

  const campaign = created.campaign as { id?: string; campaign_id?: string } | undefined;
  const campaignId = campaign?.campaign_id ?? campaign?.id;
  if (!campaignId) {
    throw new Error("Campanha criada sem identificador retornado.");
  }

  try {
    const prepared = await invokeCampaignControl(input.orgId, {
      action: "prepare",
      campaign_id: campaignId,
      purpose: input.consentSource ?? "prospeccao_ia_google_maps",
    });
    const row = (Array.isArray(prepared.result) ? prepared.result[0] : prepared.result) as
      { queued_count?: unknown; blocked_count?: unknown } | undefined;
    const queued = Number(row?.queued_count ?? 0);
    const blocked = Number(row?.blocked_count ?? 0);
    if (queued === 0) {
      throw new Error(
        `Nenhuma mensagem entrou na fila (${blocked} contato(s) bloqueado(s) por telefone ou consentimento). Nada foi enviado.`,
      );
    }

    await invokeCampaignControl(input.orgId, {
      action: "release_dispatch",
      campaign_id: campaignId,
      reason: "Prospecção Automática com IA iniciada em 1 clique",
    });

    return { campaignId, optInGranted, queued, blocked };
  } catch (error) {
    await invokeCampaignControl(input.orgId, {
      action: "cancel",
      campaign_id: campaignId,
      reason: "Falha ao preparar ou liberar o disparo",
    }).catch(() => undefined);
    throw error;
  }
}
