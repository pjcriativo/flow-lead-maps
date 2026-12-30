// Atendimento receptivo: quem chama primeiro. Separado da prospecção ativa, desligado por padrão.
// Só assume conversa nova, iniciada pela própria pessoa; nunca uma que já teve envio, campanha ou
// atendimento humano. A resposta em si é do mesmo agente (wa-ai-sdr).
import { finalDoNumero } from "../../../src/lib/prospeccao.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type ConversaReceptiva = {
  ai_enabled: boolean;
  ai_paused: boolean;
  ai_turns_count: number | null;
  campanha_id: string | null;
  last_outbound_at: string | null;
  atendimento_humano_desde: string | null;
  normalized_phone: string | null;
};

/** `proibidos`: chips da conta e celulares de alerta. `somente`: modo de teste. */
export function podeAtenderReceptivo(
  c: ConversaReceptiva,
  somente: string[],
  proibidos: (string | null)[],
): boolean {
  if (c.ai_enabled || c.ai_paused || c.campanha_id || c.last_outbound_at) return false;
  if (c.atendimento_humano_desde || (c.ai_turns_count ?? 0) > 0) return false;
  const fim = finalDoNumero(c.normalized_phone);
  if (fim.length < 8) return false;
  if (proibidos.some((n) => finalDoNumero(n) === fim)) return false;
  return !somente.length || somente.some((n) => finalDoNumero(n) === fim);
}

export function promptReceptivo(promptDoAgente: string, regras: Record<string, unknown>): string {
  const t = (k: string) => (typeof regras[k] === "string" ? (regras[k] as string).trim() : "");
  return [
    promptDoAgente,
    "ATENDIMENTO RECEPTIVO: a pessoa chamou primeiro. Não aborde como prospecção; entenda o que ela precisa.",
    t("boasVindas") ? `Na primeira resposta, receba assim: ${t("boasVindas")}` : null,
    t("duvidas")
      ? `Dúvidas frequentes (responda só com o que está aqui; fora disso, é caso para uma pessoa):\n${t("duvidas")}`
      : null,
    t("perguntas")
      ? `Perguntas de qualificação (uma por vez, no máximo 3): ${t("perguntas")}`
      : null,
    regras.agendar === false
      ? "Não ofereça nem confirme horários; quem combina é uma pessoa."
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function ativarReceptivo(
  admin: Db,
  p: { orgId: string; instanciaId: string; userId: string | null; conversaId: string },
): Promise<boolean> {
  const { data: cfg } = await admin
    .from("prospeccao_config")
    .select("receptivo_ativo,receptivo_agente_id,receptivo_numeros,receptivo_regras")
    .eq("org_id", p.orgId)
    .maybeSingle();
  if (!cfg?.receptivo_ativo || !cfg.receptivo_agente_id) return false;
  const [{ data: conversa }, { data: chips }, { data: membros }] = await Promise.all([
    admin
      .from("wa_conversas")
      .select(
        "ai_enabled,ai_paused,ai_turns_count,campanha_id,last_outbound_at,atendimento_humano_desde,normalized_phone,contact_name,lead_id",
      )
      .eq("id", p.conversaId)
      .eq("org_id", p.orgId)
      .maybeSingle(),
    admin.from("wa_instancias").select("id,numero,is_notification_chip").eq("org_id", p.orgId),
    admin.from("memberships").select("whatsapp_notificacao").eq("org_id", p.orgId),
  ]);
  if (!conversa) return false;
  const chip = (chips ?? []).find((c: { id: string }) => c.id === p.instanciaId);
  if (!chip || chip.is_notification_chip || !p.userId) return false;
  const proibidos = [
    ...(chips ?? []).map((c: { numero: string | null }) => c.numero),
    ...(membros ?? []).map((m: { whatsapp_notificacao: string | null }) => m.whatsapp_notificacao),
  ];
  if (!podeAtenderReceptivo(conversa, cfg.receptivo_numeros ?? [], proibidos)) return false;

  const { data: agente } = await admin
    .from("wa_agentes_conta")
    .select("id,prompt,versao")
    .eq("id", cfg.receptivo_agente_id)
    .eq("org_id", p.orgId)
    .maybeSingle();
  if (!agente) return false;

  let leadId: string | null = conversa.lead_id;
  const fim = finalDoNumero(conversa.normalized_phone);
  if (!leadId) {
    const { data: achado } = await admin
      .from("leads")
      .select("id")
      .eq("org_id", p.orgId)
      .or(`whatsapp.like.%${fim},phone.like.%${fim}`)
      .limit(1)
      .maybeSingle();
    leadId = achado?.id ?? null;
  }
  if (leadId) {
    const { data: lead } = await admin
      .from("leads")
      .select("whatsapp_opt_out")
      .eq("id", leadId)
      .eq("org_id", p.orgId)
      .maybeSingle();
    if (lead?.whatsapp_opt_out) return false;
  } else {
    const { data: criado, error } = await admin
      .from("leads")
      .insert({
        org_id: p.orgId,
        user_id: p.userId,
        business_name: conversa.contact_name || `Contato final ${fim.slice(-4)}`,
        whatsapp: conversa.normalized_phone,
        has_phone: true,
        origem_fonte: "whatsapp",
        origem_estrategia: "receptivo",
      })
      .select("id")
      .single();
    if (error) console.error("receptivo lead", error.code);
    leadId = criado?.id ?? null;
  }

  const { data: ligada, error } = await admin
    .from("wa_conversas")
    .update({
      ai_enabled: true,
      ai_prompt: promptReceptivo(agente.prompt, cfg.receptivo_regras ?? {}),
      ai_agente_id: agente.id,
      ai_agente_versao: agente.versao,
      ...(leadId ? { lead_id: leadId } : {}),
    })
    .eq("id", p.conversaId)
    .eq("org_id", p.orgId)
    .eq("ai_enabled", false)
    .select("id");
  if (error) {
    console.error("receptivo conversa", error.code);
    return false;
  }
  return Boolean(ligada?.length);
}
