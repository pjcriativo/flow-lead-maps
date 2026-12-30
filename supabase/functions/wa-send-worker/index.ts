import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { json } from "../_shared/cors.ts";
import {
  enviarTextoInstancia,
  instanciaDaOrgComToken,
  selecionarChipParaEnvio,
} from "../_shared/wa.ts";
import {
  classifyProviderFailure,
  extractProviderMessageId,
  sanitizeProviderError,
  shouldRetryDelivery,
} from "../_shared/whatsapp-delivery-engine.ts";
import { contatoExistente } from "../_shared/whatsapp-conversation.ts";
import {
  type Ritmo,
  dataBrasilia,
  diaDaSemana,
  esperaDoChip,
  tetoDoChipHoje,
} from "../../../src/lib/prospeccao.ts";

type ReservedDelivery = {
  id: string;
  org_id: string;
  user_id: string;
  campanha_id: string;
  lead_id: string;
  instancia_id: string;
  recipient: string;
  mensagem: string;
  attempt_count: number;
  provider_attempt_count: number;
  max_attempts: number;
};

type AttemptOutcome = "accepted" | "failed" | "uncertain" | "blocked" | "deferred";
type AdminClient = ReturnType<typeof createClient>;

async function completeAttempt(
  admin: AdminClient,
  delivery: ReservedDelivery,
  values: {
    outcome: AttemptOutcome;
    retryable?: boolean;
    httpStatus?: number;
    providerMessageId?: string | null;
    errorCode?: string;
    errorMessage?: string;
    providerResponse?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await admin
    .from("wa_envio_tentativas")
    .update({
      completed_at: new Date().toISOString(),
      outcome: values.outcome,
      retryable: values.retryable ?? false,
      http_status: values.httpStatus,
      provider_message_id: values.providerMessageId,
      error_code: values.errorCode,
      error_message: values.errorMessage,
      provider_response: values.providerResponse,
    })
    .eq("org_id", delivery.org_id)
    .eq("envio_id", delivery.id)
    .eq("attempt_number", delivery.attempt_count);
  if (error) {
    console.error(
      JSON.stringify({ event: "attempt_persistence_failed", code: error.code ?? "database_error" }),
    );
  }
}

async function registerCampaignHealth(
  admin: AdminClient,
  delivery: ReservedDelivery,
  input: { success: boolean; critical?: boolean; reason?: string },
): Promise<void> {
  const { error } = await admin.rpc("wa_register_campaign_health", {
    p_org: delivery.org_id,
    p_campaign: delivery.campanha_id,
    p_success: input.success,
    p_critical: input.critical ?? false,
    p_reason: input.reason ?? null,
  });
  if (error) {
    console.error(
      JSON.stringify({
        event: "campaign_health_persistence_failed",
        code: error.code ?? "database_error",
      }),
    );
  }
}

export function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index++) {
    difference |= (a[index % Math.max(a.length, 1)] ?? 0) ^ (b[index % Math.max(b.length, 1)] ?? 0);
  }
  return difference === 0;
}

function safeProviderResponse(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") return {};
  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const key of ["status", "success", "message"]) {
    const field = input[key];
    if (typeof field === "boolean" || typeof field === "number") output[key] = field;
    else if (typeof field === "string") output[key] = field.slice(0, 500);
  }
  const providerMessageId = extractProviderMessageId(value);
  if (providerMessageId) output.provider_message_id = providerMessageId;
  return output;
}

