import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { comCors, corsHeaders, json } from "../_shared/cors.ts";
import { resolverChave } from "../_shared/chaves.ts";
import { lerConfigAgenteWa, MODELOS_PADRAO, motivoDaFalha } from "../_shared/wa-agente-ia.ts";
import {
  enviarTextoInstancia,
  instanciaDaOrgComToken,
  selecionarChipParaEnvio,
} from "../_shared/wa.ts";
import {
  custoUsd,
  formatarUsd,
  lerUso,
  parametrosDoModelo,
  type UsoTokens,
} from "../_shared/ia-precos.ts";
import {
  DESPEDIDA_RECUSA,
  ehAvisoInterno,
  pedidoDeSaida,
  recusaDeInteresse,
} from "../_shared/wa-recusa.ts";
import {
  contextoDeAgenda,
  escolherHorarios,
  formatarHorario,
  horarioValido,
  listaDeHorarios,
  pedidoDeCancelarReuniao,
  pedidoDeRemarcar,
  quererReuniao,
  type Horario,
} from "../_shared/wa-agenda.ts";
import {
  MAX_PERGUNTAS,
  REGRAS_SDR_DIRETO,
  continuacaoDeConversa,
  ehDescricaoDeImagem,
  exigeAtendimentoHumano,
  marcaDaCampanha,
  mascararTelefones,
  perguntaComumDeServico,
  pedidoDeProposta,
  perguntasFeitas,
  revisarResposta,
  semPerguntas,
} from "../_shared/wa-sdr-direto.ts";
import { juntarTreinamentoEServico } from "../_shared/wa-prompt.ts";
import { extractProviderMessageId } from "../_shared/whatsapp-delivery-engine.ts";

type SdrResult = {
  reply: string;
  stage: "responded" | "enriched" | "proposta_enviada" | "meeting" | "lost";
  reason: string;
  handoff_human?: boolean;
  /** Pergunta específica/preço: o vendedor assume em silêncio (a resposta do modelo é descartada). */
  transferir_humano?: boolean;
  /** "AAAA-MM-DD HH:MM" de um dos horários livres informados no prompt. */
  horario_escolhido?: string | null;
};

function sanitizeSnippet(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function parseJsonFromLlm(raw: string): SdrResult | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    const allowed = new Set(["responded", "enriched", "proposta_enviada", "meeting", "lost"]);
    const stage = allowed.has(parsed.stage) ? parsed.stage : "responded";
    const reply = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
    const reason =
      typeof parsed.reason === "string" ? parsed.reason.trim() : "Resposta qualificada pela IA";
    if (!reply) return null;
    return {
      reply,
      stage,
      reason,
      handoff_human: Boolean(parsed.handoff_human),
      transferir_humano: Boolean(parsed.transferir_humano),
      horario_escolhido:
        typeof parsed.horario_escolhido === "string" && parsed.horario_escolhido
          ? parsed.horario_escolhido
          : null,
    };
  } catch {
    return null;
  }
}

const ESPERA_MENSAGENS_MS = 8_000;

// Provedor sobrecarregado (429/5xx) costuma voltar em segundos: tenta de novo antes de desistir
// e de cair no outro provedor. Erro de conta (400/401/402/403) não se repete.
async function fetchComRepeticao(url: string, init: RequestInit, esperasMs = [1500, 4000]) {
  let resp = await fetch(url, init);
  for (const espera of esperasMs) {
    if (resp.status !== 429 && resp.status < 500) break;
    await new Promise((resolve) => setTimeout(resolve, espera));
    resp = await fetch(url, init);
  }
  return resp;
}
const URL_APP = "https://business.flowgenius.com.br";

const PROMPT_PADRAO =
  "Você é um SDR Autônomo consultivo. Conduza toda a qualificação e negociação inicial de forma cordial e objetiva, respondendo dúvidas e avançando o lead para proposta ou reunião.";

