// Pedido de descadastro e mensagem digitada pelo dono no aparelho. Funções puras sobre o cliente
// do banco, em módulo próprio para serem testadas sem subir a Edge.
import { pedidoDeSaida } from "./wa-recusa.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

function trecho(texto: string, max = 140): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  return limpo.length > max ? `${limpo.slice(0, max - 1)}…` : limpo;
}

/**
 * A pessoa pediu para não receber mais mensagens. Vale com ou sem IA na conversa: marca o lead,
 * move para "perdido", pausa a IA e deixa nota. O worker de envio já bloqueia lead descadastrado.
 * Devolve true quando o texto era um pedido de saída.
 */
export async function registrarPedidoDeSaida(
  admin: Admin,
  input: { orgId: string; conversaId: string; leadId: string | null; texto: string },
): Promise<boolean> {
  if (!input.texto || !pedidoDeSaida(input.texto)) return false;
  const agora = new Date().toISOString();
  let jaDescadastrado = false;
  if (input.leadId) {
    const { data: atual } = await admin
      .from("leads")
      .select("whatsapp_opt_out")
      .eq("id", input.leadId)
      .eq("org_id", input.orgId)
      .maybeSingle();
    jaDescadastrado = atual?.whatsapp_opt_out === true;
    await admin
      .from("leads")
      .update({ whatsapp_opt_out: true, whatsapp_opt_out_at: agora })
      .eq("id", input.leadId)
      .eq("org_id", input.orgId);
    await admin.rpc("wa_ai_move_lead_kanban", {
      p_org: input.orgId,
      p_lead_id: input.leadId,
      p_status: "lost",
      p_conversa_id: input.conversaId,
      p_nota: `Opt-out solicitado: "${trecho(input.texto)}"`,
    });
    // Reunião marcada: os lembretes ao cliente param e o registro fica na conversa e no compromisso.
    await admin.rpc("agenda_parar_lembretes_lead", {
      p_org: input.orgId,
      p_lead_id: input.leadId,
      p_motivo: "descadastro",
    });
  }
  await admin
    .from("wa_conversas")
    .update({ ai_paused: true, updated_at: agora })
    .eq("id", input.conversaId)
    .eq("org_id", input.orgId);
  await admin.from("wa_conversa_notas").insert({
    org_id: input.orgId,
    conversa_id: input.conversaId,
    author_id: null,
    // Cada pedido deixa a própria nota, mesmo com o contato já descadastrado antes.
    body: `[Descadastro] Pediu para não receber mais mensagens: "${trecho(input.texto, 100)}"${jaDescadastrado ? " (contato já estava descadastrado)" : ""}`,
  });
  return true;
}

/**
 * Mensagem que saiu do aparelho sem passar pelo sistema: entra no histórico e a IA é pausada,
 * como quando o vendedor responde pela tela. `jaGravada` diz se o id já existe (eco do que nós
 * mesmos enviamos).
 */
export async function registrarMensagemDoDono(
  admin: Admin,
  input: {
    orgId: string;
    instanciaId: string;
    userId: string | null;
    conversaId: string;
    remoteId: string;
    phone: string | null;
    externalId: string;
    text: string | null;
    type: string;
    occurredAt: string;
  },
): Promise<void> {
  const agora = new Date().toISOString();
  const { error } = await admin.from("wa_mensagens").insert({
    user_id: input.userId,
    org_id: input.orgId,
    instancia_id: input.instanciaId,
    conversa_id: input.conversaId,
    numero: input.phone ?? input.remoteId,
    remote_contact_id: input.remoteId,
    direcao: "out",
    tipo: input.type,
    texto: input.text,
    externo_id: input.externalId,
    status: "sent",
    lida: true,
    criado_em: input.occurredAt,
  });
  // 23505 = a mesma mensagem chegou duas vezes; segue e garante a pausa.
  if (error && error.code !== "23505") throw new Error(`registro_falhou:${error.code ?? "erro"}`);
  await admin
    .from("wa_conversas")
    .update({ ai_paused: true, last_outbound_at: agora, updated_at: agora })
    .eq("id", input.conversaId)
    .eq("org_id", input.orgId)
    .eq("ai_enabled", true);
}