function retryAt(attemptCount: number): string {
  const seconds = Math.min(15 * 60, 30 * 2 ** Math.max(0, attemptCount - 1));
  return new Date(Date.now() + seconds * 1000).toISOString();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  // Dois segredos aceitos: WA_WORKER_SECRET (chamadas operacionais) e CRON_SECRET, que é o
  // segredo guardado no vault e usado pelo pg_cron (agendamento autorizado pelo dono em
  // 2026-10-21). Nenhum dos dois transita fora da infraestrutura.
  const workerSecret = Deno.env.get("WA_WORKER_SECRET") ?? "";
  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
  const suppliedWorker = req.headers.get("x-wa-worker-secret") ?? "";
  const suppliedCron = req.headers.get("x-cron-secret") ?? "";
  const authorized =
    (workerSecret !== "" &&
      suppliedWorker !== "" &&
      constantTimeEqual(workerSecret, suppliedWorker)) ||
    (cronSecret !== "" && suppliedCron !== "" && constantTimeEqual(cronSecret, suppliedCron));
  if (!authorized) {
    return json({ error: "Não autorizado." }, 401);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  let requestedLimit = 10;
  try {
    const body = await req.json();
    if (typeof body?.limit === "number") requestedLimit = body.limit;
  } catch {
    // Corpo opcional; autenticacao e limites persistidos continuam obrigatorios.
  }
  const limit = Math.min(Math.max(Math.trunc(requestedLimit), 1), 25);
  const workerId = crypto.randomUUID();
  const { data, error } = await admin.rpc("wa_reserve_delivery_batch", {
    p_worker: workerId,
    p_limit: limit,
    p_lease_seconds: 180,
  });
  if (error) {
    console.error(
      JSON.stringify({ event: "reservation_failed", code: error.code ?? "database_error" }),
    );
    return json({ error: "Falha ao reservar fila." }, 503);
  }

  const summary = {
    reserved: (data ?? []).length,
    accepted: 0,
    failed: 0,
    uncertain: 0,
    blocked: 0,
    deferred: 0,
    rotated: 0,
  };
  const lastSentByCampaign = new Map<string, number>();
  for (const delivery of (data ?? []) as ReservedDelivery[]) {
    const [{ data: campaign }, { data: lead }, { data: instance }] = await Promise.all([
      admin
        .from("campanhas")
        .select(
          "id,status,approved_at,dispatch_enabled,dispatch_interval_seconds,daily_limit_per_chip,allowed_instance_ids,send_window_start,send_window_end,schedule_timezone,ritmo",
        )
        .eq("id", delivery.campanha_id)
        .eq("org_id", delivery.org_id)
        .maybeSingle(),
      admin
        .from("leads")
        .select(
          "id,whatsapp_opt_in,whatsapp_opt_in_at,whatsapp_consent_source,whatsapp_consent_purpose,whatsapp_opt_out",
        )
        .eq("id", delivery.lead_id)
        .eq("org_id", delivery.org_id)
        .maybeSingle(),
      admin
        .from("wa_instancias")
        .select(
          "id,status,funcao,numero,provider_status,operational_health,last_provider_success_at",
        )
        .eq("id", delivery.instancia_id)
        .eq("org_id", delivery.org_id)
        .maybeSingle(),
    ]);

    const blockReason =
      !campaign ||
      campaign.status !== "ativa" ||
      !campaign.approved_at ||
      !campaign.dispatch_enabled
        ? "campanha_indisponivel"
        : !lead ||
            !lead.whatsapp_opt_in ||
            !lead.whatsapp_opt_in_at ||
            !String(lead.whatsapp_consent_source ?? "").trim() ||
            !String(lead.whatsapp_consent_purpose ?? "").trim() ||
            lead.whatsapp_opt_out
          ? "destinatario_inelegivel"
          : null;
    if (blockReason) {
      await admin
        .from("wa_envios")
        .update({
          status: "blocked",
          blocked_reason: blockReason,
          retryable: false,
          processed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id)
        .eq("org_id", delivery.org_id)
        .eq("worker_id", workerId)
        .eq("status", "processing");
      await completeAttempt(admin, delivery, { outcome: "blocked", errorCode: blockReason });
      summary.blocked++;
      continue;
    }

    // Janela horária configurada na campanha (send_window_start / send_window_end)
    if (campaign?.send_window_start && campaign?.send_window_end) {
      try {
        const tz = String(campaign.schedule_timezone || "America/Sao_Paulo");
        const nowLocal = new Intl.DateTimeFormat("en-GB", {
          timeZone: tz,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date());
        const startHHMM = String(campaign.send_window_start).slice(0, 5);
        const endHHMM = String(campaign.send_window_end).slice(0, 5);
        const insideWindow =
          startHHMM <= endHHMM
            ? nowLocal >= startHHMM && nowLocal <= endHHMM
            : nowLocal >= startHHMM || nowLocal <= endHHMM;
        if (!insideWindow) {
          await admin
            .from("wa_envios")
            .update({
              status: "queued",
              worker_id: null,
              reserved_at: null,
              lease_expires_at: null,
              next_attempt_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
              last_error_code: "fora_da_janela_horaria",
              updated_at: new Date().toISOString(),
            })
            .eq("id", delivery.id)
            .eq("org_id", delivery.org_id)
            .eq("worker_id", workerId)
            .eq("status", "processing");
          summary.deferred++;
          continue;
        }
      } catch {
        /* timezone inválido não bloqueia */
      }
    }

    // Timer configurável de cadência da campanha (autonomia do cliente)
    const intervalSec = Number(campaign?.dispatch_interval_seconds ?? 0);
    if (intervalSec > 1) {
      let lastSentMs = lastSentByCampaign.get(delivery.campanha_id) ?? 0;
      if (!lastSentMs) {
        const { data: lastSent } = await admin
          .from("wa_envios")
          .select("enviado_em")
          .eq("org_id", delivery.org_id)
          .eq("campanha_id", delivery.campanha_id)
          .not("enviado_em", "is", null)
          .order("enviado_em", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (lastSent?.enviado_em) {
          lastSentMs = new Date(lastSent.enviado_em).getTime();
          lastSentByCampaign.set(delivery.campanha_id, lastSentMs);
        }
      }
      const nextAllowedMs = lastSentMs + intervalSec * 1000;
      if (lastSentMs > 0 && Date.now() < nextAllowedMs) {
        await admin
          .from("wa_envios")
          .update({
            status: "queued",
            worker_id: null,
            reserved_at: null,
            lease_expires_at: null,
            next_attempt_at: new Date(nextAllowedMs).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", delivery.id)
          .eq("org_id", delivery.org_id)
          .eq("worker_id", workerId)
          .eq("status", "processing");
        summary.deferred++;
        continue;
      }
    }

    // Rodízio: o chip é escolhido AGORA (contingência → chip original → chip menos usado).
    const allowedIds = Array.isArray(campaign?.allowed_instance_ids)
      ? (campaign.allowed_instance_ids as string[]).filter(Boolean)
      : [];
    const preferredChipId =
      allowedIds.length > 0 && !allowedIds.includes(delivery.instancia_id)
        ? allowedIds[0]
        : delivery.instancia_id;
    let selecao: Awaited<ReturnType<typeof selecionarChipParaEnvio>>;
    try {
      selecao = await selecionarChipParaEnvio(
        admin,
        delivery.org_id,
        preferredChipId,
        Date.now(),
        allowedIds,
      );
    } catch {
      await admin.rpc("wa_defer_delivery_for_instance_health", {
        p_delivery: delivery.id,
        p_worker: workerId,
        p_reason: "chips_indisponiveis",
      });
      summary.deferred++;
      continue;
    }
    const { escolha } = selecao;

    // Proteção estrita: se a campanha restringiu chips permitidos (ex: isolar 4998 e proteger 4716),
    // NUNCA permitir que o rodízio caia para um chip fora da allowlist!
    if (allowedIds.length > 0 && escolha.chipId && !allowedIds.includes(escolha.chipId)) {
      await admin
        .from("wa_envios")
        .update({
          status: "queued",
          worker_id: null,
          reserved_at: null,
          lease_expires_at: null,
          next_attempt_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          last_error_code: "chip_fora_da_lista_permitida",
          last_error: "Nenhum chip permitido nesta campanha está saudável no momento.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id)
        .eq("org_id", delivery.org_id)
        .eq("worker_id", workerId)
        .eq("status", "processing");
      summary.deferred++;
      continue;
    }

    // Teto diário configurável por chip na campanha (daily_limit_per_chip)
    const campaignChipLimit = Number(campaign?.daily_limit_per_chip ?? 0);
    if (escolha.chipId && campaignChipLimit > 0) {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const { count: sentToday } = await admin
        .from("wa_envios")
        .select("id", { count: "exact", head: true })
        .eq("org_id", delivery.org_id)
        .eq("instancia_id", escolha.chipId)
        .in("status", ["accepted", "sent", "delivered", "read"])
        .gte("enviado_em", startOfDay.toISOString());
      if ((sentToday ?? 0) >= campaignChipLimit) {
        await admin
          .from("wa_envios")
          .update({
            status: "queued",
            worker_id: null,
            reserved_at: null,
            lease_expires_at: null,
            next_attempt_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            last_error_code: "daily_limit_campaign",
            last_error: `Teto diário configurado (${campaignChipLimit}/dia) atingido neste chip.`,
            updated_at: new Date().toISOString(),
          })
          .eq("id", delivery.id)
          .eq("org_id", delivery.org_id)
          .eq("worker_id", workerId)
          .eq("status", "processing");
        summary.deferred++;
        continue;
      }
    }

    if (escolha.chipId === null) {
      const bloqueios = Object.values(escolha.bloqueios);
      const todosNoTeto = bloqueios.length > 0 && bloqueios.every((m) => m === "teto_diario");
      if (todosNoTeto) {
        // Todos os chips de disparo bateram o teto diário: retoma em 1 h, sem estourar o limite.
        await admin
          .from("wa_envios")
          .update({
            status: "queued",
            worker_id: null,
            reserved_at: null,
            lease_expires_at: null,
            next_attempt_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            last_error_code: "daily_limit",
            last_error: "Limite diário operacional atingido em todos os chips de disparo.",
            updated_at: new Date().toISOString(),
          })
          .eq("id", delivery.id)
          .eq("worker_id", workerId)
          .eq("status", "processing");
        await completeAttempt(admin, delivery, {
          outcome: "deferred",
          retryable: true,
          errorCode: "daily_limit",
          errorMessage: "Limite diário operacional atingido em todos os chips de disparo.",
        });
      } else {
        await admin.rpc("wa_defer_delivery_for_instance_health", {
          p_delivery: delivery.id,
          p_worker: workerId,
          p_reason: "sem_chip_disponivel",
        });
        // Um aviso aberto por org (dedup) — sem inundar a central de alertas a cada envio.
        await admin.from("wa_alertas").insert({
          user_id: delivery.user_id,
          org_id: delivery.org_id,
          instancia_id: delivery.instancia_id,
          tipo: "sem_chip",
          mensagem:
            "Nenhum chip de disparo saudável disponível. Os envios estão preservados na fila e retomam quando um chip voltar.",
          lido: false,
          dedup_key: "dispatch:sem_chip_disponivel",
          first_seen_at: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
        });
      }
      summary.deferred++;
      continue;
    }

    // O envio registra o chip que realmente dispara, inclusive quando a lista da campanha o trocou.
    if (escolha.trocou || escolha.chipId !== delivery.instancia_id) {
      const { data: reassigned } = await admin
        .from("wa_envios")
        .update({ instancia_id: escolha.chipId, updated_at: new Date().toISOString() })
        .eq("id", delivery.id)
        .eq("org_id", delivery.org_id)
        .eq("worker_id", workerId)
        .eq("status", "processing")
        .is("provider_requested_at", null)
        .select("id")
        .maybeSingle();
      if (!reassigned) {
        await completeAttempt(admin, delivery, {
          outcome: "deferred",
          retryable: true,
          errorCode: "lease_invalid_before_rotation",
        });
        continue;
      }
      await admin.rpc("wa_record_instance_event", {
        p_org: delivery.org_id,
        p_instance: delivery.instancia_id,
        p_event_type: "dispatch_rotated",
        p_source: "worker",
        p_actor: null,
        p_occurred_at: new Date().toISOString(),
        p_event_key: `rotation:${delivery.id}:${delivery.attempt_count}`,
        p_details: { to_instance_id: escolha.chipId, motivo: escolha.motivo },
      });
      summary.rotated++;
      delivery.instancia_id = escolha.chipId;
    }

    // Ritmo da prospecção: intervalo aleatório por número, pausa longa por bloco e aquecimento.
    // Campanha manual não tem ritmo e segue como antes.
    const ritmo = campaign?.ritmo as (Ritmo & { fimDeSemana?: boolean }) | null | undefined;
    if (ritmo) {
      const agora = Date.now();
      const hoje = dataBrasilia(new Date(agora));
      const { data: recentes } = await admin
        .from("wa_envios")
        .select("enviado_em")
        .eq("org_id", delivery.org_id)
        .eq("instancia_id", escolha.chipId)
        .in("status", ["accepted", "sent", "delivered", "read"])
        .gte("enviado_em", new Date(agora - 30 * 86400_000).toISOString())
        .order("enviado_em", { ascending: false })
        .limit(2000);
      const datas = (recentes ?? []).map((r: { enviado_em: string }) => r.enviado_em);
      const deHoje = datas.filter((d: string) => dataBrasilia(new Date(d)) === hoje);
      const diasAntes = new Set(
        datas.map((d: string) => dataBrasilia(new Date(d))).filter((d: string) => d !== hoje),
      ).size;
      let liberadoEm = 0;
      if (!ritmo.fimDeSemana && [0, 6].includes(diaDaSemana(hoje))) {
        liberadoEm = agora + 60 * 60 * 1000;
      } else if (deHoje.length >= tetoDoChipHoje(ritmo, diasAntes)) {
        liberadoEm = agora + 60 * 60 * 1000;
      } else if (deHoje.length > 0) {
        liberadoEm =
          Date.parse(deHoje[0]) +
          esperaDoChip(ritmo, `${hoje}:${escolha.chipId}`, deHoje.length) * 1000;
      }
      if (liberadoEm > agora) {
        await admin
          .from("wa_envios")
          .update({
            status: "queued",
            worker_id: null,
            reserved_at: null,
            lease_expires_at: null,
            next_attempt_at: new Date(liberadoEm).toISOString(),
            last_error_code: "ritmo_seguro",
            updated_at: new Date().toISOString(),
          })
          .eq("id", delivery.id)
          .eq("org_id", delivery.org_id)
          .eq("worker_id", workerId)
          .eq("status", "processing");
        summary.deferred++;
        continue;
      }
    }

    const resolvedInstance = await instanciaDaOrgComToken(admin, delivery.org_id, escolha.chipId);
    if (!resolvedInstance) {
      await admin.rpc("wa_defer_delivery_for_instance_health", {
        p_delivery: delivery.id,
        p_worker: workerId,
        p_reason: "token_instancia_indisponivel",
      });
      await registerCampaignHealth(admin, delivery, {
        success: false,
        critical: true,
        reason: "token_instancia_indisponivel",
      });
      summary.deferred++;
      continue;
    }

    const { data: marked } = await admin.rpc("wa_mark_delivery_dispatched", {
      p_delivery: delivery.id,
      p_worker: workerId,
    });
    if (!marked) {
      await completeAttempt(admin, delivery, {
        outcome: "deferred",
        retryable: true,
        errorCode: "lease_invalid_before_dispatch",
      });
      continue;
    }

    const requestDispatched = true;
    try {
      const result = await enviarTextoInstancia(
        resolvedInstance.token,
        delivery.recipient,
        delivery.mensagem,
      );
      if (result.ok) {
        const providerMessageId = extractProviderMessageId(result.data);
        const now = new Date().toISOString();
        const { data: persisted, error: persistenceError } = await admin
          .from("wa_envios")
          .update({
            status: "accepted",
            provider_message_id: providerMessageId,
            provider_response: safeProviderResponse(result.data),
            accepted_at: now,
            enviado_em: now,
            processed_at: now,
            retryable: false,
            worker_id: null,
            reserved_at: null,
            lease_expires_at: null,
            updated_at: now,
          })
          .eq("id", delivery.id)
          .eq("org_id", delivery.org_id)
          .eq("worker_id", workerId)
          .eq("status", "processing")
          .select("id")
          .maybeSingle();
        if (persistenceError || !persisted) throw new Error("persistence_after_send");
        await completeAttempt(admin, delivery, {
          outcome: "accepted",
          httpStatus: result.httpStatus,
          providerMessageId,
          providerResponse: safeProviderResponse(result.data),
        });
        await registerCampaignHealth(admin, delivery, { success: true });
        try {
          const { data: campMeta } = await admin
            .from("campanhas")
            .select("ai_auto_reply,ai_prompt")
            .eq("id", delivery.campanha_id)
            .eq("org_id", delivery.org_id)
            .maybeSingle();

          await admin
            .from("leads")
            .update({ status: "contacted", last_contacted_at: now })
            .eq("id", delivery.lead_id)
            .eq("org_id", delivery.org_id)
            .eq("status", "new");

          const digits = String(delivery.recipient).replace(/\D/g, "");
          // A resposta cai na conversa que este chip já tem com a pessoa (com ou sem o 9):
          // é nela que a IA precisa ficar ligada.
          const conhecido = await contatoExistente(admin, delivery.org_id, escolha.chipId, digits);
          const remoteJid = conhecido?.remoteId ?? `${digits}@s.whatsapp.net`;
          const phone = conhecido?.phone ?? digits;
          const { data: existingConv } = await admin
            .from("wa_conversas")
            .select("id")
            .eq("org_id", delivery.org_id)
            .eq("instancia_id", escolha.chipId)
            .eq("remote_contact_id", remoteJid)
            .maybeSingle();

          const convPatch = {
            campanha_id: delivery.campanha_id,
            lead_id: delivery.lead_id,
            instancia_id: escolha.chipId,
            last_message_at: now,
            last_outbound_at: now,
            last_message_preview: delivery.mensagem.slice(0, 120),
            last_message_direction: "out",
            updated_at: now,
            ...(campMeta?.ai_auto_reply
              ? {
                  ai_enabled: true,
                  ai_paused: false,
                  ai_turns_count: 0,
                  atendimento_humano_desde: null,
                  ai_prompt: campMeta.ai_prompt ?? null,
                }
              : {}),
          };

          let conversaId = existingConv?.id as string | undefined;
          if (conversaId) {
            await admin
              .from("wa_conversas")
              .update(convPatch)
              .eq("id", conversaId)
              .eq("org_id", delivery.org_id);
          } else {
            const { data: nova, error: convError } = await admin
              .from("wa_conversas")
              .insert({
                org_id: delivery.org_id,
                normalized_phone: phone,
                remote_contact_id: remoteJid,
                // valores aceitos pelas restrições da tabela
                status: "waiting_contact",
                origin: "whatsapp",
                ...convPatch,
              })
              .select("id")
              .single();
            if (convError) console.error("wa-send-worker conversation failed", convError.code);
            conversaId = nova?.id;
          }
          // A abordagem inicial fica no histórico da conversa.
          if (conversaId) {
            const { error: msgError } = await admin.from("wa_mensagens").insert({
              user_id: delivery.user_id,
              org_id: delivery.org_id,
              instancia_id: escolha.chipId,
              conversa_id: conversaId,
              campanha_id: delivery.campanha_id,
              lead_id: delivery.lead_id,
              envio_id: delivery.id,
              numero: phone,
              remote_contact_id: remoteJid,
              direcao: "out",
              tipo: "text",
              texto: delivery.mensagem,
              externo_id: providerMessageId,
              status: "sent",
              lida: true,
              criado_em: now,
            });
            if (msgError) console.error("wa-send-worker message record failed", msgError.code);
          }
        } catch (syncErr) {
          console.error("wa-send-worker post-send CRM/AI sync warning", syncErr);
        }
        lastSentByCampaign.set(delivery.campanha_id, Date.now());
        summary.accepted++;
        continue;
      }

      const decision = classifyProviderFailure({
        kind: "provider",
        requestDispatched,
        httpStatus: result.httpStatus,
      });
      const retryable = shouldRetryDelivery(
        decision.status,
        delivery.provider_attempt_count + 1,
        delivery.max_attempts,
        decision.retryable,
      );
      const safeError = sanitizeProviderError(result.error);
      await admin
        .from("wa_envios")
        .update({
          status: decision.status,
          retryable,
          next_attempt_at: retryable ? retryAt(delivery.provider_attempt_count + 1) : null,
          last_error_code: decision.code,
          last_error: safeError,
          failed_at: decision.status === "failed" ? new Date().toISOString() : null,
          uncertain_at: decision.status === "uncertain" ? new Date().toISOString() : null,
          processed_at: new Date().toISOString(),
          worker_id: null,
          reserved_at: null,
          lease_expires_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id)
        .eq("org_id", delivery.org_id)
        .eq("worker_id", workerId)
        .eq("status", "processing");
      await completeAttempt(admin, delivery, {
        outcome: decision.status,
        retryable,
        httpStatus: result.httpStatus,
        errorCode: decision.code,
        errorMessage: safeError,
      });
      await registerCampaignHealth(admin, delivery, {
        success: false,
        critical: result.httpStatus === 401 || result.httpStatus === 403,
        reason: decision.code,
      });
      summary[decision.status]++;
    } catch (caught) {
      const persistenceFailure =
        caught instanceof Error && caught.message === "persistence_after_send";
      if (persistenceFailure) {
        // O lease expirado será reconciliado como uncertain; não arriscamos um segundo envio.
        summary.uncertain++;
        continue;
      }
      const decision = classifyProviderFailure({ kind: "network", requestDispatched });
      const safeError = sanitizeProviderError(caught);
      await admin
        .from("wa_envios")
        .update({
          status: decision.status,
          retryable: false,
          last_error_code: decision.code,
          last_error: safeError,
          uncertain_at: new Date().toISOString(),
          processed_at: new Date().toISOString(),
          worker_id: null,
          reserved_at: null,
          lease_expires_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id)
        .eq("org_id", delivery.org_id)
        .eq("worker_id", workerId)
        .eq("status", "processing");
      await completeAttempt(admin, delivery, {
        outcome: "uncertain",
        errorCode: decision.code,
        errorMessage: safeError,
      });
      await registerCampaignHealth(admin, delivery, {
        success: false,
        critical: true,
        reason: decision.code,
      });
      summary.uncertain++;
    }
  }

  // Campanha cujos envios todos já saíram (ou falharam) não fica "em execução" para sempre.
  try {
    const { data: ativas } = await admin
      .from("campanhas")
      .select("id,org_id")
      .eq("canal", "whatsapp")
      .eq("status", "ativa")
      .limit(50);
    for (const camp of ativas ?? []) {
      const { count: pendentes } = await admin
        .from("wa_envios")
        .select("id", { count: "exact", head: true })
        .eq("campanha_id", camp.id)
        .eq("org_id", camp.org_id)
        .in("status", ["scheduled", "queued", "processing"]);
      if (pendentes) continue;
      const { count: total } = await admin
        .from("wa_envios")
        .select("id", { count: "exact", head: true })
        .eq("campanha_id", camp.id)
        .eq("org_id", camp.org_id);
      if (!total) continue; // nunca preparou fila: continua como está
      await admin
        .from("campanhas")
        .update({ status: "concluida" })
        .eq("id", camp.id)
        .eq("org_id", camp.org_id)
        .eq("status", "ativa");
    }
  } catch (sweepError) {
    console.error(JSON.stringify({ event: "campaign_sweep_failed", error: String(sweepError) }));
  }

  return json({ ok: true, ...summary });
});
