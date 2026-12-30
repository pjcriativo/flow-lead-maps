// Edge: wa-webhook — RECEBE os eventos de mensagem da Evolution GO e grava em wa_mensagens.
// PÚBLICA (verify_jwt=false) porque quem chama é a Evolution, não um usuário. Anti-spoof: exige
// ?k=<WA_WEBHOOK_SECRET> na URL (só a Evolution, configurada por nós, conhece). A org é
// identificada pelo NOME da instância (única por org). Falhas transitórias de persistência
// respondem 503 para que o provedor possa repetir o evento idempotente com segurança.
import { MODELOS_PADRAO, lerConfigAgenteWa } from "../_shared/wa-agente-ia.ts";
import {
  AUDIO_NAO_OUVIDO,
  IMAGEM_NAO_VISTA,
  audioDoEvento,
  descreverImagem,
  imagemDoEvento,
  transcreverAudio,
} from "../_shared/wa-transcricao.ts";
import { guardarMidiaRecebida } from "../_shared/wa-midia-recebida.ts";
import { registrarMensagemDoDono, registrarPedidoDeSaida } from "../_shared/wa-saida.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { corsHeaders, json } from "../_shared/cors.ts";
import { extractProviderMessageId } from "../_shared/whatsapp-delivery-engine.ts";
import { aplicarStatusDoProvedor } from "../_shared/whatsapp-delivery-status.ts";
import {
  contatoExistente,
  inboundIngestParams,
  normalizeInboundWhatsappMessage,
  normalizeOwnWhatsappMessage,
  normalizeReceiptEvent,
  normalizeWhatsappTimestamp,
} from "../_shared/whatsapp-conversation.ts";
import { ativarReceptivo } from "../_shared/receptivo.ts";

function pick(obj: unknown, paths: string[]): unknown {
  for (const p of paths) {
    let cur: unknown = obj;
    let ok = true;
    for (const seg of p.split(".")) {
      if (cur && typeof cur === "object" && seg in cur) {
        cur = (cur as Record<string, unknown>)[seg];
      } else {
        ok = false;
        break;
      }
    }
    if (ok && cur !== undefined && cur !== null) return cur;
  }
  return undefined;
}

function deliveryStatus(
  body: unknown,
  eventName: string,
): "accepted" | "sent" | "delivered" | "read" | "failed" | null {
  const status = String(
    pick(body, ["data.status", "data.Status", "data.update.status", "status", "Status"]) ??
      eventName,
  ).toLowerCase();
  if (/read|played/.test(status)) return "read";
  if (/deliver/.test(status)) return "delivered";
  if (/sent|server.?ack/.test(status)) return "sent";
  if (/accept|pending/.test(status)) return "accepted";
  if (/fail|error|reject/.test(status)) return "failed";
  return null;
}

