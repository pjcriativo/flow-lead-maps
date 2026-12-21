// Worker dos lembretes da agenda interna. Envia os lembretes vencidos pelo chip da própria conversa
// (cliente) ou pelo chip de notificação (vendedor). Não existe cron ligado: sem agendamento no
// banco esta função nunca roda sozinha (ver supabase/ops/agenda_lembretes_cron.sql).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { comCors, corsHeaders, json } from "../_shared/cors.ts";
import {
  enviarTextoInstancia,
  instanciaDaOrgComToken,
  selecionarChipParaEnvio,
} from "../_shared/wa.ts";
import { aindaVale, textoDoLembrete, type TipoLembrete } from "../_shared/wa-agenda.ts";
import { extractProviderMessageId } from "../_shared/whatsapp-delivery-engine.ts";

const URL_APP = "https://business.flowgenius.com.br";
const MAX_TENTATIVAS = 3;
const NOME_DO_TIPO: Record<TipoLembrete, string> = {
  d1: "1 dia antes",
  h2: "2 horas antes",
  m10: "10 minutos antes",
  m10_vendedor: "10 minutos antes (vendedor)",
};

Deno.serve(
  comCors(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405, req);

    const validSecrets = [
      Deno.env.get("WA_WORKER_SECRET") ?? "",
      Deno.env.get("CRON_SECRET") ?? "",
    ].filter(Boolean);
    const headerSecret =
      req.headers.get("x-wa-worker-secret") ?? req.headers.get("x-cron-secret") ?? "";
    const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const autorizado =
      (headerSecret.length > 0 && validSecrets.includes(headerSecret)) ||
      (serviceRole.length > 0 && req.headers.get("Authorization") === `Bearer ${serviceRole}`);
    if (!autorizado) return json({ error: "Não autorizado." }, 401, req);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceRole, {
      auth: { persistSession: false },
    });
    const corpo = await req.json().catch(() => ({}));
    const limite = Math.min(Math.max(Number(corpo.limit) || 20, 1), 50);

    const { data: vencidos, error } = await admin
      .from("agenda_lembretes")
      .select("id,org_id,compromisso_id,tipo,enviar_em,tentativas")
      .eq("status", "pendente")
      .lte("enviar_em", new Date().toISOString())
      .order("enviar_em", { ascending: true })
      .limit(limite);
    if (error) return json({ ok: false, error: "leitura_falhou", code: error.code }, 500, req);

    const resumo = { enviados: 0, ignorados: 0, cancelados: 0, falhas: 0 };
    for (const lembrete of vencidos ?? []) {
      const tipo = lembrete.tipo as TipoLembrete;
      const encerrar = async (status: string, motivo: string | null, extra = {}) => {
        await admin
          .from("agenda_lembretes")
          .update({ status, motivo, ...extra })
          .eq("id", lembrete.id);
      };
      // Reserva a linha: duas execuções ao mesmo tempo não mandam o mesmo lembrete duas vezes.
      const { data: reservado } = await admin
        .from("agenda_lembretes")
        .update({ tentativas: (lembrete.tentativas ?? 0) + 1 })
        .eq("id", lembrete.id)
        .eq("status", "pendente")
        .eq("tentativas", lembrete.tentativas ?? 0)
        .select("id")
        .maybeSingle();
      if (!reservado) continue;

      if (!aindaVale(tipo, lembrete.enviar_em)) {
        await encerrar("ignorado", "lembrete atrasado demais para ainda fazer sentido");
        resumo.ignorados++;
        continue;
      }
      const { data: comp } = await admin
        .from("agenda_compromissos")
        .select("id,org_id,vendedor_id,lead_id,conversa_id,titulo,inicio,status")
        .eq("id", lembrete.compromisso_id)
        .eq("org_id", lembrete.org_id)
        .maybeSingle();
      if (!comp || comp.status !== "agendado") {
        await encerrar("cancelado", "reunião não está mais agendada");
        resumo.cancelados++;
        continue;
      }
      const { data: lead } = comp.lead_id
        ? await admin
            .from("leads")
            .select("business_name,whatsapp_opt_out")
            .eq("id", comp.lead_id)
            .eq("org_id", comp.org_id)
            .maybeSingle()
        : { data: null };
      const paraVendedor = tipo === "m10_vendedor";
      if (!paraVendedor && lead?.whatsapp_opt_out) {
        await encerrar("cancelado", "contato descadastrado");
        resumo.cancelados++;
        continue;
      }
      const { data: conversa } = comp.conversa_id
        ? await admin
            .from("wa_conversas")
            .select(
              "id,instancia_id,normalized_phone,remote_contact_id,contact_name,campanha_id,lead_id",
            )
            .eq("id", comp.conversa_id)
            .eq("org_id", comp.org_id)
            .maybeSingle()
        : { data: null };

      const linkConversa = conversa
        ? `${URL_APP}/dashboard?secao=whatsapp&conversa=${conversa.id}`
        : `${URL_APP}/dashboard?secao=agenda`;
      const texto = textoDoLembrete(tipo, {
        quando: comp.inicio,
        titulo: comp.titulo,
        linkConversa,
        empresa: lead?.business_name ?? conversa?.contact_name ?? null,
      });

      let enviado: { ok: boolean; error?: string; data?: unknown; httpStatus?: number } = {
        ok: false,
        error: "sem_destino",
      };
      let chipUsado: string | null = null;
      let destino = "";
      if (paraVendedor) {
        const { data: membro } = await admin
          .from("memberships")
          .select("whatsapp_notificacao")
          .eq("org_id", comp.org_id)
          .eq("user_id", comp.vendedor_id)
          .maybeSingle();
        destino = String(membro?.whatsapp_notificacao ?? "").replace(/\D/g, "");
        if (destino.length < 10) {
          await encerrar("ignorado", "vendedor sem WhatsApp de alerta cadastrado");
          resumo.ignorados++;
          continue;
        }
        const { data: chipAviso } = await admin
          .from("wa_instancias")
          .select("id")
          .eq("org_id", comp.org_id)
          .eq("is_notification_chip", true)
          .eq("status", "conectado")
          .limit(1)
          .maybeSingle();
        const chip = chipAviso?.id ?? conversa?.instancia_id ?? null;
        const resolvido = chip ? await instanciaDaOrgComToken(admin, comp.org_id, chip) : null;
        if (resolvido?.token) enviado = await enviarTextoInstancia(resolvido.token, destino, texto);
      } else if (conversa) {
        destino = conversa.normalized_phone || conversa.remote_contact_id;
        chipUsado = conversa.instancia_id;
        let resolvido = chipUsado
          ? await instanciaDaOrgComToken(admin, comp.org_id, chipUsado)
          : null;
        if (!resolvido) {
          const escolha = await selecionarChipParaEnvio(admin, comp.org_id, chipUsado);
          chipUsado = escolha.chipId ?? null;
          resolvido = chipUsado
            ? await instanciaDaOrgComToken(admin, comp.org_id, chipUsado)
            : null;
        }
        if (resolvido?.token) enviado = await enviarTextoInstancia(resolvido.token, destino, texto);
      }

      if (!enviado.ok) {
        resumo.falhas++;
        const esgotou = (lembrete.tentativas ?? 0) + 1 >= MAX_TENTATIVAS;
        await admin
          .from("agenda_lembretes")
          .update({
            status: esgotou ? "falhou" : "pendente",
            erro: String(enviado.error ?? "falha no envio").slice(0, 160),
          })
          .eq("id", lembrete.id);
        continue;
      }

      const agora = new Date().toISOString();
      await encerrar("enviado", null, { enviado_em: agora, erro: null });
      resumo.enviados++;
      if (conversa) {
        if (!paraVendedor && chipUsado) {
          const { data: dono } = await admin
            .from("wa_instancias")
            .select("user_id")
            .eq("id", chipUsado)
            .eq("org_id", comp.org_id)
            .maybeSingle();
          await admin.from("wa_mensagens").insert({
            user_id: dono?.user_id,
            org_id: comp.org_id,
            instancia_id: chipUsado,
            conversa_id: conversa.id,
            campanha_id: conversa.campanha_id,
            lead_id: conversa.lead_id,
            numero: conversa.normalized_phone,
            remote_contact_id: conversa.remote_contact_id,
            nome_contato: conversa.contact_name,
            direcao: "out",
            tipo: "text",
            texto,
            externo_id: extractProviderMessageId(enviado.data),
            status: "sent",
            lida: true,
            criado_em: agora,
          });
        }
        await admin.from("wa_conversa_notas").insert({
          org_id: comp.org_id,
          conversa_id: conversa.id,
          author_id: null,
          body: `[Agenda] Lembrete ${NOME_DO_TIPO[tipo]} enviado${paraVendedor ? " ao vendedor" : " ao cliente"}.`,
        });
      }
    }
    return json({ ok: true, ...resumo }, 200, req);
  }),
);
