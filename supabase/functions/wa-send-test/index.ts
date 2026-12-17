import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { corsHeaders, json as jsonResponse } from "../_shared/cors.ts";
import {
  authorizeWhatsappRequest,
  whatsappAuthorizationFailure,
} from "../_shared/whatsapp-authorization.ts";
import {
  enviarTextoInstancia,
  inicializarCofreWa,
  instanciaDaOrgComToken,
  resolverInstanciaDaOrg,
  sincronizarInstancia,
  statusInstancia,
  waBase,
} from "../_shared/wa.ts";
import { contatoExistente } from "../_shared/whatsapp-conversation.ts";
import { extractProviderMessageId } from "../_shared/whatsapp-delivery-engine.ts";

Deno.serve(async (req) => {
  // Toda resposta leva os headers de CORS do domínio chamador (antes saíam sem origem e o
  // navegador bloqueava a leitura, escondendo o resultado real da operação).
  const json = (body: unknown, status = 200) => jsonResponse(body, status, req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const userClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
  );
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Dados inválidos." }, 422);
  }

  let context;
  try {
    context = await authorizeWhatsappRequest({
      admin,
      userClient,
      requestedOrgId: body.org_id,
      permission: "manage_numbers",
    });
  } catch (error) {
    const failure = whatsappAuthorizationFailure(error);
    return json({ error: failure.message }, failure.status);
  }

  const number = String(body.number || "").replace(/\D/g, "");
  const text = String(body.text || "").trim() || "Teste de conexão do WhatsApp do Flow Business.";
  if (number.length < 12) return json({ error: "Número inválido." }, 422);

  await inicializarCofreWa(admin);
  if (!waBase()) return json({ error: "Integração WhatsApp indisponível." }, 503);
  const scope = { userId: context.userId, orgId: context.orgId };
  // Remetente escolhido na tela. Sem ele, mantém o comportamento antigo (número padrão da org).
  const chosenId = String(body.instancia_id || "");
  const instance = chosenId
    ? await instanciaDaOrgComToken(admin, context.orgId, chosenId)
    : await resolverInstanciaDaOrg(admin, scope, false);
  if (!instance) return json({ error: "Nenhum número autorizado está configurado." }, 409);
  const status = await statusInstancia(instance.token);
  await sincronizarInstancia(admin, instance, status);
  if (!status?.loggedIn) return json({ error: "O número autorizado não está conectado." }, 409);

  const result = await enviarTextoInstancia(instance.token, number, text);
  if (!result.ok) return json({ error: "Não foi possível enviar a mensagem de teste." }, 409);
  // Registra na conversa (um único destinatário; nenhum lead é criado ou alterado).
  const now = new Date().toISOString();
  // Sempre pelo número: a resposta do contato chega como <número>@s.whatsapp.net. Gravar o
  // identificador @lid devolvido no envio abria uma 2ª conversa, sem o SDR ligado.
  // Se o contato já existe neste chip (com ou sem o 9), usa a mesma conversa.
  const conhecido = await contatoExistente(admin, context.orgId, instance.id, number);
  const chat = conhecido?.remoteId ?? `${number}@s.whatsapp.net`;
  const phone = conhecido?.phone ?? number;
  const { data: conversa, error: convError } = await admin
    .from("wa_conversas")
    .upsert(
      {
        org_id: context.orgId,
        instancia_id: instance.id,
        remote_contact_id: chat,
        normalized_phone: phone,
        last_message_at: now,
        last_outbound_at: now,
        last_message_preview: text.slice(0, 120),
        last_message_direction: "out",
        updated_at: now,
        ...(body.ai_assume === true ? { ai_enabled: true, ai_paused: false, ai_turns_count: 0 } : {}),
      },
      { onConflict: "org_id,instancia_id,remote_contact_id" },
    )
    .select("id")
    .single();
  const { error: msgError } = conversa
    ? await admin.from("wa_mensagens").insert({
        org_id: context.orgId,
        user_id: context.userId,
        instancia_id: instance.id,
        conversa_id: conversa.id,
        numero: phone,
        remote_contact_id: chat,
        direcao: "out",
        tipo: "text",
        texto: text,
        externo_id: extractProviderMessageId(result.data),
        status: "sent",
        lida: true,
        criado_em: now,
      })
    : { error: convError };
  if (msgError) console.error("wa-send-test record failed", msgError.code, msgError.message);
  return json({ ok: true, registrado: !msgError, conversa_id: conversa?.id ?? null });
});