async function handleWebhook(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json({ ok: false }, 405);
  const url = new URL(req.url);
  const k = url.searchParams.get("k");

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // anti-spoof: o secret vai na PRÓPRIA URL (?k=...) — é o que a Evolution guarda e chama de volta.
  // (Ela não manda header nenhum; header não serviria.) POST sem o ?k certo é rejeitado.
  if (!k || k !== Deno.env.get("WA_WEBHOOK_SECRET")) return json({ ok: false }, 401);

  const raw = await req.text().catch(() => "");
  if (!raw) return json({ ok: true, ignored: "no-body" });
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ ok: true, ignored: "nao-objeto" });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: true, ignored: "nao-json" });
  }

  const data = pick(body, ["data", "Data"]) ?? body;
  const info = pick(data, ["Info", "info", "key"]) ?? data;

  const evento = String(body.event ?? body.Event ?? body.type ?? "").toLowerCase();
  const nomeInstancia = String(
    pick(body, ["instance", "instanceName", "Instance", "name", "Name"]) ?? "",
  );
  if (!nomeInstancia) return json({ ok: true, ignored: "no-instance" });

  const { data: inst } = await admin
    .from("wa_instancias")
    .select("id, user_id, org_id")
    .eq("nome", nomeInstancia)
    .maybeSingle();
  if (!inst?.org_id) return json({ ok: true, ignored: "instancia-desconhecida" });

  const connectionEvent = /connection|instance.?status|status.?instance/.test(evento);
  if (connectionEvent) {
    const rawState = String(
      pick(body, [
        "data.state",
        "data.status",
        "data.connection",
        "state",
        "status",
        "connection",
      ]) ?? "",
    ).toLowerCase();
    const loggedInValue = pick(body, ["data.LoggedIn", "data.loggedIn", "LoggedIn", "loggedIn"]);
    const connectedValue = pick(body, [
      "data.Connected",
      "data.connected",
      "Connected",
      "connected",
    ]);
    const loggedIn =
      typeof loggedInValue === "boolean"
        ? loggedInValue
        : /open|logged.?in|connected/.test(rawState);
    const connected =
      typeof connectedValue === "boolean"
        ? connectedValue
        : loggedIn || /pair|connecting|qr/.test(rawState);
    const providerState = loggedIn
      ? "connected"
      : connected
        ? "pairing"
        : /close|disconnect|logout/.test(rawState)
          ? "disconnected"
          : "unknown";
    const occurredAt = normalizeWhatsappTimestamp(
      pick(body, ["data.timestamp", "timestamp", "date_time"]),
    );
    const { error: observationError } = await admin.rpc("wa_apply_instance_observation", {
      p_org: inst.org_id,
      p_instance: inst.id,
      p_source: "webhook",
      p_observed_at: occurredAt,
      p_provider_status: providerState,
      p_operational_health:
        providerState === "connected"
          ? "healthy"
          : providerState === "unknown"
            ? "unknown"
            : "unavailable",
      p_success: providerState !== "unknown",
      p_error_code: providerState === "unknown" ? "webhook_unknown_state" : null,
      p_number: null,
      p_actor: null,
    });
    if (observationError) {
      console.error("wa-webhook health persistence failed", observationError.code);
      return json({ ok: false, stored: false }, 503);
    }
    return json({ ok: true, stored: true, connection: providerState });
  }

  if (evento === "receipt") {
    // Recibos de entrega/leitura das mensagens ENVIADAS por nós (conversa e campanha). O id do
    // provedor é gravado no envio; um recibo pode chegar milissegundos antes dessa gravação, por
    // isso um id ainda desconhecido é consultado de novo uma vez antes de ser ignorado.
    const recibo = normalizeReceiptEvent(body);
    if ("ignored" in recibo) return json({ ok: true, ignored: recibo.ignored });
    let aplicados = 0;
    let desconhecidos = 0;
    for (const id of recibo.messageIds) {
      let resultado = await aplicarStatusDoProvedor(
        admin,
        inst,
        id,
        recibo.status,
        recibo.occurredAt,
        evento,
      );
      if (resultado === "desconhecido") {
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        resultado = await aplicarStatusDoProvedor(
          admin,
          inst,
          id,
          recibo.status,
          recibo.occurredAt,
          evento,
        );
      }
      if (resultado === "erro") return json({ ok: false, stored: false }, 503);
      if (resultado === "aplicado") aplicados++;
      else desconhecidos++;
    }
    return json({
      ok: true,
      stored: aplicados > 0,
      status: recibo.status,
      aplicados,
      desconhecidos,
    });
  }

  const providerMessageId = extractProviderMessageId(body);
  const providerStatus = deliveryStatus(body, evento);
  if (providerMessageId && providerStatus) {
    const occurredAt = normalizeWhatsappTimestamp(
      pick(body, ["data.timestamp", "data.Timestamp", "timestamp", "date_time"]),
    );
    const resultado = await aplicarStatusDoProvedor(
      admin,
      inst,
      providerMessageId,
      providerStatus,
      occurredAt,
      evento,
    );
    if (resultado === "erro") return json({ ok: false, stored: false }, 503);
    return resultado === "aplicado"
      ? json({ ok: true, stored: true, status: providerStatus })
      : json({ ok: true, ignored: "envio-desconhecido" });
  }

  const propria = normalizeOwnWhatsappMessage(body);
  if (propria) {
    // Digitada no aparelho: entra no histórico e a IA sai da conversa. O eco do que nós mesmos
    // enviamos já está gravado (esperamos o registro terminar antes de decidir).
    const tratar = async () => {
      const existe = async () => {
        const { data } = await admin
          .from("wa_mensagens")
          .select("id")
          .eq("org_id", inst.org_id)
          .eq("instancia_id", inst.id)
          .eq("externo_id", propria.externalId)
          .limit(1)
          .maybeSingle();
        return Boolean(data);
      };
      for (let tentativa = 0; tentativa < 4; tentativa++) {
        if (await existe()) return;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
      if (await existe()) return;
      const conhecido = propria.phone
        ? await contatoExistente(admin, inst.org_id, inst.id, propria.phone)
        : null;
      const { data: conversa } = await admin
        .from("wa_conversas")
        .select("id")
        .eq("org_id", inst.org_id)
        .eq("instancia_id", inst.id)
        .eq("remote_contact_id", conhecido?.remoteId ?? propria.remoteId)
        .maybeSingle();
      if (!conversa) return;
      await registrarMensagemDoDono(admin, {
        orgId: inst.org_id,
        instanciaId: inst.id,
        userId: inst.user_id ?? null,
        conversaId: conversa.id,
        remoteId: conhecido?.remoteId ?? propria.remoteId,
        phone: conhecido?.phone ?? propria.phone,
        externalId: propria.externalId,
        text: propria.text,
        type: propria.type,
        occurredAt: propria.occurredAt,
      });
    };
    const trabalho = tratar().catch((err) =>
      console.error("wa-webhook own message failed", err instanceof Error ? err.message : "erro"),
    );
    // deno-lint-ignore no-explicit-any
    const runtime = (globalThis as any).EdgeRuntime;
    if (runtime && typeof runtime.waitUntil === "function") runtime.waitUntil(trabalho);
    else await trabalho;
    return json({ ok: true, stored: true, own: true });
  }

  const inbound = normalizeInboundWhatsappMessage(body);
  if (!inbound) return json({ ok: true, ignored: "not-supported-inbound", evento });
  // Mesma pessoa com e sem o 9 = uma conversa só.
  if (inbound.phone) {
    const conhecido = await contatoExistente(admin, inst.org_id, inst.id, inbound.phone);
    if (conhecido) {
      inbound.remoteId = conhecido.remoteId;
      inbound.phone = conhecido.phone;
    }
  }

  const { data: ingested, error: ingestError } = await admin.rpc(
    "wa_ingest_inbound_message",
    inboundIngestParams(inst.org_id, inst.id, inbound),
  );
  if (ingestError) {
    console.error("wa-webhook conversation persistence failed", ingestError.code);
    return json({ ok: false, stored: false }, 503);
  }

  const persisted = Array.isArray(ingested) ? ingested[0] : ingested;

  if (persisted?.inserted && persisted?.conversation_id) {
    const { data: convAi } = await admin
      .from("wa_conversas")
      .select("id,ai_enabled,ai_paused,lead_id")
      .eq("id", persisted.conversation_id)
      .eq("org_id", inst.org_id)
      .maybeSingle();

    let iaAtiva = Boolean(convAi?.ai_enabled && !convAi?.ai_paused);
    // Atendimento receptivo: desligado por padrão. Só assume conversa que a pessoa começou.
    if (!iaAtiva && convAi) {
      iaAtiva = await ativarReceptivo(admin, {
        orgId: inst.org_id,
        instanciaId: inst.id,
        userId: inst.user_id ?? null,
        conversaId: convAi.id,
      }).catch((err) => {
        console.error("wa-webhook receptivo failed", err instanceof Error ? err.message : "erro");
        return false;
      });
    }

    // Foto e áudio do cliente entram no histórico sempre (arquivo guardado). Com a IA ligada a
    // leitura/transcrição vem logo abaixo; com a IA pausada fica a nota dizendo que não foi lida.
    if ((inbound.type === "image" || inbound.type === "audio") && persisted.message_id) {
      const midia = await guardarMidiaRecebida(admin, {
        orgId: inst.org_id,
        conversaId: persisted.conversation_id,
        mensagemId: persisted.message_id,
        tipo: inbound.type,
        evento: body,
      }).catch(() => ({ guardada: false as const, motivo: "erro inesperado ao guardar" }));
      const nome = inbound.type === "audio" ? "Áudio" : "Imagem";
      if (!iaAtiva || !midia.guardada) {
        await admin.from("wa_conversa_notas").insert({
          org_id: inst.org_id,
          conversa_id: persisted.conversation_id,
          author_id: null,
          body: midia.guardada
            ? `[Mídia] ${nome} do cliente recebido(a) e guardado(a) no histórico. A IA está pausada: ${inbound.type === "audio" ? "não foi transcrito" : "não foi lida"}.`
            : `[Mídia] ${nome} do cliente recebido(a), mas não foi possível guardar: ${midia.motivo}.`,
        });
      }
    }
    // Sem IA na conversa ninguém mais lê o texto: o descadastro é tratado aqui, não se perde.
    if (!iaAtiva && convAi && inbound.text) {
      await registrarPedidoDeSaida(admin, {
        orgId: inst.org_id,
        conversaId: convAi.id,
        leadId: convAi.lead_id ?? null,
        texto: inbound.text,
      }).catch((err) =>
        console.error("wa-webhook opt-out failed", err instanceof Error ? err.message : "erro"),
      );
    }

    if (iaAtiva) {
      const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
      const workerSecret =
        Deno.env.get("WA_WORKER_SECRET") ??
        Deno.env.get("WA_WEBHOOK_SECRET") ??
        Deno.env.get("CRON_SECRET") ??
        "";
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      if (supabaseUrl && (workerSecret || serviceKey)) {
        // Áudio e imagem viram texto antes do SDR ler. Só com o SDR ativo na conversa (há custo).
        const textoDoContato = async (): Promise<string> => {
          const audio = inbound.type === "audio";
          if (!audio && inbound.type !== "image") return inbound.text ?? "";
          const cfg = await lerConfigAgenteWa(admin);
          const lido = audio
            ? await transcreverAudio(audioDoEvento(body), cfg.chaves.openai, cfg.modeloAudio)
            : await descreverImagem(
                imagemDoEvento(body),
                cfg.chaves.openai,
                cfg.provedor === "openai" ? cfg.modelo : MODELOS_PADRAO.openai,
              );
          const conteudo = lido.ok ? lido.texto : audio ? AUDIO_NAO_OUVIDO : IMAGEM_NAO_VISTA;
          const legenda = audio ? "" : (inbound.text ?? "").trim();
          const texto = audio
            ? conteudo
            : [legenda, `[Imagem] ${conteudo}`].filter(Boolean).join("\n");
          const { error: saveError } = await admin
            .from("wa_mensagens")
            .update({ texto })
            .eq("id", persisted.message_id)
            .eq("org_id", inst.org_id);
          if (saveError) console.error("wa-webhook media text save failed", saveError.code);
          if (!lido.ok) {
            await admin.from("wa_conversa_notas").insert({
              org_id: inst.org_id,
              conversa_id: persisted.conversation_id,
              author_id: null,
              body: `[Agente IA] ${audio ? "Áudio não transcrito" : "Imagem não lida"}: ${lido.motivo}`,
            });
          }
          // Recusa e alerta olham o que a pessoa escreveu ou falou, não a descrição da imagem.
          return audio ? texto : legenda || texto;
        };
        const chamarSdr = async (texto: string) =>
          fetch(`${supabaseUrl}/functions/v1/wa-ai-sdr`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(workerSecret ? { "x-wa-worker-secret": workerSecret } : {}),
              ...(serviceKey ? { authorization: `Bearer ${serviceKey}` } : {}),
            },
            body: JSON.stringify({
              org_id: inst.org_id,
              conversation_id: persisted.conversation_id,
              message_id: persisted.message_id,
              inbound_text: texto,
            }),
          });
        const triggerPromise = textoDoContato()
          .then(chamarSdr)
          .catch((err) => console.error("wa-webhook ai-sdr trigger error", err));

        // deno-lint-ignore no-explicit-any
        const rt = (globalThis as any).EdgeRuntime;
        if (rt && typeof rt.waitUntil === "function") {
          rt.waitUntil(triggerPromise);
        } else {
          await Promise.race([triggerPromise, new Promise((resolve) => setTimeout(resolve, 1500))]);
        }
      }
    }
  }

  return json({ ok: true, stored: true, duplicate: !persisted?.inserted });
}

// Qualquer exceção inesperada vira 503 explícito: a Evolution GO repete o evento (5 tentativas)
// e o motivo fica no log da função, em vez de um 500 opaco do runtime.
Deno.serve(async (req) => {
  try {
    return await handleWebhook(req);
  } catch (error) {
    // Só nome + mensagem truncados (sem segredo, payload ou dados pessoais): o corpo vai apenas
    // para a Evolution GO, autenticada pelo segredo da URL, e permite diagnosticar sem logs.
    const detalhe =
      error instanceof Error
        ? `${error.name}: ${error.message}`.replace(/k=[^s&"]+/g, "k=<redigido>").slice(0, 200)
        : "unknown_error";
    console.error("wa-webhook unexpected failure", detalhe);
    return json({ ok: false, stored: false, error: "internal", detail: detalhe }, 503);
  }
});
