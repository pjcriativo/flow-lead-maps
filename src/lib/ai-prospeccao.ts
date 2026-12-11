import { supabase } from "@/integrations/supabase/client";

export interface LaunchAiCampaignInput {
  orgId: string;
  listId: string;
  leadIds?: string[];
  campaignName: string;
  initialMessage: string;
  aiPrompt: string;
  aiMaxTurns?: number;
  grantOptIn?: boolean;
  consentSource?: string;
}

export interface LaunchAiCampaignResult {
  campaignId: string;
  optInGranted: number;
  preparedResult: Record<string, unknown>;
}

export const DEFAULT_AI_INITIAL_MESSAGE =
  "Olá! Vi a {{empresa}} em {{cidade}} e queria mostrar como podemos ajudar a gerar mais clientes e agendamentos no seu negócio. Posso te explicar rapidamente?";

export const DEFAULT_AI_SDR_PROMPT =
  "Você é um SDR consultivo da empresa. Cumprimente de forma cordial, entenda a necessidade do cliente em até 2 perguntas curtas e encaminhe para reunião/proposta com o vendedor no CRM.";

async function invokeCampaignControl(
  orgId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("wa-campaign-control", {
    body: { ...body, org_id: orgId },
  });
  if (error) throw error;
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
    ai_max_turns: input.aiMaxTurns ?? 6,
    ai_target_stage: "responded",
  });

  const campaign = created.campaign as { id?: string } | undefined;
  const campaignId = campaign?.id;
  if (!campaignId) {
    throw new Error("Campanha criada sem identificador retornado.");
  }

  const preparedResult = await invokeCampaignControl(input.orgId, {
    action: "prepare",
    campaign_id: campaignId,
    purpose: input.consentSource ?? "prospeccao_ia_google_maps",
  });

  await invokeCampaignControl(input.orgId, {
    action: "release_dispatch",
    campaign_id: campaignId,
    reason: "Prospecção Automática com IA iniciada em 1 clique",
  });

  return {
    campaignId,
    optInGranted,
    preparedResult,
  };
}