async function generateSdrReply(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: {
    systemPrompt: string;
    leadContext: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
  },
  // Quem respondeu e o que falhou (provedor + status HTTP, nunca chave ou corpo).
  diagnostico: {
    provedor: string;
    falhas: string[];
    modelo?: string;
    uso?: UsoTokens;
  },
): Promise<SdrResult> {
  // Provedor, modelo e chave do agente do WhatsApp (tela própria no admin).
  const cfg = await lerConfigAgenteWa(admin);
  const anthropicKey = cfg.chaves.anthropic;
  const openaiKey = cfg.chaves.openai;
  const geminiKey = await resolverChave(admin, "GEMINI_API_KEY");

  const limiteAtingido = perguntasFeitas(params.history) >= MAX_PERGUNTAS;
  const instruction = `${params.systemPrompt}

${REGRAS_SDR_DIRETO}${limiteAtingido ? "\nVocê já fez todas as perguntas: não pergunte mais nada." : ""}

Contexto do lead:
${params.leadContext}

Responda EXCLUSIVAMENTE em JSON válido com as chaves:
{
  "reply": "mensagem curta, cordial e direta em português (máximo 2-3 frases) para WhatsApp",
  "stage": "responded" | "enriched" | "proposta_enviada" | "meeting" | "lost",
  "reason": "motivo curto da classificação para o Kanban",
  "handoff_human": true ou false (true se o lead pediu ligação, reunião, proposta ou atendimento humano),
  "transferir_humano": true ou false (true SOMENTE se a pessoa fez pergunta específica que o roteiro não cobre, pediu preço/valor ou algo que só uma pessoa resolve. NÃO use para pedido de proposta, ligação ou reunião (confirme normalmente), nem para pergunta comum sobre o serviço, "qual o próximo passo", "como funciona", concordância ou continuação da conversa: nesses casos RESPONDA você mesmo, usando o histórico),
  "horario_escolhido": "AAAA-MM-DD HH:MM (horário de Brasília) de UM dos horários livres informados acima, só quando a pessoa escolheu claramente um deles; senão null"
}
Use "lost" somente quando a pessoa recusar o contato ou o serviço com palavras dela (um "não" respondendo a uma pergunta de qualificação não é recusa). Uma linha "[Imagem] ..." é a descrição de uma foto que a pessoa enviou, nunca uma recusa: agradeça, comente o que for útil e siga a conversa. Na recusa, apenas agradeça e encerre.`;

  const tentarAnthropic = async (): Promise<SdrResult | null> => {
    if (anthropicKey) {
      try {
        const resp = await fetchComRepeticao("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: cfg.provedor === "anthropic" ? cfg.modelo : MODELOS_PADRAO.anthropic,
            max_tokens: 350,
            system: instruction,
            messages:
              params.history.length > 0
                ? params.history
                : [{ role: "user", content: "Olá, tenho interesse!" }],
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          const text = data?.content?.[0]?.text ?? "";
          const parsed = parseJsonFromLlm(text);
          if (parsed) {
            diagnostico.provedor = "anthropic";
            return parsed;
          }
          diagnostico.falhas.push("anthropic:resposta_invalida");
        } else {
          diagnostico.falhas.push(`anthropic:http_${resp.status}:${await motivoDaFalha(resp)}`);
        }
      } catch {
        /* fallback below */
      }
    }
    return null;
  };

  const tentarOpenai = async (): Promise<SdrResult | null> => {
    if (openaiKey) {
      try {
        const modelo = cfg.provedor === "openai" ? cfg.modelo : MODELOS_PADRAO.openai;
        const resp = await fetchComRepeticao("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: modelo,
            ...parametrosDoModelo(modelo),
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: instruction },
              ...(params.history.length > 0
                ? params.history
                : [{ role: "user" as const, content: "Olá, tenho interesse!" }]),
            ],
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          // Guardado antes de interpretar: resposta inválida também é cobrada.
          diagnostico.modelo = modelo;
          diagnostico.uso = lerUso(data?.usage);
          const text = data?.choices?.[0]?.message?.content ?? "";
          const parsed = parseJsonFromLlm(text);
          if (parsed) {
            diagnostico.provedor = "openai";
            return parsed;
          }
          diagnostico.falhas.push("openai:resposta_invalida");
        } else {
          diagnostico.falhas.push(`openai:http_${resp.status}:${await motivoDaFalha(resp)}`);
        }
      } catch {
        /* fallback below */
      }
    }
    return null;
  };

  const ordem =
    cfg.provedor === "openai" ? [tentarOpenai, tentarAnthropic] : [tentarAnthropic, tentarOpenai];
  for (const tentar of ordem) {
    const resposta = await tentar();
    if (resposta) return resposta;
  }

  if (geminiKey) {
    try {
      const promptText = `${instruction}\n\nHistórico:\n${params.history
        .map((m) => `${m.role === "user" ? "Lead" : "SDR"}: ${m.content}`)
        .join("\n")}`;
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: promptText }] }],
          }),
        },
      );
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const parsed = parseJsonFromLlm(text);
        if (parsed) {
          diagnostico.provedor = "gemini";
          return parsed;
        }
        diagnostico.falhas.push("gemini:resposta_invalida");
      } else {
        diagnostico.falhas.push(`gemini:http_${resp.status}:${await motivoDaFalha(resp)}`);
      }
    } catch {
      /* fallback below */
    }
  }

  return {
    reply: "A IA não respondeu; a conversa precisa de atendimento humano.",
    stage: "responded",
    reason: "IA indisponível: sem resposta automática",
    handoff_human: true,
  };
}

Deno.serve(
  comCors(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405, req);

    const validSecrets = [
      Deno.env.get("WA_WORKER_SECRET") ?? "",
      Deno.env.get("WA_WEBHOOK_SECRET") ?? "",
      Deno.env.get("CRON_SECRET") ?? "",
    ].filter(Boolean);
    const headerSecret =
      req.headers.get("x-wa-worker-secret") ?? req.headers.get("x-cron-secret") ?? "";
    const authHeader = req.headers.get("Authorization") ?? "";
    const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    // A função roda com verify_jwt = false: ninguém confere assinatura antes daqui. Só valem o
    // segredo interno ou a própria chave de serviço, comparados por inteiro.
    const authorizedInternal =
      (headerSecret.length > 0 && validSecrets.includes(headerSecret)) ||
      (serviceRole.length > 0 && authHeader === `Bearer ${serviceRole}`);

    if (!authorizedInternal) {
      return json({ error: "Não autorizado." }, 401, req);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, serviceRole, { auth: { persistSession: false } });

    const body = await req.json().catch(() => ({}));
    const orgId = typeof body.org_id === "string" ? body.org_id.trim() : "";
    const conversationId =
      typeof body.conversation_id === "string" ? body.conversation_id.trim() : "";
    const inboundText = typeof body.inbound_text === "string" ? body.inbound_text.trim() : "";
    const messageId = typeof body.message_id === "string" ? body.message_id.trim() : "";

    // Simulação interna: usa o modelo real e devolve resposta, tokens e custo. Não envia
    // mensagem nem grava nada.
    if (body.simular === true) {
      const history = (Array.isArray(body.historico) ? body.historico : [])
        .slice(-12)
        .map((m: { role?: string; content?: string }) => ({
          role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
          content: String(m.content ?? "").slice(0, 1000),
        }));
      const ia: Parameters<typeof generateSdrReply>[2] = { provedor: "frase_padrao", falhas: [] };
      const decision = await generateSdrReply(
        admin,
        {
          systemPrompt: String(body.instrucoes ?? PROMPT_PADRAO).slice(0, 4000),
          leadContext: String(body.contexto ?? "Contato de teste").slice(0, 500),
          history,
        },
        ia,
      );
      const custo = ia.modelo && ia.uso ? custoUsd(ia.modelo, ia.uso) : null;
      return json({ ok: true, simulacao: true, decision, ia, custo_usd: custo }, 200, req);
    }

    if (!orgId || !conversationId) {
      return json({ error: "org_id e conversation_id são obrigatórios." }, 422, req);
    }

    const { data: conversa } = await admin
      .from("wa_conversas")
      .select(
        "id,org_id,instancia_id,normalized_phone,remote_contact_id,contact_name,lead_id,campanha_id,ai_enabled,ai_paused,ai_turns_count,ai_prompt,ai_devolvida_em,ai_agente_id,ai_agente_versao",
      )
      .eq("id", conversationId)
      .eq("org_id", orgId)
      .maybeSingle();

    if (!conversa) return json({ ok: true, skipped: "conversation_not_found" }, 200, req);
    if (!conversa.ai_enabled || conversa.ai_paused) {
      return json({ ok: true, skipped: "ai_disabled_or_paused" }, 200, req);
    }

    const { data: campanha } = conversa.campanha_id
      ? await admin
          .from("campanhas")
          .select(
            "id,nome,ai_auto_reply,ai_prompt,ai_max_turns,ai_target_stage,sdr_config,agente_conta_id",
          )
          .eq("id", conversa.campanha_id)
          .eq("org_id", orgId)
          .maybeSingle()
      : { data: null };

    const { data: lead } = conversa.lead_id
      ? await admin
          .from("leads")
          .select("id,business_name,owner_name,city,state,category,status,whatsapp_opt_out")
          .eq("id", conversa.lead_id)
          .eq("org_id", orgId)
          .maybeSingle()
      : { data: null };

    // Aviso do próprio sistema que voltou como mensagem recebida: não é fala de cliente.
    if (ehAvisoInterno(inboundText)) {
      return json({ ok: true, skipped: "aviso_interno" }, 200, req);
    }

    if (lead?.whatsapp_opt_out) {
      await admin
        .from("wa_conversas")
        .update({ ai_paused: true, updated_at: new Date().toISOString() })
        .eq("id", conversa.id)
        .eq("org_id", orgId);
      if (inboundText && pedidoDeSaida(inboundText)) {
        await admin.from("wa_conversa_notas").insert({
          org_id: orgId,
          conversa_id: conversa.id,
          author_id: null,
          body: `[Descadastro] Pediu de novo para não receber mais mensagens: "${sanitizeSnippet(inboundText, 100)}" (contato já estava descadastrado)`,
        });
      }
      return json({ ok: true, skipped: "lead_opted_out" }, 200, req);
    }

    let isFirstLeadReply = (conversa.ai_turns_count ?? 0) === 0;
    // Aviso ao vendedor, registrado na conversa (enviado ou não).
    // Vendedor da conversa (o mesmo do alerta): dono da agenda e de quem recebe o aviso.
    let vendedorCache: { userId: string | null; phone: string } | null | undefined;
    const resolverVendedor = async () => {
      if (vendedorCache !== undefined) return vendedorCache;
      vendedorCache = null;
      try {
        const sdrCfg = (campanha?.sdr_config ?? {}) as Record<string, unknown>;
        const preferredSeller =
          typeof sdrCfg.notify_seller_id === "string" && sdrCfg.notify_seller_id
            ? sdrCfg.notify_seller_id
            : null;
        const { data: sellerRows } = lead?.id
          ? await admin.rpc("wa_assign_next_seller", {
              p_org: orgId,
              p_lead_id: lead.id,
              p_preferred_user_id: preferredSeller,
            })
          : await admin
              .from("memberships")
              .select("user_id,whatsapp_notificacao")
              .eq("org_id", orgId)
              .eq("receber_alertas_wa", true)
              .not("whatsapp_notificacao", "is", null)
              .limit(1);
        const seller = Array.isArray(sellerRows) ? sellerRows[0] : sellerRows;
        vendedorCache = {
          userId: typeof seller?.user_id === "string" ? seller.user_id : null,
          phone: String(seller?.whatsapp_notificacao ?? "").replace(/\D/g, ""),
        };
      } catch (err) {
        console.error("wa-ai-sdr seller lookup warning", err);
      }
      return vendedorCache;
    };
    const avisarVendedor = async (
      resultado:
        | "respondeu"
        | "aceitou"
        | "recusou"
        | "descadastrou"
        | "sem_ia"
        | "transferiu"
        | "agendou"
        | "cancelou_reuniao"
        | "remarcou",
      motivo?: string,
    ) => {
      let situacao = "nenhum vendedor com WhatsApp de alerta configurado";
      // Cópia do que foi enviado: o vendedor confere no painel, sem depender do celular.
      let copia = "";
      try {
        const sellerPhone = (await resolverVendedor())?.phone ?? "";
        if (sellerPhone.length >= 10) {
          const { data: notifChip } = await admin
            .from("wa_instancias")
            .select("id")
            .eq("org_id", orgId)
            .eq("is_notification_chip", true)
            .eq("status", "conectado")
            .limit(1)
            .maybeSingle();

          // Celular de alerta primeiro; se ele falhar, o número que está atendendo a conversa.
          const remetentes = [...new Set([notifChip?.id, conversa.instancia_id].filter(Boolean))];
          situacao = "sem chip conectado para enviar";

          for (const senderChipId of remetentes) {
            const senderResolved = await instanciaDaOrgComToken(admin, orgId, senderChipId);
            if (!senderResolved?.token) continue;
            // Alerta é só aviso: o número do lead não sai do sistema. A conversa se assume
            // pelo link interno (exige login) e continua no chip de prospecção.
            const naoQualificado = resultado === "recusou" || resultado === "descadastrou";
            const titulo =
              resultado === "descadastrou"
                ? "🚫 *Contato pediu para não receber mais mensagens*"
                : resultado === "recusou"
                  ? "🚫 *Contato disse não*"
                  : resultado === "aceitou"
                    ? "✅ *Pediu proposta: assuma a conversa*"
                    : resultado === "sem_ia"
                      ? "⚠️ *Lead respondeu e a IA não conseguiu atender: assuma a conversa*"
                      : resultado === "transferiu"
                        ? "🙋 *Pergunta que precisa de você: assuma a conversa* (o cliente não foi avisado da transferência)"
                        : resultado === "agendou"
                          ? "📅 *Reunião agendada na sua agenda*"
                          : resultado === "cancelou_reuniao"
                            ? "❌ *Cliente cancelou a reunião*"
                            : resultado === "remarcou"
                              ? "🔁 *Cliente remarcou a reunião*"
                              : "🔔 *Lead respondeu*";
            const alertText = [
              `*[Alerta do vendedor]* ${titulo}`,
              `• *Empresa:* ${mascararTelefones(lead?.business_name ?? conversa.contact_name ?? "Contato")}`,
              campanha?.nome ? `• *Campanha:* ${mascararTelefones(campanha.nome)}` : null,
              inboundText
                ? `• *Resposta:* "${mascararTelefones(sanitizeSnippet(inboundText, 160))}"`
                : null,
              motivo ? `• *Resumo:* ${mascararTelefones(sanitizeSnippet(motivo, 160))}` : null,
              lead?.id
                ? `• *Pipeline:* ${naoQualificado ? "Não qualificado" : resultado === "aceitou" || resultado === "agendou" ? "Negociação" : "Qualificação"}`
                : null,
              `• *Abrir no sistema:* ${URL_APP}/dashboard?secao=whatsapp&conversa=${conversa.id}`,
            ]
              .filter(Boolean)
              .join("\n");
            const envio = await enviarTextoInstancia(senderResolved.token, sellerPhone, alertText);
            situacao = envio.ok
              ? `enviado ao final ${sellerPhone.slice(-4)}`
              : "o provedor recusou o envio";
            if (envio.ok) {
              const { data: remetente } = await admin
                .from("wa_instancias")
                .select("numero")
                .eq("id", senderChipId)
                .eq("org_id", orgId)
                .maybeSingle();
              if (String(remetente?.numero ?? "").replace(/\D/g, "") === sellerPhone) {
                situacao +=
                  ' (é o mesmo número que envia: aparece na conversa "Você" do WhatsApp, sem notificação)';
              }
              const codigo = extractProviderMessageId(envio.data);
              copia = `\n\nTexto enviado${codigo ? ` (código do WhatsApp ${codigo})` : ""}:\n${alertText}`;
            }
            if (envio.ok) break;
          }
        }
      } catch (notifyErr) {
        console.error("wa-ai-sdr seller notification warning", notifyErr);
        situacao = "falha ao enviar";
      }
      await admin.from("wa_conversa_notas").insert({
        org_id: orgId,
        conversa_id: conversa.id,
        author_id: null,
        body: `[Alerta ao vendedor] ${resultado}: ${situacao} ${marcaDaCampanha(conversa.campanha_id)}${copia}`.slice(
          0,
          4000,
        ),
      });
    };

    // 1) Verifica pedido de opt-out
    if (inboundText && pedidoDeSaida(inboundText)) {
      if (lead?.id) {
        await admin
          .from("leads")
          .update({
            whatsapp_opt_out: true,
            whatsapp_opt_out_at: new Date().toISOString(),
          })
          .eq("id", lead.id)
          .eq("org_id", orgId);

        await admin.rpc("wa_ai_move_lead_kanban", {
          p_org: orgId,
          p_lead_id: lead.id,
          p_status: "lost",
          p_conversa_id: conversa.id,
          p_nota: `Opt-out solicitado: "${sanitizeSnippet(inboundText)}"`,
        });
        await admin
          .rpc("agenda_parar_lembretes_lead", {
            p_org: orgId,
            p_lead_id: lead.id,
            p_motivo: "descadastro",
          })
          .then(({ error }: { error: { code?: string } | null }) => {
            if (error) console.error("wa-ai-sdr agenda descadastro", error.code);
          });
      }
      await admin
        .from("wa_conversas")
        .update({ ai_paused: true, updated_at: new Date().toISOString() })
        .eq("id", conversa.id)
        .eq("org_id", orgId);
      await avisarVendedor("descadastrou", "Pediu para não receber mais mensagens.");
      return json({ ok: true, action: "opt_out" }, 200, req);
    }

    // Pessoa que manda várias mensagens seguidas recebe UMA resposta: só a invocação da mensagem
    // mais recente continua, depois de um respiro para o resto chegar.
    if (messageId) {
      await new Promise((resolve) => setTimeout(resolve, ESPERA_MENSAGENS_MS));
      const { data: maisNova } = await admin
        .from("wa_mensagens")
        .select("id")
        .eq("conversa_id", conversa.id)
        .eq("org_id", orgId)
        .eq("direcao", "in")
        .order("criado_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (maisNova && maisNova.id !== messageId) {
        return json({ ok: true, skipped: "mensagem_mais_nova_chegou" }, 200, req);
      }
      // Durante o respiro alguém pode ter assumido a conversa.
      const { data: atual } = await admin
        .from("wa_conversas")
        .select("ai_enabled,ai_paused,ai_turns_count")
        .eq("id", conversa.id)
        .eq("org_id", orgId)
        .maybeSingle();
      if (!atual?.ai_enabled || atual.ai_paused) {
        return json({ ok: true, skipped: "ai_disabled_or_paused" }, 200, req);
      }
      conversa.ai_turns_count = atual.ai_turns_count;
      isFirstLeadReply = (conversa.ai_turns_count ?? 0) === 0;
    }

    // 2) Move imediatamente o lead para Qualificação (enriched) assim que responde
    const initialReplyStage = campanha?.ai_target_stage || "enriched";
    if (lead?.id && (lead.status === "new" || lead.status === "contacted")) {
      await admin.rpc("wa_ai_move_lead_kanban", {
        p_org: orgId,
        p_lead_id: lead.id,
        p_status: initialReplyStage,
        p_conversa_id: conversa.id,
        p_nota: inboundText
          ? `Lead respondeu no WhatsApp: "${sanitizeSnippet(inboundText)}"`
          : "Lead respondeu no WhatsApp",
      });
    }

    // "Não tenho interesse": agradece e encerra, sem chamar o modelo e sem descadastrar.
    const recusaDireta = Boolean(inboundText) && recusaDeInteresse(inboundText);

    const maxTurns = Number(campanha?.ai_max_turns ?? 6) || 6;
    if (!recusaDireta && (conversa.ai_turns_count ?? 0) >= maxTurns) {
      await admin
        .from("wa_conversas")
        .update({ ai_paused: true, updated_at: new Date().toISOString() })
        .eq("id", conversa.id)
        .eq("org_id", orgId);
      await admin.from("wa_conversa_notas").insert({
        org_id: orgId,
        conversa_id: conversa.id,
        author_id: null,
        body: `[Agente IA] Limite de ${maxTurns} turnos atingido. Conversa pausada para atendimento humano.`,
      });
      return json({ ok: true, action: "paused_max_turns" }, 200, req);
    }

    // 3) Carrega histórico da conversa
    const { data: msgs } = await admin
      .from("wa_mensagens")
      .select("direcao,texto,criado_em")
      .eq("conversa_id", conversa.id)
      .eq("org_id", orgId)
      .order("criado_em", { ascending: false })
      .limit(12);

    const history = [...(msgs ?? [])]
      .reverse()
      .filter((m) => typeof m.texto === "string" && m.texto.trim().length > 0)
      .map((m) => ({
        role: (m.direcao === "in" ? "user" : "assistant") as "user" | "assistant",
        content: String(m.texto).trim(),
      }));

    const sdrCfg = (campanha?.sdr_config ?? {}) as Record<string, unknown>;
    const sdrParts = [
      typeof sdrCfg.sdr_name === "string" && sdrCfg.sdr_name
        ? `Seu nome é ${sdrCfg.sdr_name}.`
        : null,
      typeof sdrCfg.tone === "string" && sdrCfg.tone ? `Tom de voz: ${sdrCfg.tone}.` : null,
      typeof sdrCfg.company_offer === "string" && sdrCfg.company_offer
        ? `Oferta/Serviço: ${sdrCfg.company_offer}.`
        : null,
      typeof sdrCfg.qualification_questions === "string" && sdrCfg.qualification_questions
        ? `Roteiro de qualificação: ${sdrCfg.qualification_questions}.`
        : null,
      typeof sdrCfg.objections === "string" && sdrCfg.objections
        ? `Como contornar objeções: ${sdrCfg.objections}.`
        : null,
      conversa.ai_prompt || campanha?.ai_prompt || null,
    ].filter(Boolean);

    // Agente treinado da conta: o treinamento SALVO dele é o system prompt (vale das próximas
    // respostas em diante; conversa antiga e pipeline não mudam). Campanha antiga sem agente
    // continua com o roteiro que já tinha.
    const { data: agenteTreinado } = campanha?.agente_conta_id
      ? await admin
          .from("wa_agentes_conta")
          .select("id,nome,prompt,versao")
          .eq("id", campanha.agente_conta_id)
          .eq("org_id", orgId)
          .maybeSingle()
      : { data: null };
    if (
      agenteTreinado &&
      (conversa.ai_agente_id !== agenteTreinado.id ||
        conversa.ai_agente_versao !== agenteTreinado.versao)
    ) {
      // Registra qual agente/versão responde, só quando muda (sem poluir a conversa).
      await admin.from("wa_conversa_notas").insert({
        org_id: orgId,
        conversa_id: conversa.id,
        author_id: null,
        body: `[Agente IA] ${agenteTreinado.nome} · versão ${agenteTreinado.versao}`,
      });
      await admin
        .from("wa_conversas")
        .update({ ai_agente_id: agenteTreinado.id, ai_agente_versao: agenteTreinado.versao })
        .eq("id", conversa.id)
        .eq("org_id", orgId);
    }

    const systemPrompt = agenteTreinado
      ? juntarTreinamentoEServico(agenteTreinado.prompt, conversa.ai_prompt)
      : sdrParts.length > 0
        ? sdrParts.join("\n")
        : PROMPT_PADRAO;

    const leadContext = lead
      ? `Empresa: ${lead.business_name ?? conversa.contact_name ?? "Empresa"} | Contato: ${lead.owner_name ?? conversa.contact_name ?? "Não informado"} | Nicho: ${lead.category ?? "Não informado"} | Cidade: ${lead.city ?? ""}/${lead.state ?? ""}`
      : `Contato: ${conversa.contact_name ?? conversa.normalized_phone}`;

    const ia: Parameters<typeof generateSdrReply>[2] = { provedor: "frase_padrao", falhas: [] };
    // Custo real desta resposta e o acumulado, visíveis na própria conversa (só admin interno).
    const registrarCustoIa = async (): Promise<number | null> => {
      const custo = ia.modelo && ia.uso ? custoUsd(ia.modelo, ia.uso) : null;
      if (ia.uso && custo !== null) {
        const { data: anteriores } = await admin
          .from("wa_conversa_notas")
          .select("body")
          .eq("conversa_id", conversa.id)
          .eq("org_id", orgId)
          .like("body", "[Custo IA]%");
        const total = (anteriores ?? []).reduce((soma: number, nota: { body: string }) => {
          const valor = /resposta US\$\s?([\d.,]+)/.exec(String(nota.body))?.[1];
          return soma + (valor ? Number(valor.replace(",", ".")) : 0);
        }, custo);
        const { error: costError } = await admin.from("wa_conversa_notas").insert({
          org_id: orgId,
          conversa_id: conversa.id,
          author_id: null,
          body: `[Custo IA] resposta ${formatarUsd(custo)} · conversa ${formatarUsd(total)} · ${ia.uso.entrada} tokens de entrada, ${ia.uso.saida} de saída · ${ia.modelo}`,
        });
        if (costError) console.error("wa-ai-sdr cost note failed", costError.code);
      }
      return custo;
    };
    // Já avisamos o vendedor de um aceite NESTA campanha? Então não confirma nem avisa de novo.
    // A mesma conversa recebe campanhas diferentes: o aceite de outra campanha não conta, e o
    // primeiro pedido de cada campanha confirma, alerta e vai para Negociação.
    const { data: aceites } = await admin
      .from("wa_conversa_notas")
      .select("id")
      .eq("conversa_id", conversa.id)
      .eq("org_id", orgId)
      .like("body", "[Alerta ao vendedor] aceitou%")
      .like("body", `%${marcaDaCampanha(conversa.campanha_id)}%`)
      .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString())
      .limit(1);
    const jaAceitou = (aceites?.length ?? 0) > 0;
    // Pediu proposta de novo depois de já confirmado e avisado: não confirma outra vez nem avisa
    // de novo. O vendedor já tem o alerta e a conversa; fica só o registro.
    const emConversaDeAgenda = contextoDeAgenda(inboundText, history);
    if (jaAceitou && !recusaDireta && pedidoDeProposta(inboundText) && !emConversaDeAgenda) {
      await admin.from("wa_conversa_notas").insert({
        org_id: orgId,
        conversa_id: conversa.id,
        author_id: null,
        body: `[Agente IA] Pedido de proposta repetido: "${sanitizeSnippet(inboundText, 100)}". Já confirmado e vendedor já avisado; sem nova confirmação nem novo alerta.`,
      });
      return json({ ok: true, action: "proposta_repetida_sem_resposta" }, 200, req);
    }

    // Transferência silenciosa: pergunta que exige uma pessoa (preço, caso específico). O cliente
    // não é avisado; o vendedor recebe o alerta interno e atende pelo mesmo número, no sistema.
    const transferirEmSilencio = async (motivo: string) => {
      const agora = new Date().toISOString();
      await admin
        .from("wa_conversas")
        .update({ ai_paused: true, atendimento_humano_desde: agora, updated_at: agora })
        .eq("id", conversa.id)
        .eq("org_id", orgId);
      await admin.from("wa_conversa_notas").insert({
        org_id: orgId,
        conversa_id: conversa.id,
        author_id: null,
        body: `[Atendimento] A IA transferiu a conversa para o vendedor, sem avisar o cliente. Motivo: ${motivo}. Para devolver, use "Devolver para a IA".`,
      });
      await avisarVendedor("transferiu", motivo);
      await registrarCustoIa();
      return json({ ok: true, action: "transferido_em_silencio", ia }, 200, req);
    };

    // Regras do Canvas (só campanhas criadas pela máquina de prospecção as têm).
    const fluxo = sdrCfg.fluxo as { agendar?: boolean; aoInteresse?: string } | undefined;

    // Reunião já marcada nesta conversa (para cancelar, remarcar ou não marcar outra).
    const { data: reuniaoAtiva } = conversa.id
      ? await admin
          .from("agenda_compromissos")
          .select("id,inicio,fim,vendedor_id")
          .eq("org_id", orgId)
          .eq("conversa_id", conversa.id)
          .eq("status", "agendado")
          .gt("fim", new Date().toISOString())
          .order("inicio", { ascending: true })
          .limit(1)
          .maybeSingle()
      : { data: null };
    const modoRemarcar =
      Boolean(reuniaoAtiva) &&
      (pedidoDeRemarcar(inboundText) ||
        history
          .filter((m) => m.role === "user")
          .slice(-4)
          .some((m) => pedidoDeRemarcar(m.content)));

    let decisaoFixa: SdrResult | null = null;
    let eventoAgenda: "agendou" | "cancelou_reuniao" | "remarcou" | null = null;
    let eventoAgendaQuando = "";
    let livres: Horario[] = [];
    let vendedorAgenda: string | null = null;

    if (recusaDireta) {
      decisaoFixa = {
        reply: DESPEDIDA_RECUSA,
        stage: "lost",
        reason: `Disse que não tem interesse: "${sanitizeSnippet(inboundText, 100)}"`,
      };
    } else if (
      reuniaoAtiva &&
      pedidoDeCancelarReuniao(inboundText) &&
      !pedidoDeRemarcar(inboundText)
    ) {
      const { data: cancelou } = await admin.rpc("agenda_cancelar", {
        p_org: orgId,
        p_id: reuniaoAtiva.id,
        p_motivo: `Cliente pediu pelo WhatsApp: "${sanitizeSnippet(inboundText, 80)}"`,
      });
      if (cancelou) {
        eventoAgenda = "cancelou_reuniao";
        eventoAgendaQuando = formatarHorario(reuniaoAtiva.inicio);
        decisaoFixa = {
          reply: `Tudo bem, cancelei a nossa reunião de ${eventoAgendaQuando}. Se quiser marcar outro horário, é só me avisar por aqui.`,
          stage: "responded",
          reason: "Cliente cancelou a reunião",
        };
      }
    } else if (fluxo?.agendar === false && emConversaDeAgenda && !reuniaoAtiva) {
      // Fluxo sem o nó Agendar: quem combina o horário é o vendedor.
      return await transferirEmSilencio("Cliente quer combinar um horário");
    } else if (fluxo?.aoInteresse === "vendedor" && pedidoDeProposta(inboundText)) {
      // Ramo "interessado" do Canvas apontando direto para o vendedor.
      return await transferirEmSilencio(
        `Demonstrou interesse: "${sanitizeSnippet(inboundText, 100)}"`,
      );
    } else if (!ehDescricaoDeImagem(inboundText) && exigeAtendimentoHumano(inboundText)) {
      return await transferirEmSilencio(
        `Pergunta de preço/valor: "${sanitizeSnippet(inboundText, 100)}"`,
      );
    }

    let promptAgenda = "";
    if (!decisaoFixa && (emConversaDeAgenda || modoRemarcar)) {
      const vendedor = await resolverVendedor();
      if (vendedor?.userId) {
        vendedorAgenda = vendedor.userId;
        if (reuniaoAtiva && !modoRemarcar) {
          promptAgenda = `\nEsta pessoa JÁ tem reunião marcada para ${formatarHorario(reuniaoAtiva.inicio)}. Não ofereça nem marque outro horário; se perguntar, confirme esse. Deixe "horario_escolhido" null.`;
        } else {
          const { data: slots } = await admin.rpc("agenda_horarios_livres", {
            p_org: orgId,
            p_vendedor: vendedor.userId,
            p_dias: 7,
            p_duracao_min: 30,
            p_antecedencia_min: 120,
          });
          livres = ((slots ?? []) as Array<{ slot_inicio: string; slot_fim: string }>).map((r) => ({
            inicio: r.slot_inicio,
            fim: r.slot_fim,
          }));
          promptAgenda = livres.length
            ? `\nAGENDA DO VENDEDOR${modoRemarcar && reuniaoAtiva ? ` (a pessoa quer REMARCAR a reunião de ${formatarHorario(reuniaoAtiva.inicio)})` : ""}. Horários livres reais, fuso de Brasília, nunca ofereça horário fora desta lista:\n${listaDeHorarios(livres)}\nRegras: ofereça no máximo 3 horários por vez, em dias diferentes quando possível. Se a pessoa escolher claramente um horário da lista, preencha "horario_escolhido" (AAAA-MM-DD HH:MM) e confirme em "reply". Se escolher horário que NÃO está na lista, diga que não está livre e ofereça outros. Nunca invente link de reunião: o convite é enviado pelo vendedor no horário.`
            : `\nNão há horário livre na agenda do vendedor nos próximos dias. Diga que um especialista vai combinar o melhor horário e deixe "horario_escolhido" null.`;
        }
      }
    }
    const continuidade = conversa.ai_devolvida_em
      ? "\nUm atendente humano participou desta conversa e devolveu o atendimento a você. Leia o histórico inteiro: não repita pergunta que a pessoa já respondeu nem explique de novo o que o atendente já explicou; continue de onde pararam."
      : "";

    const decision: SdrResult =
      decisaoFixa ??
      (await generateSdrReply(
        admin,
        {
          systemPrompt: `${systemPrompt}${
            jaAceitou
              ? "\nO vendedor já foi avisado do pedido desta pessoa. Responda só o que ela perguntar, sem repetir a confirmação."
              : ""
          }${continuidade}${promptAgenda}`,
          leadContext,
          history,
        },
        ia,
      ));
    if (decisaoFixa) ia.provedor = "regra";
    if (ia.falhas.length) {
      console.error("wa-ai-sdr llm", ia.provedor, ia.falhas.join(","));
      // Registro para o admin interno (tela do Agente do WhatsApp): "provedor:http_400:motivo".
      await admin
        .from("wa_ia_falhas")
        .insert(
          ia.falhas.map((falha) => {
            const [provedor, codigo, ...resto] = falha.split(":");
            return {
              org_id: orgId,
              provedor,
              codigo: codigo ?? null,
              motivo: resto.join(":").slice(0, 160) || null,
              recuperado: ia.provedor !== "frase_padrao",
            };
          }),
        )
        .then(({ error }: { error: { code?: string } | null }) => {
          if (error) console.error("wa-ai-sdr falha não registrada", error.code);
        });
    }
    // Sem IA funcionando não se inventa resposta ao cliente (a frase de reserva prometia um
    // especialista que ninguém tinha acionado): o vendedor é avisado e assume.
    if (ia.provedor === "frase_padrao") {
      const { data: avisos } = await admin
        .from("wa_conversa_notas")
        .select("id")
        .eq("conversa_id", conversa.id)
        .eq("org_id", orgId)
        .like("body", "[Alerta ao vendedor] sem_ia%")
        .limit(1);
      if (!avisos?.length) {
        // Provedor e código de erro só para o admin interno (nota "[Custo IA]" é filtrada para o
        // cliente); o vendedor recebe um aviso em linguagem simples.
        await admin.from("wa_conversa_notas").insert({
          org_id: orgId,
          conversa_id: conversa.id,
          author_id: null,
          body: `[Custo IA] falha dos provedores: ${ia.falhas.join(", ") || "sem chave de IA configurada"}`,
        });
        await avisarVendedor("sem_ia", "A IA ficou indisponível por um momento.");
      }
      return json({ ok: true, action: "ia_indisponivel", ia }, 200, req);
    }
    // Pergunta específica que o modelo reconheceu como "só uma pessoa resolve": transferência
    // silenciosa (a resposta do modelo é descartada). Pedido de proposta/reunião não entra aqui.
    if (
      !decisaoFixa &&
      decision.transferir_humano &&
      !continuacaoDeConversa(inboundText) &&
      !perguntaComumDeServico(inboundText) &&
      !ehDescricaoDeImagem(inboundText) &&
      !pedidoDeProposta(inboundText) &&
      !emConversaDeAgenda
    ) {
      return await transferirEmSilencio(sanitizeSnippet(decision.reason, 140));
    }

    if (
      !decisaoFixa &&
      fluxo?.aoInteresse === "vendedor" &&
      decision.stage !== "lost" &&
      (decision.handoff_human || decision.stage === "meeting")
    ) {
      return await transferirEmSilencio(sanitizeSnippet(decision.reason, 140));
    }

    if (!decisaoFixa) {
      const revisada = revisarResposta(inboundText, decision.reply, {
        entrega: /^Entrega: (.+)$/m.exec(
          String(conversa.ai_prompt || campanha?.ai_prompt || ""),
        )?.[1],
        emAgenda: emConversaDeAgenda,
      });
      if (revisada.transferir) return await transferirEmSilencio(revisada.transferir);
      decision.reply = revisada.reply;
    }

    if (!decisaoFixa && perguntasFeitas(history) >= MAX_PERGUNTAS) {
      decision.reply = semPerguntas(decision.reply);
    }

    // Horário escolhido: só vale se for exatamente um dos horários livres informados. O
    // compromisso é criado (ou remarcado) com checagem de conflito no banco.
    if (!decisaoFixa && decision.horario_escolhido && vendedorAgenda) {
      const escolhido = horarioValido(decision.horario_escolhido, livres);
      if (!escolhido) {
        decision.reply =
          "Esse horário não está livre na agenda. Posso te oferecer outros? Me diga o dia e o período que fica melhor.";
      } else {
        const alvo = escolhido.inicio;
        const resposta =
          modoRemarcar && reuniaoAtiva
            ? await admin.rpc("agenda_remarcar", {
                p_org: orgId,
                p_id: reuniaoAtiva.id,
                p_novo_inicio: alvo,
                p_motivo: "Pedido do cliente pelo WhatsApp",
              })
            : await admin.rpc("agenda_agendar", {
                p_org: orgId,
                p_vendedor: vendedorAgenda,
                p_inicio: alvo,
                p_duracao_min: 30,
                p_lead_id: lead?.id ?? null,
                p_conversa_id: conversa.id,
                p_titulo: `Reunião com ${lead?.business_name ?? conversa.contact_name ?? "cliente"}`,
                p_origem: "sdr",
                p_notas: null,
                p_campanha_id: conversa.campanha_id ?? null,
              });
        if (resposta.error) {
          const conflito = String(resposta.error.message ?? "").includes("conflito_agenda");
          console.error("wa-ai-sdr agenda", resposta.error.code, conflito ? "conflito" : "");
          if (conflito) {
            decision.reply =
              "Esse horário acabou de ser ocupado. Pode escolher outro? Me diga o dia e o período que fica melhor.";
          } else {
            // Nunca confirmar o que não foi gravado: o vendedor assume e combina o horário.
            return await transferirEmSilencio(
              "Não consegui gravar o horário na agenda; combinar a reunião manualmente",
            );
          }
        } else {
          eventoAgenda = modoRemarcar && reuniaoAtiva ? "remarcou" : "agendou";
          eventoAgendaQuando = formatarHorario(alvo);
          decision.reply =
            eventoAgenda === "remarcou"
              ? `Pronto, remarquei a nossa reunião para ${eventoAgendaQuando}. Vou te lembrar um dia antes, 2 horas antes e 10 minutos antes.`
              : `Perfeito! Deixei a nossa reunião marcada para ${eventoAgendaQuando}. Vou te lembrar um dia antes, 2 horas antes e 10 minutos antes. Até lá!`;
          decision.stage = "meeting";
        }
      }
    }

    // "responded" mantém o cartão em Qualificação; só aceite ou recusa o move.
    // Foto lida pelo sistema nunca encerra o contato: só palavras da própria pessoa.
    if (ehDescricaoDeImagem(inboundText) && decision.stage === "lost" && !decisaoFixa) {
      decision.stage = "responded";
    }
    const recusouAgora = decision.stage === "lost" && lead?.status !== "lost";
    // Aceite: pediu proposta, ligação, reunião ou atendimento. A frase de reserva não conta.
    // Reunião marcada pelo SDR tem alerta próprio ("agendou"); cancelamento também.
    const aceitouAgora =
      !jaAceitou &&
      !eventoAgenda &&
      !decisaoFixa &&
      ia.provedor !== "frase_padrao" &&
      decision.stage !== "lost" &&
      (Boolean(decision.handoff_human) ||
        pedidoDeProposta(inboundText) ||
        decision.stage === "meeting" ||
        decision.stage === "proposta_enviada");
    // Nada foi enviado ainda como proposta: o aceite vai para Negociação. A reunião agendada já
    // moveu o cartão dentro da própria função de agenda.
    const novaEtapa = recusouAgora ? "lost" : aceitouAgora ? "meeting" : null;
    if (lead?.id && novaEtapa && lead.status !== novaEtapa && lead.status !== "won") {
      await admin.rpc("wa_ai_move_lead_kanban", {
        p_org: orgId,
        p_lead_id: lead.id,
        p_status: novaEtapa,
        p_conversa_id: conversa.id,
        p_nota: decision.reason,
      });
    }
    if (recusouAgora) await avisarVendedor("recusou", decision.reason);
    else if (eventoAgenda) {
      await avisarVendedor(eventoAgenda, `Reunião: ${eventoAgendaQuando}`);
    } else if (aceitouAgora) await avisarVendedor("aceitou", decision.reason);
    else if (isFirstLeadReply) await avisarVendedor("respondeu", decision.reason);

    // 4) Seleciona o chip da conversa (ou faz rodízio se indisponível) e envia
    let chipId = conversa.instancia_id as string | null;
    let resolved = chipId ? await instanciaDaOrgComToken(admin, orgId, chipId) : null;
    if (!resolved) {
      const escolha = await selecionarChipParaEnvio(admin, orgId, chipId);
      if (!escolha.chipId) {
        return json({ ok: false, error: "sem_chip_disponivel" }, 503, req);
      }
      chipId = escolha.chipId;
      resolved = await instanciaDaOrgComToken(admin, orgId, chipId);
    }
    if (!resolved || !chipId) {
      return json({ ok: false, error: "token_instancia_indisponivel" }, 503, req);
    }

    const recipient = conversa.normalized_phone || conversa.remote_contact_id;
    const sendResult = await enviarTextoInstancia(resolved.token, recipient, decision.reply);
    if (!sendResult.ok) {
      await admin.from("wa_conversa_notas").insert({
        org_id: orgId,
        conversa_id: conversa.id,
        author_id: null,
        body: `[Agente IA] Não consegui enviar a resposta (HTTP ${sendResult.httpStatus ?? "?"}). Assuma a conversa.`,
      });
      return json({ ok: false, error: "provider_send_failed", detail: sendResult.error }, 502, req);
    }

    const now = new Date().toISOString();
    const providerMessageId = extractProviderMessageId(sendResult.data);

    // user_id é obrigatório e, com a chave de serviço, não há auth.uid() para preenchê-lo.
    const { data: chipOwner } = await admin
      .from("wa_instancias")
      .select("user_id")
      .eq("id", chipId)
      .eq("org_id", orgId)
      .maybeSingle();
    const { error: recordError } = await admin.from("wa_mensagens").insert({
      user_id: chipOwner?.user_id,
      org_id: orgId,
      instancia_id: chipId,
      conversa_id: conversa.id,
      campanha_id: conversa.campanha_id,
      lead_id: conversa.lead_id,
      numero: conversa.normalized_phone,
      remote_contact_id: conversa.remote_contact_id,
      nome_contato: conversa.contact_name,
      direcao: "out",
      tipo: "text",
      texto: decision.reply,
      externo_id: providerMessageId,
      status: "sent",
      lida: true,
      criado_em: now,
    });
    if (recordError) console.error("wa-ai-sdr reply record failed", recordError.code);

    const custo = await registrarCustoIa();

    await admin
      .from("wa_conversas")
      .update({
        ai_turns_count: (conversa.ai_turns_count ?? 0) + 1,
        ai_last_reply_at: now,
        // Recusa encerra a IA; fora isso o vendedor acompanha e pausa se quiser intervir.
        ai_paused: decision.stage === "lost",
        last_message_at: now,
        last_message_preview: sanitizeSnippet(decision.reply, 120),
        last_message_direction: "out",
        last_outbound_at: now,
        updated_at: now,
      })
      .eq("id", conversa.id)
      .eq("org_id", orgId);

    return json(
      {
        ok: true,
        conversation_id: conversa.id,
        stage: decision.stage,
        handoff_human: Boolean(decision.handoff_human),
        ia,
        custo_usd: custo,
      },
      200,
      req,
    );
  }),
);
