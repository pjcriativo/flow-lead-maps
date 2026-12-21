// Edge: admin-acoes — mutações das telas de admin (Roles/Staffs/Users). Guard super_admin
// SERVER-SIDE em toda ação (o client é só UX). Tudo escrito com service role, escopado à org
// do super admin (roles/staffs) ou à plataforma (users).
//
// Ações:
//   role_toggle  { papel, ativo }               → liga/desliga um papel na org do admin (org_papeis)
//   staff_add    { email, papel }               → cria (ou acha) o usuário e o vincula à org
//   staff_remove { user_id }                     → remove o membership (não apaga a conta)
//   user_add     { email, papel? }               → cria conta + org própria (admin) ou vincula
//   user_access_set { user_id, liberado }         → libera/bloqueia o acesso à plataforma
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { comCors, corsHeaders, json } from "../_shared/cors.ts";
import { cifrar, decifrar } from "../_shared/cofre.ts";
import { resolverChave } from "../_shared/chaves.ts";
import {
  consolidarContasFinanceirasApify,
  consultarContaFinanceiraApify,
  deduplicarContasFinanceirasApify,
  resumirContaFinanceiraApify,
  type ContaFinanceiraApify,
} from "../_shared/apify-financeiro.ts";
import { buildApiUsagePeriodSummary } from "../_shared/api-usage-summary.ts";
import { planApifyRunLedgerSync, type RemoteApifyRun } from "../_shared/apify-run-ledger.ts";
import { collectUniqueOffsetPages } from "../_shared/offset-pagination.ts";
import { validarEmailAutentico } from "../_shared/email-validation.ts";
import { getMetaOAuthPrerequisiteStatus } from "../_shared/meta-oauth-config.ts";
import { PAPEIS_AGENTE } from "../_shared/agent-runtime.ts";
import { listarModelosOpenAI, verificarAcessoModeloOpenAI } from "../_shared/ai-openai.ts";
import {
  classificarModelo,
  ehCapacidade,
  ehCategoria,
  modeloServeCapacidade,
  planejarSincronizacao,
  precoSuficienteParaAtivar,
  validarPrecosExtras,
  type Categoria,
  type PrecoExtra,
} from "../_shared/ia-catalogo.ts";
import {
  classificarModelosOpenAI,
  ehProvedor,
  mascararChave,
  modeloOpenAICompativel,
  modelosPermitidos,
  redigirSegredos,
  validarFormatoChaveOpenAI,
  type ModeloIa,
  type ProviderId,
} from "../_shared/ai-provider.ts";
import { CAMPOS_AGENTE_WA, lerConfigAgenteWa, testarAgenteWa } from "../_shared/wa-agente-ia.ts";

const PAPEIS = ["admin", "gerente", "vendedor", "sdr", "suporte"];
type Rec = Record<string, unknown>;

// Chaves conhecidas do painel "Chaves e integrações" — a lista sempre aparece, configurada
// ou não; o admin também pode salvar um nome novo (campo livre) que não está aqui.
const CHAVES_CONHECIDAS = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "APIFY_API_TOKEN",
  "GEOAPIFY_API_KEY",
  "RESEND_API_KEY",
  "EVOLUTION_URL",
  "EVOLUTION_API_KEY",
];

Deno.serve(
  comCors(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) return json({ error: "Não autenticado" }, 401);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const { data: perfil } = await admin
      .from("profiles")
      .select("is_super_admin")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (perfil?.is_super_admin !== true) return json({ error: "Acesso negado" }, 403);

    // org do admin (roles/staffs operam nela)
    const { data: minhaOrg } = await admin
      .from("memberships")
      .select("org_id")
      .eq("user_id", userData.user.id)
      .order("criada_em", { ascending: true })
      .limit(1)
      .maybeSingle();
    const orgAdmin = minhaOrg?.org_id ?? null;

    let b: Record<string, unknown> = {};
    try {
      b = await req.json();
    } catch {
      return json({ error: "Body inválido" }, 400);
    }
    const acao = String(b.acao || "");

    const acharUsuarioPorEmail = async (email: string) => {
      const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      return (
        (data?.users ?? []).find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null
      );
    };

    try {
      if (acao === "role_toggle") {
        if (!orgAdmin) return json({ ok: false, reason: "sem_org" });
        const papel = String(b.papel || "");
        if (!PAPEIS.includes(papel)) return json({ ok: false, reason: "papel_invalido" });
        const ativo = b.ativo === true;
        await admin
          .from("org_papeis")
          .upsert({ org_id: orgAdmin, papel, ativo }, { onConflict: "org_id,papel" });
        return json({ ok: true, papel, ativo });
      }

      if (acao === "staff_add") {
        if (!orgAdmin) return json({ ok: false, reason: "sem_org" });
        const email = String(b.email || "")
          .trim()
          .toLowerCase();
        const papel = String(b.papel || "vendedor");
        if (!email.includes("@")) return json({ ok: false, reason: "email_invalido" });
        if (!PAPEIS.includes(papel)) return json({ ok: false, reason: "papel_invalido" });
        // papel precisa estar ATIVO na org (respeita o toggle da tela Roles)
        const { data: rp } = await admin
          .from("org_papeis")
          .select("ativo")
          .eq("org_id", orgAdmin)
          .eq("papel", papel)
          .maybeSingle();
        if (rp && rp.ativo === false) return json({ ok: false, reason: "papel_desativado" });

        let u = await acharUsuarioPorEmail(email);
        if (!u) {
          const { data: novo, error } = await admin.auth.admin.createUser({
            email,
            email_confirm: true,
            password: crypto.randomUUID(),
          });
          if (error)
            return json({ ok: false, reason: "falha_criar_usuario", detalhe: error.message });
          u = novo.user;
        }
        await admin
          .from("memberships")
          .upsert({ org_id: orgAdmin, user_id: u.id, papel }, { onConflict: "org_id,user_id" });
        return json({ ok: true, user_id: u.id, email, papel });
      }

      if (acao === "staff_remove") {
        if (!orgAdmin) return json({ ok: false, reason: "sem_org" });
        const uid = String(b.user_id || "");
        if (uid === userData.user.id) return json({ ok: false, reason: "nao_remova_a_si" });
        await admin.from("memberships").delete().eq("org_id", orgAdmin).eq("user_id", uid);
        return json({ ok: true, removido: uid });
      }

      if (acao === "user_add") {
        const email = String(b.email || "")
          .trim()
          .toLowerCase();
        const valEmail = validarEmailAutentico(email);
        if (!valEmail.valido) {
          return json({ ok: false, reason: "email_invalido", detalhe: valEmail.motivo });
        }
        let u = await acharUsuarioPorEmail(email);
        if (!u) {
          const { data: novo, error } = await admin.auth.admin.createUser({
            email,
            email_confirm: true,
            password: crypto.randomUUID(),
          });
          if (error)
            return json({ ok: false, reason: "falha_criar_usuario", detalhe: error.message });
          u = novo.user;
        }
        // novo usuário de plataforma nasce como ADMIN da própria org (mesmo backfill dos donos)
        let { data: org } = await admin
          .from("orgs")
          .select("id")
          .eq("dono_user_id", u.id)
          .maybeSingle();
        if (!org) {
          const ins = await admin
            .from("orgs")
            .insert({ nome: email.split("@")[0], dono_user_id: u.id })
            .select("id")
            .single();
          org = ins.data;
        }
        if (org)
          await admin
            .from("memberships")
            .upsert(
              { org_id: org.id, user_id: u.id, papel: "admin" },
              { onConflict: "org_id,user_id" },
            );
        // conta adicionada diretamente pelo admin nasce liberada
        await admin.from("profiles").update({ acesso_liberado: true }).eq("id", u.id);
        return json({ ok: true, user_id: u.id, email });
      }

      if (acao === "user_access_set") {
        const userId = String(b.user_id || "");
        const liberado = b.liberado === true;
        // Plano opcional: aceita plano_id (UUID do catálogo) ou plan (slug legado)
        const PLANOS_VALIDOS = ["basico", "pro", "agencia", "enterprise", "starter"];
        const planInformado = String(b.plan || "")
          .toLowerCase()
          .trim();
        const planoIdInformado = String(b.plano_id || "").trim();
        if (!userId) return json({ ok: false, reason: "usuario_invalido" });

        const updatePayload: Record<string, unknown> = { acesso_liberado: liberado };
        // Slug legado (compatibilidade)
        if (
          liberado &&
          planInformado &&
          PLANOS_VALIDOS.includes(planInformado) &&
          !planoIdInformado
        ) {
          updatePayload.plan = planInformado;
        }

        const { data: alvo, error } = await admin
          .from("profiles")
          .update(updatePayload)
          .eq("id", userId)
          .select("id, email, full_name, acesso_liberado, plan")
          .maybeSingle();

        if (error) return json({ ok: false, reason: "falha_atualizar", detalhe: error.message });
        if (!alvo) return json({ ok: false, reason: "usuario_nao_encontrado" });

        if (liberado) {
          const valEmail = validarEmailAutentico(alvo.email);
          if (!valEmail.valido) {
            // Reverte a alteração de acesso se o e-mail não for autêntico
            await admin.from("profiles").update({ acesso_liberado: false }).eq("id", userId);
            return json({
              ok: false,
              reason: "email_invalido",
              detalhe:
                valEmail.motivo ??
                "Não é permitido liberar acesso a contas com e-mail de teste ou descartável.",
            });
          }

          // Garantia secundária: se a conta não tiver org/membership, cria agora ao liberar
          let { data: org } = await admin
            .from("orgs")
            .select("id")
            .eq("dono_user_id", alvo.id)
            .maybeSingle();

          if (!org) {
            const nome =
              String(alvo.full_name || "").trim() ||
              String(alvo.email || "").split("@")[0] ||
              "Organização";
            const ins = await admin
              .from("orgs")
              .insert({ nome, dono_user_id: alvo.id })
              .select("id")
              .single();
            org = ins.data;
          }

          if (org) {
            await admin
              .from("memberships")
              .upsert(
                { org_id: org.id, user_id: alvo.id, papel: "admin" },
                { onConflict: "org_id,user_id" },
              );
          }

          // Se informou plano_id UUID, aplica via RPC (atualiza profiles.plan + orgs.plano_id)
          if (planoIdInformado) {
            await admin.rpc("admin_set_user_plan", {
              p_user: alvo.id,
              p_plano_id: planoIdInformado,
            });
          }
        }

        return json({
          ok: true,
          user_id: alvo.id,
          email: alvo.email,
          acesso_liberado: alvo.acesso_liberado,
          plan: alvo.plan,
        });
      }

      // Atribuição manual de plano pelo admin. Aceita plano_id (UUID do catálogo, preferido)
      // ou plan (slug legado). A RPC atualiza profiles.plan (permissões da UI)
      // e orgs.plano_id (limites/consumo) na mesma transação.
      if (acao === "user_plan_set") {
        const userId = String(b.user_id || "");
        const planoIdInformado = String(b.plano_id || "").trim();
        const planSlug = String(b.plan || "")
          .toLowerCase()
          .trim();
        if (!userId) return json({ ok: false, reason: "usuario_invalido" });
        if (!planoIdInformado && !planSlug)
          return json({ ok: false, reason: "plano_nao_informado" });

        // UUID do catálogo (preferido) — nenhuma lista hardcoded
        if (planoIdInformado) {
          const { data: resultado, error } = await admin.rpc("admin_set_user_plan", {
            p_user: userId,
            p_plano_id: planoIdInformado,
          });
          if (error) return json({ ok: false, reason: "falha_atualizar", detalhe: error.message });
          if (!resultado?.ok)
            return json({ ok: false, reason: resultado?.reason ?? "falha_atualizar" });
          return json({ ok: true, ...resultado });
        }

        // Slug legado (compatibilidade com clientes antigos)
        const PLANOS_VALIDOS = ["basico", "pro", "agencia", "enterprise", "starter"];
        if (!PLANOS_VALIDOS.includes(planSlug))
          return json({ ok: false, reason: "plano_invalido" });
        const { data: resultado, error } = await admin.rpc("admin_set_user_plan", {
          p_user: userId,
          p_plan: planSlug,
        });
        if (error) return json({ ok: false, reason: "falha_atualizar", detalhe: error.message });
        if (!resultado?.ok)
          return json({ ok: false, reason: resultado?.reason ?? "falha_atualizar" });
        return json({ ok: true, ...resultado });
      }

      // Override de limite de leads por conta — define orgs.limite_leads_override sem mudar o plano.
      // null = remover override (volta a respeitar o plano). Só o admin pode setar.
      if (acao === "user_leads_override") {
        const userId = String(b.user_id || "");
        if (!userId) return json({ ok: false, reason: "usuario_invalido" });
        // Aceita null explícito (remover override) ou número
        const override = b.limite === null || b.limite === undefined ? null : Number(b.limite);
        if (override !== null && (isNaN(override) || override < 0))
          return json({ ok: false, reason: "limite_invalido" });

        const { data: resultado, error } = await admin.rpc("admin_set_org_leads_override", {
          p_user: userId,
          p_leads: override,
        });
        if (error) return json({ ok: false, reason: "falha_atualizar", detalhe: error.message });
        if (!resultado?.ok)
          return json({ ok: false, reason: resultado?.reason ?? "falha_atualizar" });
        return json({ ok: true, ...resultado });
      }

      // Override de limite de sites (redesign) por conta — define orgs.limite_sites_override.
      // null = remover override (volta a respeitar o plano).
      if (acao === "user_sites_override") {
        const userId = String(b.user_id || "");
        if (!userId) return json({ ok: false, reason: "usuario_invalido" });
        const override = b.limite === null || b.limite === undefined ? null : Number(b.limite);
        if (override !== null && (isNaN(override) || override < 0))
          return json({ ok: false, reason: "limite_invalido" });

        const { data: resultado, error } = await admin.rpc("admin_set_org_sites_override", {
          p_user: userId,
          p_sites: override,
        });
        if (error) return json({ ok: false, reason: "falha_atualizar", detalhe: error.message });
        if (!resultado?.ok)
          return json({ ok: false, reason: resultado?.reason ?? "falha_atualizar" });
        return json({ ok: true, ...resultado });
      }

      // Adição de redesigns bônus manuais pelo admin — define orgs.sites_bonus.
      if (acao === "user_sites_bonus") {
        const userId = String(b.user_id || "");
        if (!userId) return json({ ok: false, reason: "usuario_invalido" });
        const bonus = Number(b.bonus ?? 0);
        if (isNaN(bonus) || bonus < 0) return json({ ok: false, reason: "bonus_invalido" });

        const { data: resultado, error } = await admin.rpc("admin_set_org_sites_bonus", {
          p_user: userId,
          p_bonus: bonus,
        });
        if (error) return json({ ok: false, reason: "falha_atualizar", detalhe: error.message });
        if (!resultado?.ok)
          return json({ ok: false, reason: resultado?.reason ?? "falha_atualizar" });
        return json({ ok: true, ...resultado });
      }

      // Exclusão segura de conta pelo admin (individual ou em lote).
      // Verifica permissões, protege própria conta / super admins / último admin de org /
      // contas com acesso liberado / chips WhatsApp ativos, limpa FKs não-cascateadas
      // sem apagar dados compartilhados e remove o usuário do Supabase Auth.
      if (acao === "user_delete" || acao === "users_delete_bulk" || acao === "user_delete_forced") {
        const isForced = acao === "user_delete_forced";
        const rawIds =
          acao === "user_delete" || isForced
            ? [String(b.user_id || "")]
            : Array.isArray(b.user_ids)
              ? b.user_ids.map(String)
              : [];
        const userIds = [...new Set(rawIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
        if (!userIds.length || userIds.length > 100) {
          return json({ ok: false, reason: "usuarios_invalidos" }, 400);
        }

        const allowWithData = isForced || b.allow_with_data === true;

        if (isForced) {
          const { data: alvoConfirm } = await admin
            .from("profiles")
            .select("email")
            .eq("id", userIds[0])
            .maybeSingle();
          if (!alvoConfirm) return json({ ok: false, reason: "usuario_nao_encontrado" });
          if (
            String(b.confirmar_email || "")
              .trim()
              .toLowerCase() !== String(alvoConfirm.email ?? "").toLowerCase()
          ) {
            return json({ ok: false, reason: "confirmacao_invalida" });
          }
        }

        let deletedCount = 0;
        let blockedCount = 0;
        let failedCount = 0;
        const results: Array<Record<string, unknown>> = [];

        for (const targetId of userIds) {
          try {
            const { data: alvo } = await admin
              .from("profiles")
              .select("id, email, is_super_admin, acesso_liberado")
              .eq("id", targetId)
              .maybeSingle();

            if (!alvo) {
              blockedCount++;
              results.push({
                user_id: targetId,
                status: "blocked",
                reason: "usuario_nao_encontrado",
              });
              continue;
            }

            if (targetId === userData.user.id) {
              blockedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "blocked",
                reason: "propria_conta",
              });
              continue;
            }

            if (alvo.is_super_admin === true) {
              blockedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "blocked",
                reason: "conta_protegida",
              });
              continue;
            }

            if (alvo.acesso_liberado === true) {
              blockedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "blocked",
                reason: "conta_com_acesso",
              });
              continue;
            }

            // Verifica organizações próprias e vínculos de membros
            const { data: ownedOrgs } = await admin
              .from("orgs")
              .select("id")
              .eq("dono_user_id", targetId);
            const ownedOrgIds = (ownedOrgs ?? []).map((o: { id: string }) => o.id);

            let hasOtherMembers = false;
            for (const orgId of ownedOrgIds) {
              const { count: otherMembers } = await admin
                .from("memberships")
                .select("id", { count: "exact", head: true })
                .eq("org_id", orgId)
                .neq("user_id", targetId);
              if ((otherMembers ?? 0) > 0) {
                hasOtherMembers = true;
                break;
              }
            }
            if (hasOtherMembers) {
              blockedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "blocked",
                reason: "organizacao_com_outros_membros",
              });
              continue;
            }

            // Verifica se é o último admin de alguma outra organização
            const { data: userMemberships } = await admin
              .from("memberships")
              .select("org_id, papel")
              .eq("user_id", targetId);
            let isLastAdminElsewhere = false;
            for (const m of userMemberships ?? []) {
              if (ownedOrgIds.includes(m.org_id)) continue;
              if (m.papel === "admin") {
                const { count: otherAdmins } = await admin
                  .from("memberships")
                  .select("id", { count: "exact", head: true })
                  .eq("org_id", m.org_id)
                  .eq("papel", "admin")
                  .neq("user_id", targetId);
                if ((otherAdmins ?? 0) === 0) {
                  isLastAdminElsewhere = true;
                  break;
                }
              }
            }
            if (isLastAdminElsewhere) {
              blockedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "blocked",
                reason: "ultimo_admin_organizacao",
              });
              continue;
            }

            // Verifica chips WhatsApp conectados/aguardando
            const { count: chipsAtivos } = await admin
              .from("wa_instancias")
              .select("id", { count: "exact", head: true })
              .eq("user_id", targetId)
              .in("status", ["conectado", "aguardando"]);
            if ((chipsAtivos ?? 0) > 0) {
              blockedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "blocked",
                reason: "chip_whatsapp_ativo",
                chips: chipsAtivos,
              });
              continue;
            }

            // Se não for exclusão com dados, verifica se há histórico operacional
            if (!allowWithData) {
              const tablesToCount = [
                "leads",
                "api_consumption_logs",
                "wa_instancias",
                "redes_buscas",
                "sites_publicados",
                "campanhas",
              ];
              let dataCount = 0;
              for (const tbl of tablesToCount) {
                const { count } = await admin
                  .from(tbl)
                  .select("id", { count: "exact", head: true })
                  .eq("user_id", targetId);
                dataCount += count ?? 0;
              }
              if (dataCount > 0) {
                blockedCount++;
                results.push({
                  user_id: targetId,
                  email: alvo.email,
                  status: "blocked",
                  reason: "conta_com_dados",
                  records: dataCount,
                });
                continue;
              }
            }

            // Limpeza segura de referências não-cascateadas (preservando dados de terceiros)
            const cleanupOps = [
              admin.from("leads").update({ assigned_to: null }).eq("assigned_to", targetId),
              admin.from("notificacoes").update({ criado_por: null }).eq("criado_por", targetId),
              admin
                .from("config_chaves")
                .update({ atualizado_por: null })
                .eq("atualizado_por", targetId),
              admin
                .from("config_chaves_auditoria")
                .update({ alterado_por: null })
                .eq("alterado_por", targetId),
              admin.from("apify_chaves").update({ criado_por: null }).eq("criado_por", targetId),
              admin
                .from("apify_chaves_auditoria")
                .update({ alterado_por: null })
                .eq("alterado_por", targetId),
              admin
                .from("campanhas")
                .update({ dispatch_released_by: null })
                .eq("dispatch_released_by", targetId),
              admin
                .from("convites")
                .delete()
                .or(
                  `de_user_id.eq.${targetId},para_user_id.eq.${targetId},por_user_id.eq.${targetId}`,
                ),
            ];
            await Promise.allSettled(cleanupOps);

            if (ownedOrgIds.length > 0) {
              await admin.from("orgs").delete().in("id", ownedOrgIds);
            }

            const { error: authErr } = await admin.auth.admin.deleteUser(targetId);
            if (authErr) {
              failedCount++;
              results.push({
                user_id: targetId,
                email: alvo.email,
                status: "failed",
                reason: "falha_deletar",
                detail: authErr.message,
              });
              continue;
            }

            console.log(
              JSON.stringify({
                event: "admin_user_deleted",
                actor_id: userData.user.id,
                target_user_id: targetId,
                target_email: alvo.email,
                allow_with_data: allowWithData,
                timestamp: new Date().toISOString(),
              }),
            );

            deletedCount++;
            results.push({
              user_id: targetId,
              email: alvo.email,
              status: "deleted",
            });
          } catch (err) {
            failedCount++;
            results.push({
              user_id: targetId,
              status: "failed",
              reason: "falha_deletar",
              detail: err instanceof Error ? err.message : String(err),
            });
          }
        }

        if (isForced) {
          const single = results[0] ?? {};
          if (single.status === "deleted") {
            return json({ ok: true, status: "deleted", user_id: userIds[0], email: single.email });
          }
          return json({
            ok: false,
            reason: single.reason ?? "falha_deletar",
            detalhe: single.detail,
            email: single.email,
          });
        }

        return json({
          ok: failedCount === 0,
          deleted: deletedCount,
          blocked: blockedCount,
          failed: failedCount,
          results,
        });
      }

      // Senha do cliente pelo admin: (a) define uma senha nova/temporária ou (b) gera um link de
      // recuperação para o admin repassar (não depende de e-mail/SMTP). Nunca para super admin.
      if (acao === "user_password_set" || acao === "user_recovery_link") {
        const userId = String(b.user_id || "");
        if (!/^[0-9a-f-]{36}$/i.test(userId))
          return json({ ok: false, reason: "usuario_invalido" }, 400);
        const { data: alvo } = await admin
          .from("profiles")
          .select("email, is_super_admin")
          .eq("id", userId)
          .maybeSingle();
        if (!alvo?.email) return json({ ok: false, reason: "usuario_nao_encontrado" });
        if (alvo.is_super_admin === true && userId !== userData.user.id)
          return json({ ok: false, reason: "conta_protegida" });

        if (acao === "user_password_set") {
          const senha = String(b.senha || "");
          if (senha.length < 8) return json({ ok: false, reason: "senha_curta" });
          const { error } = await admin.auth.admin.updateUserById(userId, {
            password: senha,
            email_confirm: true,
          });
          if (error) return json({ ok: false, reason: "falha_senha", detalhe: error.message });
          return json({ ok: true, user_id: userId, email: alvo.email });
        }

        // O destino do link só pode ser a origem de onde o admin chamou (evita link para domínio
        // de terceiros); sem Origin válida, cai no padrão do Supabase (Site URL).
        let redirectTo: string | undefined;
        try {
          const origem = req.headers.get("origin");
          if (origem) redirectTo = `${new URL(origem).origin}/reset-password`;
        } catch {
          redirectTo = undefined;
        }
        const { data: link, error } = await admin.auth.admin.generateLink({
          type: "recovery",
          email: alvo.email,
          options: redirectTo ? { redirectTo } : undefined,
        });
        if (error || !link?.properties?.action_link)
          return json({
            ok: false,
            reason: "falha_link",
            detalhe: error?.message ?? "link não gerado",
          });
        return json({ ok: true, email: alvo.email, link: link.properties.action_link });
      }

      // ── PLANOS (billing camada 1) ──
      if (acao === "plano_upsert") {
        const p = (b.plano ?? {}) as Record<string, unknown>;
        const nome = String(p.nome || "").trim();
        if (!nome) return json({ ok: false, reason: "nome_obrigatorio" });
        const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
        const valoresNumericos = [
          p.preco,
          p.limite_leads,
          p.limite_sites,
          p.limite_campanhas,
          p.limite_mensagens,
          p.limite_whatsapp,
          p.limite_templates,
          p.limite_segmentos,
          p.limite_instagram_leads,
          p.limite_instagram_audiencia,
          p.limite_instagram_concorrentes,
          p.limite_instagram_cacadas,
          p.limite_instagram_cruzamentos,
          p.limite_instagram_enriquecimentos,
          p.limite_instagram_marcas,
          p.teto_instagram_usd,
        ].filter((v) => v !== "" && v !== null && v !== undefined);
        if (valoresNumericos.some((v) => !Number.isFinite(Number(v)) || Number(v) < 0))
          return json({ ok: false, reason: "limite_invalido" }, 400);
        const linha = {
          nome,
          descricao: String(p.descricao ?? "") || null,
          preco: Number(p.preco ?? 0),
          periodo: p.periodo === "anual" ? "anual" : "mensal",
          limite_leads: num(p.limite_leads),
          limite_sites: num(p.limite_sites),
          limite_campanhas: num(p.limite_campanhas),
          limite_mensagens: num(p.limite_mensagens),
          limite_whatsapp: num(p.limite_whatsapp),
          limite_templates: num(p.limite_templates),
          limite_segmentos: num(p.limite_segmentos),
          has_instagram_search: p.has_instagram_search !== false,
          instagram_nivel:
            p.instagram_nivel === "agencia"
              ? "agencia"
              : p.instagram_nivel === "pro"
                ? "pro"
                : "basico",
          limite_instagram_leads: num(p.limite_instagram_leads) ?? 30,
          limite_instagram_audiencia: num(p.limite_instagram_audiencia) ?? 100,
          limite_instagram_concorrentes: num(p.limite_instagram_concorrentes) ?? 1,
          limite_instagram_cacadas: num(p.limite_instagram_cacadas) ?? 3,
          limite_instagram_cruzamentos: num(p.limite_instagram_cruzamentos) ?? 0,
          limite_instagram_enriquecimentos: num(p.limite_instagram_enriquecimentos) ?? 10,
          limite_instagram_marcas: num(p.limite_instagram_marcas) ?? 1,
          teto_instagram_usd: num(p.teto_instagram_usd) ?? 0.75,
          monitoramento_instagram:
            p.monitoramento_instagram === "daily"
              ? "daily"
              : p.monitoramento_instagram === "weekly"
                ? "weekly"
                : "manual",
          ativo: p.ativo !== false,
        };
        if (p.id) {
          const { error } = await admin.from("planos").update(linha).eq("id", String(p.id));
          if (error)
            return json({ ok: false, reason: "falha_atualizar", detalhe: error.message }, 400);
          return json({ ok: true, id: p.id });
        }
        const { data, error } = await admin.from("planos").insert(linha).select("id").single();
        if (error) return json({ ok: false, reason: "falha_criar", detalhe: error.message });
        return json({ ok: true, id: data.id });
      }

      if (acao === "plano_toggle") {
        const id = String(b.id || "");
        if (!id) return json({ ok: false, reason: "sem_id" });
        await admin
          .from("planos")
          .update({ ativo: b.ativo === true })
          .eq("id", id);
        return json({ ok: true, id, ativo: b.ativo === true });
      }

      if (acao === "plano_delete") {
        const id = String(b.id || "");
        if (!id) return json({ ok: false, reason: "sem_id" });
        // não apaga plano em uso por alguma org (protege a integridade da assinatura)
        const { count } = await admin
          .from("orgs")
          .select("id", { count: "exact", head: true })
          .eq("plano_id", id);
        if ((count ?? 0) > 0) return json({ ok: false, reason: "plano_em_uso", orgs: count });
        await admin.from("planos").delete().eq("id", id);
        return json({ ok: true, removido: id });
      }

      // ── SUPORTE (todas as orgs — o admin vê e responde tudo) ──
      if (acao === "tickets_listar") {
        const { data: tks } = await admin
          .from("tickets")
          .select(
            "id, org_id, autor_user_id, assunto, mensagem, prioridade, status, criado_em, atualizado_em",
          )
          .order("criado_em", { ascending: false });
        const ids = [...new Set((tks ?? []).map((t: Rec) => String(t.autor_user_id)))];
        const { data: perfis } = ids.length
          ? await admin.from("profiles").select("id, email").in("id", ids)
          : { data: [] as Rec[] };
        const emailDe = new Map((perfis ?? []).map((p: Rec) => [String(p.id), p.email]));
        return json({
          ok: true,
          tickets: (tks ?? []).map((t: Rec) => ({
            ...t,
            autor_email: emailDe.get(String(t.autor_user_id)) ?? "?",
          })),
        });
      }

      if (acao === "ticket_responder") {
        const ticketId = String(b.ticket_id || "");
        const texto = String(b.texto || "").trim();
        if (!ticketId || !texto) return json({ ok: false, reason: "faltam_campos" });
        const { error } = await admin
          .from("ticket_respostas")
          .insert({ ticket_id: ticketId, autor_user_id: userData.user.id, eh_admin: true, texto });
        if (error) return json({ ok: false, reason: "falha_inserir", detalhe: error.message });
        return json({ ok: true });
      }

      if (acao === "ticket_status") {
        const ticketId = String(b.ticket_id || "");
        const status = String(b.status || "");
        if (!["aberto", "em_andamento", "resolvido", "fechado"].includes(status))
          return json({ ok: false, reason: "status_invalido" });
        await admin
          .from("tickets")
          .update({ status, atualizado_em: new Date().toISOString() })
          .eq("id", ticketId);
        return json({ ok: true, ticket_id: ticketId, status });
      }

      // ── RELATÓRIOS (todas as orgs; dado real, nada inventado) ──
      // ⚠️ o funil usa o STATUS ATUAL do lead (não há histórico de estágios) — é uma aproximação
      // honesta: um lead que chegou a "proposta enviada" e depois foi marcado 'lost' conta em
      // "perdido", não em "proposta enviada". Documentado também na tela.
      if (acao === "relatorios_ler") {
        const desde = typeof b.desde === "string" ? b.desde : null;
        const ate = typeof b.ate === "string" ? b.ate : null;
        let leadsQuery = admin
          .from("leads")
          .select("origem_fonte, origem_estrategia, status, motivo_perda");
        if (desde) leadsQuery = leadsQuery.gte("created_at", desde);
        if (ate) leadsQuery = leadsQuery.lte("created_at", ate);
        const { data: leadsRows } = await leadsQuery;
        const porFonte = new Map<string, number>();
        const porEstrategia = new Map<string, number>();
        const porMotivo = new Map<string, number>();
        let novos = 0,
          contatados = 0,
          propostaEnviada = 0,
          respondeu = 0,
          ganho = 0,
          perdido = 0;
        for (const r of leadsRows ?? []) {
          const fonte = typeof r.origem_fonte === "string" ? r.origem_fonte : "google_maps";
          porFonte.set(fonte, (porFonte.get(fonte) ?? 0) + 1);
          if (typeof r.origem_estrategia === "string")
            porEstrategia.set(
              r.origem_estrategia,
              (porEstrategia.get(r.origem_estrategia) ?? 0) + 1,
            );
          const st = String(r.status ?? "");
          if (["new", "enriched"].includes(st)) novos++;
          if (!["new", "enriched"].includes(st)) contatados++;
          if (["proposta_enviada", "responded", "meeting", "won"].includes(st)) propostaEnviada++;
          if (["responded", "meeting", "won"].includes(st)) respondeu++;
          if (st === "won") ganho++;
          if (["lost", "nurture"].includes(st)) {
            perdido++;
            if (r.motivo_perda)
              porMotivo.set(
                r.motivo_perda as string,
                (porMotivo.get(r.motivo_perda as string) ?? 0) + 1,
              );
          }
        }

        // consumo do mês vs limite do plano, por org
        const mesRef = new Date().toISOString().slice(0, 7);
        const { data: orgsRows } = await admin
          .from("orgs")
          .select("id, nome, plano_id, dono_user_id");
        const { data: planosRows } = await admin
          .from("planos")
          .select("id, nome, limite_leads, limite_sites, limite_mensagens, limite_campanhas");
        const planoDe = new Map((planosRows ?? []).map((p: Rec) => [String(p.id), p]));
        const { data: consumoRows } = await admin
          .from("consumo_org")
          .select("org_id, leads, sites, mensagens, campanhas")
          .eq("mes_ref", mesRef);
        const consumoDe = new Map((consumoRows ?? []).map((c: Rec) => [String(c.org_id), c]));
        // dono é super_admin da PLATAFORMA → ilimitado de verdade (mesma regra de limite_plano
        // no SQL). Mostrar o limite bruto do plano aqui seria MENTIR sobre o que é aplicado.
        const donoIds = [...new Set((orgsRows ?? []).map((o: Rec) => String(o.dono_user_id)))];
        const { data: perfisDono } = donoIds.length
          ? await admin.from("profiles").select("id, is_super_admin").in("id", donoIds)
          : { data: [] as Rec[] };
        const superDe = new Map(
          (perfisDono ?? []).map((p: Rec) => [String(p.id), p.is_super_admin === true]),
        );
        const consumoPorOrg = (orgsRows ?? []).map((o: Rec) => {
          const plano = planoDe.get(String(o.plano_id)) as Rec | undefined;
          const ilimitada = superDe.get(String(o.dono_user_id)) === true;
          const consumo = (consumoDe.get(String(o.id)) as Rec | undefined) ?? {
            leads: 0,
            sites: 0,
            mensagens: 0,
            campanhas: 0,
          };
          const lim = (v: unknown) => (ilimitada ? null : (v as number | null));
          return {
            org: o.nome,
            plano: ilimitada
              ? `${plano?.nome ?? "—"} (super admin: ilimitado)`
              : (plano?.nome ?? "—"),
            leads: { usado: consumo.leads, limite: lim(plano?.limite_leads) },
            sites: { usado: consumo.sites, limite: lim(plano?.limite_sites) },
            mensagens: { usado: consumo.mensagens, limite: lim(plano?.limite_mensagens) },
            campanhas: { usado: consumo.campanhas, limite: lim(plano?.limite_campanhas) },
          };
        });

        // gasto por mês (livro-caixa) — últimos 12 meses de referência que tiverem linha
        const { data: gastoRows } = await admin.from("redes_buscas").select("mes_ref, custo_usd");
        const gastoPorMesMap = new Map<string, number>();
        for (const r of gastoRows ?? [])
          gastoPorMesMap.set(
            r.mes_ref as string,
            (gastoPorMesMap.get(r.mes_ref as string) ?? 0) + Number(r.custo_usd ?? 0),
          );
        const gastoPorMes = [...gastoPorMesMap.entries()]
          .sort((a, b2) => a[0].localeCompare(b2[0]))
          .map(([mes_ref, total_usd]) => ({ mes_ref, total_usd }));

        return json({
          ok: true,
          periodo: { desde, ate },
          leadsPorFonte: [...porFonte.entries()].map(([fonte, total]) => ({ fonte, total })),
          leadsPorEstrategia: [...porEstrategia.entries()]
            .sort((a, b2) => b2[1] - a[1])
            .map(([estrategia, total]) => ({ estrategia, total })),
          funil: { novos, contatados, propostaEnviada, respondeu, ganho, perdido },
          motivosPerda: [...porMotivo.entries()]
            .sort((a, b2) => b2[1] - a[1])
            .map(([motivo, total]) => ({ motivo, total })),
          consumoPorOrg,
          gastoPorMes,
        });
      }

      if (acao === "instagram_integracoes_listar") {
        const [instancesResult, tokensResult, orgsResult, configResult] = await Promise.all([
          admin
            .from("ig_instancias")
            .select(
              "id,org_id,nome,username_ig,provider,status,meta_ig_user_id,external_account_id,account_type,permissions,connected_at,last_webhook_at,error_message,atualizado_em",
            )
            .order("atualizado_em", { ascending: false }),
          admin.from("ig_instancia_tokens").select("instancia_id,expires_at"),
          admin.from("orgs").select("id,nome"),
          admin
            .from("config_plataforma")
            .select("instagram_oauth_ativo")
            .eq("id", true)
            .maybeSingle(),
        ]);
        const queryError = [
          instancesResult.error,
          tokensResult.error,
          orgsResult.error,
          configResult.error,
        ].find(Boolean);
        if (queryError) return json({ ok: false, reason: "erro_diagnostico_instagram" }, 500);

        const orgNames = new Map(
          (orgsResult.data ?? []).map((org: Rec) => [String(org.id), String(org.nome ?? "—")]),
        );
        const tokenExpiry = new Map(
          (tokensResult.data ?? []).map((token: Rec) => [
            String(token.instancia_id),
            typeof token.expires_at === "string" ? token.expires_at : null,
          ]),
        );
        const safeDiagnostic = (value: unknown) => {
          if (typeof value !== "string" || !value.trim()) return null;
          return /^[A-Za-z0-9_.:/-]{1,120}$/.test(value.trim())
            ? value.trim()
            : "diagnostic_redacted";
        };
        const oauth = getMetaOAuthPrerequisiteStatus((name) => Deno.env.get(name));
        return json({
          ok: true,
          services: {
            oauthEnabled: configResult.data?.instagram_oauth_ativo === true && oauth.configured,
            oauthConfigured: oauth.configured,
            webhookConfigured: Boolean(
              Deno.env.get("META_INSTAGRAM_WEBHOOK_VERIFY_TOKEN")?.trim() &&
              Deno.env.get("META_INSTAGRAM_APP_SECRET")?.trim(),
            ),
          },
          accounts: (instancesResult.data ?? []).map((instance: Rec) => ({
            id: String(instance.id),
            workspaceId: String(instance.org_id),
            workspaceName: orgNames.get(String(instance.org_id)) ?? "—",
            internalName: String(instance.nome ?? "—"),
            username: typeof instance.username_ig === "string" ? instance.username_ig : null,
            provider: String(instance.provider ?? "unknown"),
            status: String(instance.status ?? "unknown"),
            metaUserId:
              typeof instance.meta_ig_user_id === "string" ? instance.meta_ig_user_id : null,
            externalAccountId:
              typeof instance.external_account_id === "string"
                ? instance.external_account_id
                : null,
            accountType: typeof instance.account_type === "string" ? instance.account_type : null,
            permissions: Array.isArray(instance.permissions)
              ? instance.permissions.filter(
                  (permission): permission is string => typeof permission === "string",
                )
              : [],
            connectedAt: typeof instance.connected_at === "string" ? instance.connected_at : null,
            lastWebhookAt:
              typeof instance.last_webhook_at === "string" ? instance.last_webhook_at : null,
            tokenExpiresAt: tokenExpiry.get(String(instance.id)) ?? null,
            errorCode: safeDiagnostic(instance.error_message),
            updatedAt: typeof instance.atualizado_em === "string" ? instance.atualizado_em : null,
          })),
        });
      }

      // config_ler / config_salvar — a linha ÚNICA de config_plataforma (id=true). Cada campo
      // aqui é lido por uma edge de verdade (buscar-redes, redesign-site, send-proposal,
      // publicacao.core, WaCampanhas) como OVERRIDE do valor padrão — nunca decorativo.
      if (acao === "config_ler") {
        const { data: config } = await admin
          .from("config_plataforma")
          .select("*")
          .eq("id", true)
          .maybeSingle();
        const metaOAuth = getMetaOAuthPrerequisiteStatus((name) => Deno.env.get(name));
        return json({
          ok: true,
          config: config ?? {},
          metaOAuth: {
            prerequisitesConfigured: metaOAuth.configured,
            missingSecrets: metaOAuth.missing,
          },
        });
      }

      if (acao === "config_salvar") {
        const NUMERICOS = [
          "teto_rodada_usd",
          "teto_mes_usd",
          "teto_redes_rodada_usd",
          "teto_redes_mes_usd",
          "dias_validade_site",
          "intervalo_disparo_min_seg",
          "intervalo_disparo_max_seg",
          "max_leads_busca",
        ] as const;
        const TEXTOS = [
          "remetente_nome_padrao",
          "remetente_email_padrao",
          "nome_plataforma",
          "logo_url",
          "favicon_url",
          "fonte_leads_padrao",
          "modelo_ia",
          "moeda",
          "simbolo_moeda",
          "fuso_horario",
          "cor_base",
          "cor_secundaria",
          "modelo_openai",
          "seo_titulo",
          "seo_descricao",
          "gdpr_texto",
          "css_personalizado",
        ] as const;
        const BOOLEANOS = [
          "cadastro_usuario_ativo",
          "termos_condicoes_ativo",
          "modo_manutencao_ativo",
          "instagram_oauth_ativo",
        ] as const;
        const patch: Rec = {};
        for (const campo of NUMERICOS) {
          if (campo in b) {
            const v = b[campo];
            patch[campo] = v === null || v === "" ? null : Number(v);
          }
        }
        for (const campo of TEXTOS) {
          if (campo in b) {
            const v = b[campo];
            patch[campo] = typeof v === "string" && v.trim() ? v.trim() : null;
          }
        }
        for (const campo of BOOLEANOS) {
          if (campo in b) patch[campo] = b[campo] === true;
        }
        if (patch.instagram_oauth_ativo === true) {
          const metaOAuth = getMetaOAuthPrerequisiteStatus((name) => Deno.env.get(name));
          if (!metaOAuth.configured) {
            return json({
              ok: false,
              reason: "instagram_oauth_prerequisites_missing",
              missingSecrets: metaOAuth.missing,
            });
          }
        }
        if (Object.keys(patch).length === 0) return json({ ok: false, reason: "nada_para_salvar" });
        patch.atualizado_em = new Date().toISOString();
        const { error } = await admin.from("config_plataforma").update(patch).eq("id", true);
        if (error) return json({ ok: false, reason: "erro_salvar", detalhe: error.message });
        return json({ ok: true });
      }

      // notificacao_enviar / notificacoes_listar — aviso IN-APP pra todos os usuários da
      // PLATAFORMA (profiles). Registra quem recebeu (notificacao_destinatarios). NÃO toca em
      // consumo_org nem em nenhum contador de prospecção — não consome cota nem rampa.
      if (acao === "notificacao_enviar") {
        const titulo = String(b.titulo || "").trim();
        const mensagem = String(b.mensagem || "").trim();
        if (!titulo || !mensagem) return json({ ok: false, reason: "campos_obrigatorios" });
        const { data: perfis } = await admin.from("profiles").select("id");
        const destinatarios = perfis ?? [];
        if (destinatarios.length === 0) return json({ ok: false, reason: "sem_usuarios" });
        const { data: notif, error: errNotif } = await admin
          .from("notificacoes")
          .insert({ titulo, mensagem, criado_por: userData.user.id })
          .select("id")
          .single();
        if (errNotif || !notif)
          return json({ ok: false, reason: "erro_criar", detalhe: errNotif?.message });
        const linhas = destinatarios.map((p: Rec) => ({ notificacao_id: notif.id, user_id: p.id }));
        const { error: errDest } = await admin.from("notificacao_destinatarios").insert(linhas);
        if (errDest)
          return json({ ok: false, reason: "erro_destinatarios", detalhe: errDest.message });
        return json({ ok: true, notificacao_id: notif.id, destinatarios: linhas.length });
      }

      if (acao === "notificacoes_listar") {
        const { data: notifs } = await admin
          .from("notificacoes")
          .select("id, titulo, mensagem, criado_em")
          .order("criado_em", { ascending: false })
          .limit(50);
        const ids = (notifs ?? []).map((n: Rec) => n.id);
        const { data: destRows } = ids.length
          ? await admin
              .from("notificacao_destinatarios")
              .select("notificacao_id, lida_em")
              .in("notificacao_id", ids)
          : { data: [] as Rec[] };
        const porNotif = new Map<string, { total: number; lidas: number }>();
        for (const d of destRows ?? []) {
          const k = String(d.notificacao_id);
          const c = porNotif.get(k) ?? { total: 0, lidas: 0 };
          c.total++;
          if (d.lida_em) c.lidas++;
          porNotif.set(k, c);
        }
        const lista = (notifs ?? []).map((n: Rec) => ({
          ...n,
          total: porNotif.get(String(n.id))?.total ?? 0,
          lidas: porNotif.get(String(n.id))?.lidas ?? 0,
        }));
        return json({ ok: true, notificacoes: lista });
      }

      // assinantes — CRUD manual (sem base de captura ainda; "Enviar e-mail" fica desabilitado
      // no client com o motivo — não há motor de disparo em massa/newsletter hoje).
      if (acao === "assinantes_listar") {
        const { data } = await admin
          .from("assinantes")
          .select("id, email, nome, criado_em")
          .order("criado_em", { ascending: false });
        return json({ ok: true, assinantes: data ?? [] });
      }

      if (acao === "assinante_add") {
        const email = String(b.email || "")
          .trim()
          .toLowerCase();
        const nome = typeof b.nome === "string" && b.nome.trim() ? b.nome.trim() : null;
        if (!email.includes("@")) return json({ ok: false, reason: "email_invalido" });
        const { data, error } = await admin
          .from("assinantes")
          .insert({ email, nome, criado_por: userData.user.id })
          .select("id, email, nome, criado_em")
          .single();
        if (error) {
          if ((error as { code?: string }).code === "23505")
            return json({ ok: false, reason: "email_duplicado" });
          return json({ ok: false, reason: "erro_salvar", detalhe: error.message });
        }
        return json({ ok: true, assinante: data });
      }

      if (acao === "assinante_remove") {
        const id = String(b.id || "");
        if (!id) return json({ ok: false, reason: "id_obrigatorio" });
        await admin.from("assinantes").delete().eq("id", id);
        return json({ ok: true, removido: id });
      }

      // cms_ler / cms_salvar — conteúdo da landing PÚBLICA (site_conteudo). A leitura pública
      // (/, /pricing) é direta por RLS (não passa por edge); aqui é só a ESCRITA do admin.
      if (acao === "cms_ler") {
        const { data } = await admin.from("site_conteudo").select("*").eq("id", true).maybeSingle();
        return json({ ok: true, conteudo: data ?? {} });
      }

      if (acao === "cms_salvar") {
        const CAMPOS_TEXTO = [
          "hero_badge",
          "hero_titulo",
          "hero_titulo_destaque",
          "hero_subtitulo",
          "hero_cta_primario",
          "hero_cta_secundario",
          "hero_disclaimer",
          "features_titulo",
          "features_subtitulo",
          "cta_final_titulo",
          "cta_final_subtitulo",
          "cta_final_botao",
          "footer_texto",
        ] as const;
        const patch: Rec = {};
        for (const campo of CAMPOS_TEXTO) {
          if (campo in b) {
            const v = b[campo];
            patch[campo] = typeof v === "string" && v.trim() ? v.trim() : null;
          }
        }
        if ("planos_json" in b) {
          patch.planos_json = Array.isArray(b.planos_json) ? b.planos_json : null;
        }
        if (Object.keys(patch).length === 0) return json({ ok: false, reason: "nada_para_salvar" });
        patch.atualizado_em = new Date().toISOString();
        const { error } = await admin.from("site_conteudo").update(patch).eq("id", true);
        if (error) return json({ ok: false, reason: "erro_salvar", detalhe: error.message });
        return json({ ok: true });
      }

      // ═══ Cofre de chaves — chaves_listar/chave_salvar/chaves_auditoria_listar ═══
      // O valor completo NUNCA volta pro navegador em NENHUMA dessas ações — só últimos4,
      // status e metadados. Escrita cifra ANTES de gravar (cifrar() em _shared/cofre.ts).
      if (acao === "wa_agente_ler" || acao === "wa_agente_testar") {
        const cfg = await lerConfigAgenteWa(admin);
        const teste = acao === "wa_agente_testar" ? await testarAgenteWa(cfg) : null;
        const { data: rows } = await admin
          .from("config_chaves")
          .select("nome, ultimos4")
          .in("nome", [CAMPOS_AGENTE_WA.chaveOpenai, CAMPOS_AGENTE_WA.chaveAnthropic]);
        const finais = new Map((rows ?? []).map((r: Rec) => [String(r.nome), String(r.ultimos4)]));
        const chave = (p: "openai" | "anthropic", nome: string) => ({
          propria: cfg.chavePropria[p],
          disponivel: !!cfg.chaves[p],
          ultimos4: finais.get(nome) ?? null,
        });
        const { data: falhasRows } = await admin
          .from("wa_ia_falhas")
          .select("provedor,codigo,motivo,recuperado,criado_em")
          .gte("criado_em", new Date(Date.now() - 48 * 3600_000).toISOString())
          .order("criado_em", { ascending: false })
          .limit(10);
        return json({
          ok: true,
          falhas: falhasRows ?? [],
          provedor: cfg.provedor,
          modelo: cfg.modelo,
          modeloAudio: cfg.modeloAudio,
          openai: chave("openai", CAMPOS_AGENTE_WA.chaveOpenai),
          anthropic: chave("anthropic", CAMPOS_AGENTE_WA.chaveAnthropic),
          teste,
        });
      }

      if (acao === "chaves_listar") {
        const { data: rows } = await admin
          .from("config_chaves")
          .select("nome, ultimos4, atualizado_em, atualizado_por");
        const porNome = new Map((rows ?? []).map((r: Rec) => [String(r.nome), r]));
        const todosNomes = [...new Set([...CHAVES_CONHECIDAS, ...porNome.keys()])];
        const idsAutores = [...porNome.values()]
          .map((r) => (r as Rec).atualizado_por as string | null)
          .filter((v): v is string => !!v);
        const { data: perfis } = idsAutores.length
          ? await admin.from("profiles").select("id, email").in("id", idsAutores)
          : { data: [] as Rec[] };
        const emailDe = new Map((perfis ?? []).map((p: Rec) => [String(p.id), p.email as string]));
        const lista = todosNomes.map((nome) => {
          const r = porNome.get(nome) as Rec | undefined;
          return {
            nome,
            configurada: !!r,
            ultimos4: r?.ultimos4 ?? null,
            atualizado_em: r?.atualizado_em ?? null,
            atualizado_por: r?.atualizado_por
              ? (emailDe.get(String(r.atualizado_por)) ?? null)
              : null,
          };
        });
        return json({ ok: true, chaves: lista });
      }

      if (acao === "chave_salvar") {
        const nome = String(b.nome || "")
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, "_");
        const valor = String(b.valor || "");
        if (!nome) return json({ ok: false, reason: "nome_obrigatorio" });
        if (!valor || valor.length < 4) return json({ ok: false, reason: "valor_invalido" });
        const cifrado = await cifrar(valor);
        const ultimos4 = valor.slice(-4);
        const { error } = await admin.from("config_chaves").upsert(
          {
            nome,
            valor_cifrado: cifrado,
            ultimos4,
            atualizado_em: new Date().toISOString(),
            atualizado_por: userData.user.id,
          },
          { onConflict: "nome" },
        );
        if (error) return json({ ok: false, reason: "erro_salvar", detalhe: error.message });
        await admin
          .from("config_chaves_auditoria")
          .insert({ nome, alterado_por: userData.user.id });
        return json({ ok: true, ultimos4 });
      }

      if (acao === "chaves_auditoria_listar") {
        const { data } = await admin
          .from("config_chaves_auditoria")
          .select("nome, alterado_por, alterado_em")
          .order("alterado_em", { ascending: false })
          .limit(50);
        const ids = [
          ...new Set((data ?? []).map((r: Rec) => r.alterado_por as string | null)),
        ].filter((v): v is string => !!v);
        const { data: perfis } = ids.length
          ? await admin.from("profiles").select("id, email").in("id", ids)
          : { data: [] as Rec[] };
        const emailDe = new Map((perfis ?? []).map((p: Rec) => [String(p.id), p.email as string]));
        const auditoria = (data ?? []).map((r: Rec) => ({
          nome: r.nome,
          alterado_em: r.alterado_em,
          email: r.alterado_por ? (emailDe.get(String(r.alterado_por)) ?? "—") : "—",
        }));
        return json({ ok: true, auditoria });
      }

      // chave_efetiva_teste — diagnóstico SEGURO (só o `nome` que o chamador passar; nunca uma
      // chave real gerenciada): resolve via resolverChave() (cofre → fallback) e devolve
      // mascarado. Prova que o mecanismo de resolução funciona de fato no runtime da Edge — o
      // MESMO usado nas outras 11 edges (Deno.env.set NÃO funciona nesse runtime; por isso a
      // resolução é sempre via leitura direta, nunca via mutação do ambiente).
      if (acao === "chave_efetiva_teste") {
        const nome = String(b.nome || "")
          .trim()
          .toUpperCase();
        if (!nome) return json({ ok: false, reason: "nome_obrigatorio" });
        const valor = await resolverChave(admin, nome);
        return json({ ok: true, configurada: !!valor, ultimos4: valor ? valor.slice(-4) : null });
      }

      if (acao === "api_consumo_resumo") {
        const dias = Math.min(Math.max(Math.floor(Number(b.dias) || 30), 1), 365);
        const snapshotAt = new Date().toISOString();
        const desde = new Date(new Date(snapshotAt).getTime() - dias * 86_400_000).toISOString();
        const mesRef = snapshotAt.slice(0, 7);
        const carregarLogsConsumo = async () => {
          try {
            const data = await collectUniqueOffsetPages(
              async (offset, limit) => {
                const pagina = await admin
                  .from("api_consumption_logs")
                  .select(
                    "id, org_id, user_id, service, action, external_id, quantity, cost_usd, cost_brl, metadata, created_at",
                  )
                  .gte("created_at", desde)
                  .lte("created_at", snapshotAt)
                  .order("created_at", { ascending: true })
                  .order("id", { ascending: true })
                  .range(offset, offset + limit - 1);
                if (pagina.error) throw pagina.error;
                return { items: (pagina.data ?? []) as Rec[] };
              },
              (row) => String(row.id),
            );
            return { data, error: null };
          } catch (error) {
            return {
              data: null,
              error: { message: error instanceof Error ? error.message : String(error) },
            };
          }
        };

        const carregarEventosEconomia = async () => {
          try {
            const data = await collectUniqueOffsetPages(
              async (offset, limit) => {
                const pagina = await admin
                  .from("lead_search_events")
                  .select(
                    "id, org_id, user_id, query_key, niche, city, state, requested, catalog_returned, cache_returned, provider_returned, returned_candidates, duplicates_avoided, paid_run_started, reason, created_at",
                  )
                  .gte("created_at", desde)
                  .lte("created_at", snapshotAt)
                  .order("created_at", { ascending: true })
                  .order("id", { ascending: true })
                  .range(offset, offset + limit - 1);
                if (pagina.error) throw pagina.error;
                return { items: (pagina.data ?? []) as Rec[] };
              },
              (row) => String(row.id),
            );
            return { data, error: null };
          } catch (error) {
            return {
              data: null,
              error: { message: error instanceof Error ? error.message : String(error) },
            };
          }
        };

        const [
          logsResult,
          economyEventsResult,
          catalogCountResult,
          profilesResult,
          membershipsResult,
          orgsResult,
          plansResult,
          consumoResult,
          leadCountsResult,
          keysResult,
        ] = await Promise.all([
          carregarLogsConsumo(),
          carregarEventosEconomia(),
          admin.from("lead_catalog").select("place_id", { count: "exact", head: true }),
          admin
            .from("profiles")
            .select("id, email, full_name, is_super_admin, plan, created_at")
            .order("created_at"),
          admin.from("memberships").select("user_id, org_id, criada_em").order("criada_em"),
          admin.from("orgs").select("id, nome, plano_id, dono_user_id"),
          admin.from("planos").select("id, nome, limite_leads, preco"),
          admin.from("consumo_org").select("org_id, leads").eq("mes_ref", mesRef),
          admin.rpc("admin_api_lead_counts", { p_since: desde }),
          admin.from("apify_chaves").select("apelido, valor_cifrado, status").order("ordem"),
        ]);

        const queryError = [
          logsResult.error,
          economyEventsResult.error,
          catalogCountResult.error,
          profilesResult.error,
          membershipsResult.error,
          orgsResult.error,
          plansResult.error,
          consumoResult.error,
          leadCountsResult.error,
        ].find(Boolean);
        if (queryError) {
          return json({ ok: false, reason: "erro_consulta", detalhe: queryError.message }, 500);
        }

        const tokenRows: Array<{ label: string; token: string }> = [];
        const accountErrors: string[] = [];
        const financialAccountErrors: string[] = [];
        if (keysResult.error) {
          const detalhe = `pool: ${keysResult.error.message}`;
          accountErrors.push(detalhe);
          financialAccountErrors.push(detalhe);
        }
        for (const row of keysResult.data ?? []) {
          if (row.status === "invalida") {
            const detalhe = `${String(row.apelido)}: token marcado como invalido`;
            accountErrors.push(detalhe);
            financialAccountErrors.push(detalhe);
            continue;
          }
          try {
            tokenRows.push({
              label: String(row.apelido),
              token: await decifrar(row.valor_cifrado),
            });
          } catch (error) {
            const detalhe = `${String(row.apelido)}: ${error instanceof Error ? error.message : String(error)}`;
            accountErrors.push(detalhe);
            financialAccountErrors.push(detalhe);
          }
        }
        if ((keysResult.data?.length ?? 0) === 0 && !keysResult.error) {
          const fallbackToken = await resolverChave(admin, "APIFY_API_TOKEN");
          if (fallbackToken) tokenRows.push({ label: "chave única", token: fallbackToken });
        }
        if (tokenRows.length === 0 && financialAccountErrors.length === 0) {
          const detalhe = "nenhuma conta Apify configurada para sincronizacao";
          accountErrors.push(detalhe);
          financialAccountErrors.push(detalhe);
        }

        const logs = (logsResult.data ?? []).map((row: Rec) => ({ ...row }));
        const remoteRuns: RemoteApifyRun[] = [];
        const remoteRunIds = new Set<string>();
        const terminalStatuses = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
        for (const tokenRow of tokenRows) {
          try {
            const items = await collectUniqueOffsetPages(
              async (offset, limit) => {
                const params = new URLSearchParams({
                  limit: String(limit),
                  offset: String(offset),
                  startedAfter: desde,
                  startedBefore: snapshotAt,
                });
                const listResponse = await fetch(
                  `https://api.apify.com/v2/acts/compass~crawler-google-places/runs?${params.toString()}`,
                  {
                    headers: { Authorization: `Bearer ${tokenRow.token}` },
                    signal: AbortSignal.timeout(10_000),
                  },
                );
                const listBody = await listResponse.json().catch(() => ({}));
                if (!listResponse.ok || !Array.isArray(listBody?.data?.items)) {
                  throw new Error(`histórico de runs inválido (HTTP ${listResponse.status})`);
                }
                const total = Number(listBody.data.total);
                return {
                  items: listBody.data.items as Rec[],
                  total: Number.isSafeInteger(total) && total >= 0 ? total : null,
                };
              },
              (item) => String(item.id),
            );
            for (const item of items) {
              const runId = typeof item.id === "string" ? item.id : null;
              const startedAt = typeof item.startedAt === "string" ? item.startedAt : null;
              const status = typeof item.status === "string" ? item.status : "UNKNOWN";
              if (
                !runId ||
                !startedAt ||
                !terminalStatuses.has(status) ||
                remoteRunIds.has(runId)
              ) {
                continue;
              }
              remoteRunIds.add(runId);
              remoteRuns.push({
                id: runId,
                status,
                usageTotalUsd: Number.isFinite(Number(item.usageTotalUsd))
                  ? Number(item.usageTotalUsd)
                  : 0,
                startedAt,
                finishedAt: typeof item.finishedAt === "string" ? item.finishedAt : null,
                defaultDatasetId:
                  typeof item.defaultDatasetId === "string" ? item.defaultDatasetId : null,
                keyLabel: tokenRow.label,
              });
            }
          } catch (error) {
            accountErrors.push(
              `${tokenRow.label}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }

        const ledgerActions = planApifyRunLedgerSync(
          logs
            .filter((log) => log.service === "apify_maps")
            .map((log) => ({
              id: String(log.id),
              action: String(log.action),
              external_id: typeof log.external_id === "string" ? log.external_id : null,
              cost_usd: Number(log.cost_usd ?? 0),
              created_at: String(log.created_at),
            })),
          remoteRuns,
        );

        let reconciledRuns = 0;
        for (const ledgerAction of ledgerActions) {
          const { run } = ledgerAction;
          const tokenRow = tokenRows.find((row) => row.label === run.keyLabel);
          const existingLog =
            ledgerAction.kind === "insert_unattributed"
              ? undefined
              : logs.find((log) => String(log.id) === ledgerAction.logId);
          const existingMetadata: Rec =
            existingLog?.metadata &&
            typeof existingLog.metadata === "object" &&
            !Array.isArray(existingLog.metadata)
              ? { ...(existingLog.metadata as Rec) }
              : {};
          if (
            ledgerAction.kind === "update_existing" &&
            typeof existingMetadata.cost_reconciled_at === "string" &&
            Math.abs(Number(existingLog?.cost_usd ?? 0) - run.usageTotalUsd) <= 0.0001
          ) {
            continue;
          }
          let itemCount = Number(existingLog?.quantity ?? 0);
          if (itemCount === 0 && run.defaultDatasetId && tokenRow) {
            try {
              const datasetResponse = await fetch(
                `https://api.apify.com/v2/datasets/${encodeURIComponent(run.defaultDatasetId)}`,
                {
                  headers: { Authorization: `Bearer ${tokenRow.token}` },
                  signal: AbortSignal.timeout(10_000),
                },
              );
              if (datasetResponse.ok) {
                const datasetBody = await datasetResponse.json().catch(() => ({}));
                const remoteItemCount = Number(datasetBody?.data?.itemCount);
                if (Number.isFinite(remoteItemCount)) itemCount = remoteItemCount;
              }
            } catch (error) {
              accountErrors.push(
                `dataset ${run.defaultDatasetId}: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          }

          const reconciledAt = new Date().toISOString();
          const nextMetadata: Rec = {
            ...existingMetadata,
            run_status: run.status,
            dataset_id: run.defaultDatasetId,
            key_label: run.keyLabel,
            started_at: run.startedAt,
            finished_at: run.finishedAt,
            cost_source: "apify_usage_total_usd",
            cost_reconciled_at: reconciledAt,
            attribution:
              ledgerAction.kind === "insert_unattributed"
                ? "legacy_run_without_user_link"
                : "user_linked",
          };
          const payload: Rec = {
            service: "apify_maps",
            action:
              ledgerAction.kind === "insert_unattributed"
                ? "provider_run_unattributed"
                : "search_run_reconciled",
            external_id: run.id,
            quantity: itemCount,
            cost_usd: run.usageTotalUsd,
            cost_brl: run.usageTotalUsd * 5.6,
            metadata: nextMetadata,
          };

          if (ledgerAction.kind === "insert_unattributed") {
            const { data: inserted, error: insertError } = await admin
              .from("api_consumption_logs")
              .insert({ ...payload, org_id: null, user_id: null, created_at: run.startedAt })
              .select(
                "id, org_id, user_id, service, action, external_id, quantity, cost_usd, cost_brl, metadata, created_at",
              )
              .single();
            if (insertError) {
              if (insertError.code !== "23505") {
                accountErrors.push(`run ${run.id}: ${insertError.message}`);
              }
              continue;
            }
            logs.push(inserted as Rec);
            reconciledRuns += 1;
            continue;
          }

          const { error: updateError } = await admin
            .from("api_consumption_logs")
            .update(payload)
            .eq("id", ledgerAction.logId);
          if (updateError) {
            accountErrors.push(`run ${run.id}: ${updateError.message}`);
            continue;
          }
          if (existingLog) Object.assign(existingLog, payload);
          reconciledRuns += 1;
        }

        const periodSummary = buildApiUsagePeriodSummary({
          profiles: (profilesResult.data ?? []).map((row: Rec) => ({
            id: String(row.id),
            email: typeof row.email === "string" ? row.email : null,
            full_name: typeof row.full_name === "string" ? row.full_name : null,
            is_super_admin: row.is_super_admin === true,
            plan: typeof row.plan === "string" ? row.plan : null,
          })),
          memberships: (membershipsResult.data ?? []).map((row: Rec) => ({
            user_id: String(row.user_id),
            org_id: String(row.org_id),
            criada_em: typeof row.criada_em === "string" ? row.criada_em : null,
          })),
          orgs: (orgsResult.data ?? []).map((row: Rec) => ({
            id: String(row.id),
            nome: typeof row.nome === "string" ? row.nome : null,
            plano_id: typeof row.plano_id === "string" ? row.plano_id : null,
            dono_user_id: typeof row.dono_user_id === "string" ? row.dono_user_id : null,
          })),
          plans: (plansResult.data ?? []).map((row: Rec) => ({
            id: String(row.id),
            nome: typeof row.nome === "string" ? row.nome : null,
            limite_leads: Number.isFinite(Number(row.limite_leads))
              ? Number(row.limite_leads)
              : null,
            preco: Number.isFinite(Number(row.preco)) ? Number(row.preco) : null,
          })),
          orgConsumption: (consumoResult.data ?? []).map((row: Rec) => ({
            org_id: String(row.org_id),
            leads: Number.isFinite(Number(row.leads)) ? Number(row.leads) : 0,
          })),
          userLeadCounts: (leadCountsResult.data ?? []).map((row: Rec) => ({
            user_id: String(row.user_id),
            leads_period: Number.isFinite(Number(row.leads_period)) ? Number(row.leads_period) : 0,
            leads_month: Number.isFinite(Number(row.leads_month)) ? Number(row.leads_month) : 0,
            apify_leads_period: Number.isFinite(Number(row.apify_leads_period))
              ? Number(row.apify_leads_period)
              : 0,
          })),
          logs: logs.map((row: Rec) => ({
            user_id: typeof row.user_id === "string" ? row.user_id : null,
            org_id: typeof row.org_id === "string" ? row.org_id : null,
            service: String(row.service),
            action: typeof row.action === "string" ? row.action : null,
            quantity: Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : 0,
            cost_usd: Number.isFinite(Number(row.cost_usd)) ? Number(row.cost_usd) : 0,
            cost_brl: Number.isFinite(Number(row.cost_brl)) ? Number(row.cost_brl) : 0,
          })),
        });

        const economyEvents = economyEventsResult.data ?? [];
        const newApifyLeads = periodSummary.users.reduce(
          (total, user) => total + user.apify_leads_generated_period,
          0,
        );
        const economyByQuery = new Map<
          string,
          {
            query_key: string;
            niche: string;
            city: string;
            searches: number;
            reused_leads: number;
            paid_runs: number;
            duplicates_avoided: number;
          }
        >();
        let reusedLeads = 0;
        let catalogLeads = 0;
        let cacheLeads = 0;
        let paidRunsStarted = 0;
        let paidRunsAvoided = 0;
        let duplicatesAvoided = 0;
        let returnedCandidates = 0;
        for (const event of economyEvents) {
          const catalog = Number(event.catalog_returned ?? 0);
          const cache = Number(event.cache_returned ?? 0);
          const duplicates = Number(event.duplicates_avoided ?? 0);
          const returned = Number(event.returned_candidates ?? 0);
          const paid = event.paid_run_started === true;
          catalogLeads += catalog;
          cacheLeads += cache;
          reusedLeads += catalog + cache;
          duplicatesAvoided += duplicates;
          returnedCandidates += returned;
          if (paid) paidRunsStarted += 1;
          else paidRunsAvoided += 1;

          const key = String(event.query_key);
          const current = economyByQuery.get(key) ?? {
            query_key: key,
            niche: String(event.niche ?? ""),
            city: String(event.city ?? ""),
            searches: 0,
            reused_leads: 0,
            paid_runs: 0,
            duplicates_avoided: 0,
          };
          current.searches += 1;
          current.reused_leads += catalog + cache;
          current.paid_runs += paid ? 1 : 0;
          current.duplicates_avoided += duplicates;
          economyByQuery.set(key, current);
        }

        const accounts: Array<{
          label: string;
          account_id: string;
          username: string;
          token_count: number;
          usage_usd: number;
          limit_usd: number;
          remaining_usd: number;
          included_credits_usd: number;
          included_credits_remaining_usd: number;
          hard_limit_usd: number;
          hard_remaining_usd: number;
        }> = [];
        const consultasFinanceiras = await Promise.all(
          tokenRows.map(async (row) => ({
            row,
            consulta: await consultarContaFinanceiraApify(row.token),
          })),
        );
        const contasPorToken: Array<{ label: string; conta: ContaFinanceiraApify }> = [];
        for (const { row, consulta } of consultasFinanceiras) {
          if (consulta.situacao !== "ok") {
            const detalhe = `${row.label}: ${consulta.motivo}`;
            accountErrors.push(detalhe);
            financialAccountErrors.push(detalhe);
            continue;
          }
          contasPorToken.push({ label: row.label, conta: consulta.conta });
        }
        const contasUnicas = deduplicarContasFinanceirasApify(
          contasPorToken.map((row) => row.conta),
        );
        for (const conta of contasUnicas) {
          const tokensDaConta = contasPorToken.filter(
            (row) => row.conta.accountId === conta.accountId,
          );
          const resumoConta = resumirContaFinanceiraApify(conta);
          accounts.push({
            label: tokensDaConta.map((row) => row.label).join(" + "),
            account_id: conta.accountId,
            username: conta.username,
            token_count: tokensDaConta.length,
            usage_usd: resumoConta.usageUsd,
            // Compatibilidade: estes campos sempre representaram o teto mensal da conta.
            // A API oficial /limits devolve o mesmo valor exibido como "uso / limite" na Apify.
            limit_usd: resumoConta.limitUsd,
            remaining_usd: resumoConta.remainingUsd,
            included_credits_usd: resumoConta.includedCreditsUsd,
            included_credits_remaining_usd: resumoConta.includedCreditsRemainingUsd,
            hard_limit_usd: conta.hardLimitUsd,
            hard_remaining_usd: conta.hardRemainingUsd,
          });
        }

        const consolidado = consolidarContasFinanceirasApify(
          contasPorToken.map((row) => row.conta),
        );
        const financialComplete =
          tokenRows.length > 0 &&
          financialAccountErrors.length === 0 &&
          consolidado.accountCount > 0;

        return json({
          ok: true,
          period_days: dias,
          period_started_at: desde,
          total_cost_usd: periodSummary.totalCostUsd,
          total_cost_brl: periodSummary.totalCostBrl,
          attributed_cost_usd: periodSummary.totalCostUsd - periodSummary.unattributedCostUsd,
          attributed_cost_brl: periodSummary.totalCostBrl - periodSummary.unattributedCostBrl,
          attributed_apify_cost_usd:
            periodSummary.attributedApifyCostUsd - periodSummary.unattributedApifyCostUsd,
          unattributed_cost_usd: periodSummary.unattributedCostUsd,
          unattributed_cost_brl: periodSummary.unattributedCostBrl,
          unattributed_requests: periodSummary.unattributedRequests,
          unattributed_items: periodSummary.unattributedItems,
          total_requests: periodSummary.totalRequests,
          total_leads_crawled: periodSummary.totalItemsCharged,
          lead_economy: {
            catalog_total: catalogCountResult.count ?? 0,
            searches: economyEvents.length,
            catalog_leads: catalogLeads,
            cache_leads: cacheLeads,
            reused_leads: reusedLeads,
            returned_candidates: returnedCandidates,
            reuse_rate: returnedCandidates > 0 ? Math.min(1, reusedLeads / returnedCandidates) : 0,
            paid_runs_started: paidRunsStarted,
            paid_runs_avoided: paidRunsAvoided,
            duplicates_avoided: duplicatesAvoided,
            new_apify_leads: newApifyLeads,
            cost_per_new_lead_usd:
              newApifyLeads > 0 ? periodSummary.attributedApifyCostUsd / newApifyLeads : 0,
            top_queries: [...economyByQuery.values()]
              .sort(
                (a, b) =>
                  b.reused_leads - a.reused_leads ||
                  b.duplicates_avoided - a.duplicates_avoided ||
                  b.searches - a.searches,
              )
              .slice(0, 10),
          },
          top_users: periodSummary.users,
          service_breakdown: periodSummary.services,
          apify_account: {
            usage_usd: financialComplete ? consolidado.usageUsd : null,
            limit_usd: financialComplete ? consolidado.limitUsd : null,
            remaining_usd: financialComplete ? consolidado.remainingUsd : null,
            included_credits_usd: financialComplete ? consolidado.includedCreditsUsd : null,
            included_credits_remaining_usd: financialComplete
              ? consolidado.includedCreditsRemainingUsd
              : null,
            hard_limit_usd: financialComplete ? consolidado.limitUsd : null,
            hard_remaining_usd: financialComplete ? consolidado.remainingUsd : null,
            financial_complete: financialComplete,
            financial_sync_error:
              financialAccountErrors.length > 0 ? financialAccountErrors.join(" | ") : null,
            synced_at: new Date().toISOString(),
            reconciled_runs: reconciledRuns,
            accounts,
            sync_error: accountErrors.length > 0 ? accountErrors.join(" | ") : null,
          },
        });
      }

      // ═══ POOL DE CHAVES APIFY (rodízio por esgotamento) ═══
      // O valor da chave NUNCA volta em nenhuma ação — só ultimos4/status/metadados.

      // Testa uma chave contra /users/me + /users/me/limits (grátis) e PERSISTE o resultado —
      // sucesso, falha COM O MOTIVO REAL da Apify, ou "resposta ilegível". Usado pelo botão
      // "Testar" e automaticamente ao adicionar.
      const testarChaveApify = async (id: string, tokenChave: string) => {
        const agora = new Date().toISOString();
        let resultado: Rec;
        let patch: Rec;
        const consulta = await consultarContaFinanceiraApify(tokenChave);
        if (consulta.situacao === "invalida") {
          patch = {
            status: "invalida",
            testada_em: agora,
            teste_ok: false,
            teste_detalhe: consulta.motivo,
            atualizado_em: agora,
          };
          resultado = { ok: true, situacao: "invalida", motivo: consulta.motivo };
        } else if (consulta.situacao === "erro") {
          const motivo = `falha ao sincronizar conta Apify: ${consulta.motivo}`;
          patch = {
            testada_em: agora,
            teste_ok: false,
            teste_detalhe: motivo,
            atualizado_em: agora,
          };
          resultado = { ok: true, situacao: "ilegivel", motivo };
        } else {
          const conta = consulta.conta;
          patch = {
            testada_em: agora,
            teste_ok: true,
            teste_detalhe: null,
            // O campo legado alimenta o rodizio/painel e deve refletir quanto ainda pode ser
            // consumido antes do bloqueio configurado, nao apenas os creditos incluidos no plano.
            credito_estimado: conta.hardRemainingUsd,
            atualizado_em: agora,
          };
          resultado = {
            ok: true,
            situacao: "ok",
            restante: conta.hardRemainingUsd,
            max: conta.hardLimitUsd,
            uso: conta.usageUsd,
            conta_apify_id: conta.accountId,
            conta_apify_username: conta.username,
            creditos_plano_usd: conta.planCreditsUsd,
            uso_mensal_usd: conta.usageUsd,
            saldo_creditos_usd: conta.planRemainingUsd,
            limite_duro_usd: conta.hardLimitUsd,
            saldo_limite_usd: conta.hardRemainingUsd,
            ciclo_inicio: conta.cycleStartAt,
            ciclo_fim: conta.cycleEndAt,
            saldo_sincronizado_em: agora,
          };
        }
        const { error: persistenciaError } = await admin
          .from("apify_chaves")
          .update(patch)
          .eq("id", id);
        if (persistenciaError) {
          return {
            ok: false,
            situacao: "persistencia",
            motivo: `A Apify respondeu, mas nao foi possivel salvar o teste: ${persistenciaError.message}`,
          };
        }
        return resultado;
      };

      if (acao === "apify_pool_listar") {
        const { data: chaves, error: chavesError } = await admin
          .from("apify_chaves")
          .select(
            "id, apelido, ultimos4, ordem, status, esgotada_em, ultimo_uso, credito_estimado, criado_em, testada_em, teste_ok, teste_detalhe, valor_cifrado",
          )
          .order("ordem", { ascending: true });
        if (chavesError) {
          return json(
            {
              ok: false,
              reason: "erro_pool",
              detalhe: `Falha ao ler o pool: ${chavesError.message}`,
            },
            500,
          );
        }
        const sincronizadas = await Promise.all(
          (chaves ?? []).map(async (chave: Rec) => {
            const publica = { ...chave };
            delete publica.valor_cifrado;
            try {
              const token = await decifrar(String(chave.valor_cifrado));
              const consulta = await consultarContaFinanceiraApify(token);
              if (consulta.situacao === "ok") {
                const conta = consulta.conta;
                const sincronizadaEm = new Date().toISOString();
                return {
                  ...publica,
                  credito_estimado: conta.hardRemainingUsd,
                  testada_em: sincronizadaEm,
                  teste_ok: true,
                  teste_detalhe: null,
                  conta_apify_id: conta.accountId,
                  conta_apify_username: conta.username,
                  creditos_plano_usd: conta.planCreditsUsd,
                  uso_mensal_usd: conta.usageUsd,
                  saldo_creditos_usd: conta.planRemainingUsd,
                  limite_duro_usd: conta.hardLimitUsd,
                  saldo_limite_usd: conta.hardRemainingUsd,
                  ciclo_inicio: conta.cycleStartAt,
                  ciclo_fim: conta.cycleEndAt,
                  saldo_sincronizado_em: sincronizadaEm,
                  saude_live: "ok",
                };
              }
              return {
                ...publica,
                testada_em: new Date().toISOString(),
                teste_ok: false,
                teste_detalhe: consulta.motivo,
                saude_live: consulta.situacao,
              };
            } catch (error) {
              return {
                ...publica,
                teste_ok: false,
                teste_detalhe: `cofre ilegível: ${error instanceof Error ? error.message : String(error)}`,
                saude_live: "erro",
              };
            }
          }),
        );
        // gasto acumulado por chave (livro-caixa: redes sociais + google maps)
        const [
          gastosRedesResult,
          gastosMapsResult,
          ultimaBuscaRedesResult,
          ultimaBuscaMapsResult,
          auditoriaResult,
        ] = await Promise.all([
          admin
            .from("redes_buscas")
            .select("chave_apelido, custo_usd")
            .not("chave_apelido", "is", null),
          admin
            .from("api_consumption_logs")
            .select("metadata, cost_usd")
            .eq("service", "apify_maps"),
          admin
            .from("redes_buscas")
            .select("chave_apelido, fonte, estrategia, custo_usd, criado_em, status")
            .not("chave_apelido", "is", null)
            .order("criado_em", { ascending: false })
            .limit(1)
            .maybeSingle(),
          admin
            .from("api_consumption_logs")
            .select("metadata, action, cost_usd, created_at")
            .eq("service", "apify_maps")
            .order("created_at", { ascending: false })
            .limit(20),
          admin
            .from("apify_chaves_auditoria")
            .select("apelido, acao, alterado_por, alterado_em")
            .order("alterado_em", { ascending: false })
            .limit(20),
        ]);
        const poolQueryError = [
          gastosRedesResult.error,
          gastosMapsResult.error,
          ultimaBuscaRedesResult.error,
          ultimaBuscaMapsResult.error,
          auditoriaResult.error,
        ].find(Boolean);
        if (poolQueryError) {
          return json(
            {
              ok: false,
              reason: "erro_pool",
              detalhe: `Falha ao completar os dados do pool: ${poolQueryError.message}`,
            },
            500,
          );
        }
        const gastosRedes = gastosRedesResult.data;
        const gastosMaps = gastosMapsResult.data;
        const auditoria = auditoriaResult.data;
        const gastoPorChave = new Map<string, number>();

        const ultimaBuscaMapsRow = (ultimaBuscaMapsResult.data ?? []).find((row: Rec) => {
          const metadata = row.metadata as Record<string, unknown> | null;
          return typeof metadata?.key_label === "string";
        });
        const ultimaBuscaMaps = ultimaBuscaMapsRow
          ? {
              chave_apelido: String(
                (ultimaBuscaMapsRow.metadata as Record<string, unknown>).key_label,
              ),
              fonte: "google_maps",
              estrategia: String(ultimaBuscaMapsRow.action ?? "search_run"),
              custo_usd: Number(ultimaBuscaMapsRow.cost_usd ?? 0),
              criado_em: String(ultimaBuscaMapsRow.created_at),
              status: String(
                (ultimaBuscaMapsRow.metadata as Record<string, unknown>).status ?? "concluída",
              ),
            }
          : null;
        const ultimaBusca = [ultimaBuscaRedesResult.data, ultimaBuscaMaps]
          .filter((row) => row !== null)
          .sort(
            (left, right) =>
              new Date(String(right.criado_em)).getTime() -
              new Date(String(left.criado_em)).getTime(),
          )[0];

        for (const g of gastosRedes ?? []) {
          gastoPorChave.set(
            g.chave_apelido as string,
            (gastoPorChave.get(g.chave_apelido as string) ?? 0) + Number(g.custo_usd ?? 0),
          );
        }
        for (const g of gastosMaps ?? []) {
          // A API de consumo salva a chave em metadata.key_label
          const apelido = (g.metadata as Record<string, unknown>)?.key_label;
          if (apelido && typeof apelido === "string") {
            gastoPorChave.set(apelido, (gastoPorChave.get(apelido) ?? 0) + Number(g.cost_usd ?? 0));
          }
        }
        const primeiraChaveDaConta = new Map<string, string>();
        const lista = sincronizadas.map((c: Rec) => {
          const accountId = typeof c.conta_apify_id === "string" ? c.conta_apify_id : null;
          const compartilhadaCom = accountId ? (primeiraChaveDaConta.get(accountId) ?? null) : null;
          if (accountId && !compartilhadaCom)
            primeiraChaveDaConta.set(accountId, String(c.apelido));
          return {
            ...c,
            conta_compartilhada_com: compartilhadaCom,
            gasto_acumulado: gastoPorChave.get(String(c.apelido)) ?? 0,
          };
        });
        const ativas = lista.filter((c: Rec) => c.status === "ativa").length;
        const contasAtivas = new Set(
          lista
            .filter(
              (c: Rec) =>
                c.status === "ativa" &&
                c.saude_live === "ok" &&
                Number(c.saldo_limite_usd) > 0.1 &&
                typeof c.conta_apify_id === "string",
            )
            .map((c: Rec) => String(c.conta_apify_id)),
        ).size;
        const contasSaudeDesconhecida = lista.filter(
          (c: Rec) => c.status === "ativa" && c.saude_live === "erro",
        ).length;
        return json({
          ok: true,
          chaves: lista,
          ativas,
          contas_ativas: contasAtivas,
          contas_saude_desconhecida: contasSaudeDesconhecida,
          ultima_busca: ultimaBusca ?? null,
          auditoria: auditoria ?? [],
        });
      }

      if (acao === "apify_chave_add") {
        const apelido = String(b.apelido || "").trim();
        const valor = String(b.valor || "").trim();
        if (!apelido) return json({ ok: false, reason: "apelido_obrigatorio" });
        // validação de formato: token da Apify começa com "apify_api_"; e-mail/espaço é
        // claramente OUTRA coisa (o dono chegou a colar o e-mail achando que era o campo)
        if (valor.includes("@") || /\s/.test(valor) || valor.length < 20)
          return json({ ok: false, reason: "formato_invalido" });
        const { data: ult } = await admin
          .from("apify_chaves")
          .select("ordem")
          .order("ordem", { ascending: false })
          .limit(1)
          .maybeSingle();
        const { data: nova, error } = await admin
          .from("apify_chaves")
          .insert({
            apelido,
            valor_cifrado: await cifrar(valor),
            ultimos4: valor.slice(-4),
            ordem: (ult?.ordem ?? -1) + 1,
            criado_por: userData.user.id,
          })
          .select("id")
          .single();
        if (error || !nova) {
          if ((error as { code?: string } | null)?.code === "23505")
            return json({ ok: false, reason: "apelido_duplicado" });
          return json({ ok: false, reason: "erro_salvar", detalhe: error?.message });
        }
        await admin
          .from("apify_chaves_auditoria")
          .insert({ apelido, acao: "adicionada", alterado_por: userData.user.id });
        // TESTE AUTOMÁTICO na hora — o dono vê imediatamente se a chave funciona
        const teste = await testarChaveApify(nova.id, valor);
        return json({ ok: true, id: nova.id, teste });
      }

      if (acao === "apify_chave_importar_secret") {
        // migra a chave única (cofre/secret APIFY_API_TOKEN) pro pool — o valor NUNCA sai do
        // servidor: resolve aqui, cifra aqui, grava aqui. Útil na virada pro rodízio.
        const apelido = String(b.apelido || "principal").trim();
        const valor = await resolverChave(admin, "APIFY_API_TOKEN");
        if (!valor) return json({ ok: false, reason: "secret_ausente" });
        const { data: ult } = await admin
          .from("apify_chaves")
          .select("ordem")
          .order("ordem", { ascending: false })
          .limit(1)
          .maybeSingle();
        const { error } = await admin.from("apify_chaves").insert({
          apelido,
          valor_cifrado: await cifrar(valor),
          ultimos4: valor.slice(-4),
          ordem: (ult?.ordem ?? -1) + 1,
          criado_por: userData.user.id,
        });
        if (error) {
          if ((error as { code?: string }).code === "23505")
            return json({ ok: false, reason: "apelido_duplicado" });
          return json({ ok: false, reason: "erro_salvar", detalhe: error.message });
        }
        await admin
          .from("apify_chaves_auditoria")
          .insert({ apelido, acao: "importada_do_cofre", alterado_por: userData.user.id });
        return json({ ok: true, ultimos4: valor.slice(-4) });
      }

      if (acao === "apify_chave_remove") {
        const id = String(b.id || "");
        const { data: linha } = await admin
          .from("apify_chaves")
          .delete()
          .eq("id", id)
          .select("apelido")
          .maybeSingle();
        if (!linha) return json({ ok: false, reason: "nao_encontrada" });
        await admin
          .from("apify_chaves_auditoria")
          .insert({ apelido: linha.apelido, acao: "removida", alterado_por: userData.user.id });
        return json({ ok: true });
      }

      if (acao === "apify_chave_status") {
        const id = String(b.id || "");
        const status = String(b.status || "");
        if (!["ativa", "esgotada", "invalida", "desativada"].includes(status))
          return json({ ok: false, reason: "status_invalido" });
        const agora = new Date().toISOString();
        const { data: linha } = await admin
          .from("apify_chaves")
          .update({
            status,
            atualizado_em: agora,
            esgotada_em: status === "esgotada" ? agora : null,
          })
          .eq("id", id)
          .select("apelido")
          .maybeSingle();
        if (!linha) return json({ ok: false, reason: "nao_encontrada" });
        await admin.from("apify_chaves_auditoria").insert({
          apelido: linha.apelido,
          acao: `${status}_manual`,
          alterado_por: userData.user.id,
        });
        return json({ ok: true });
      }

      if (acao === "apify_chave_ordem") {
        const id = String(b.id || "");
        const direcao = b.direcao === "subir" ? "subir" : "descer";
        const { data: atual } = await admin
          .from("apify_chaves")
          .select("id, ordem")
          .eq("id", id)
          .maybeSingle();
        if (!atual) return json({ ok: false, reason: "nao_encontrada" });
        const { data: vizinho } = await admin
          .from("apify_chaves")
          .select("id, ordem")
          [direcao === "subir" ? "lt" : "gt"]("ordem", atual.ordem)
          .order("ordem", { ascending: direcao === "descer" })
          .limit(1)
          .maybeSingle();
        if (!vizinho) return json({ ok: true, semMudanca: true });
        await admin.from("apify_chaves").update({ ordem: vizinho.ordem }).eq("id", atual.id);
        await admin.from("apify_chaves").update({ ordem: atual.ordem }).eq("id", vizinho.id);
        return json({ ok: true });
      }

      if (acao === "apify_chave_testar") {
        // chamada MÍNIMA e GRÁTIS (GET /users/me/limits) — valida a chave, mede o crédito e
        // PERSISTE o resultado (sucesso/motivo real da falha) pra tela mostrar sempre.
        const id = String(b.id || "");
        const { data: linha } = await admin
          .from("apify_chaves")
          .select("id, apelido, valor_cifrado")
          .eq("id", id)
          .maybeSingle();
        if (!linha) return json({ ok: false, reason: "nao_encontrada" });
        let tokenChave: string;
        try {
          tokenChave = await decifrar(linha.valor_cifrado);
        } catch {
          const agora = new Date().toISOString();
          await admin
            .from("apify_chaves")
            .update({
              testada_em: agora,
              teste_ok: false,
              teste_detalhe: "valor no cofre ilegível (chave-mestra trocada?) — recadastre a chave",
              atualizado_em: agora,
            })
            .eq("id", id);
          return json({ ok: false, reason: "cofre_ilegivel" });
        }
        const resultado = await testarChaveApify(id, tokenChave);
        if (resultado.situacao === "invalida") {
          await admin.from("apify_chaves_auditoria").insert({
            apelido: linha.apelido,
            acao: "invalida_teste",
            alterado_por: userData.user.id,
          });
        }
        return json(resultado);
      }

      if (acao === "apify_simular_esgotamento") {
        // Demonstra o rodízio SEM gastar crédito: marca a chave como esgotada (o MESMO
        // caminho da marcação real) e responde quem assume em seguida. Reativação é manual.
        const id = String(b.id || "");
        const agora = new Date().toISOString();
        const { data: linha } = await admin
          .from("apify_chaves")
          .update({ status: "esgotada", esgotada_em: agora, atualizado_em: agora })
          .eq("id", id)
          .select("apelido")
          .maybeSingle();
        if (!linha) return json({ ok: false, reason: "nao_encontrada" });
        await admin.from("apify_chaves_auditoria").insert({
          apelido: linha.apelido,
          acao: "esgotada_simulacao",
          alterado_por: userData.user.id,
        });
        // quem assume: a chave ATIVA de menor ordem (a mesma seleção do rodízio real)
        const { data: proxima } = await admin
          .from("apify_chaves")
          .select("apelido")
          .eq("status", "ativa")
          .order("ordem", { ascending: true })
          .limit(1)
          .maybeSingle();
        return json({
          ok: true,
          esgotada: linha.apelido,
          proxima: proxima?.apelido ?? null,
        });
      }

      // ═══ Central de IA (Prompt 40) — Provedores & Modelos ═══
      // Guard super_admin já vale para TODA ação deste Edge. A chave da OpenAI entra por aqui, é validada
      // ANTES de ser gravada (GET /models, gratuito), cifrada no cofre (AES-256-GCM) e nunca volta ao navegador:
      // só estado e os 4 últimos caracteres. Nenhuma ação desta seção gera chamada paga.
      if (acao.startsWith("ia_")) {
        const faltaMigration = (e: { code?: string; message?: string } | null) =>
          Boolean(
            e &&
            (e.code === "42P01" ||
              /relation .* does not exist|schema cache/i.test(e.message ?? "")),
          );
        const evento = async (
          tipo: string,
          provider: string | null,
          status: string,
          detalhe: string,
          modelo: string | null = null,
        ) => {
          await admin.from("ia_eventos").insert({
            tipo,
            provider,
            modelo,
            status: status.slice(0, 40),
            detalhe: redigirSegredos(detalhe),
            user_id: userData.user.id,
          });
        };
        const carregar = async () => {
          const [cfg, prov, mod] = await Promise.all([
            admin.from("ia_config").select("*").eq("id", true).maybeSingle(),
            admin.from("ia_provedores").select("*"),
            admin.from("ia_modelos").select("*").order("provider").order("id"),
          ]);
          const erro = [cfg.error, prov.error, mod.error].find(Boolean) ?? null;
          const modelos: ModeloIa[] = (mod.data ?? []).map((m: Rec) => ({
            id: String(m.id),
            provider: m.provider as ProviderId,
            rotulo: (m.rotulo as string | null) ?? null,
            usdIn: m.usd_in_mtok === null ? null : Number(m.usd_in_mtok),
            usdOut: m.usd_out_mtok === null ? null : Number(m.usd_out_mtok),
            ativo: m.ativo === true,
            suportaFerramentas: m.suporta_ferramentas !== false,
            // colunas da migration 202610290001: ausentes até ela ser aplicada (linha antiga = modelo de chat)
            chatCeo: m.chat_ceo === undefined ? null : m.chat_ceo !== false,
            disponibilidade: (m.disponibilidade as string | undefined) ?? null,
          }));
          const ativos = new Set<ProviderId>(
            (prov.data ?? [])
              .filter((p: Rec) => p.ativo === true)
              .map((p: Rec) => p.provider as ProviderId),
          );
          return {
            cfg: cfg.data as Rec | null,
            prov: (prov.data ?? []) as Rec[],
            mod: (mod.data ?? []) as Rec[],
            modelos,
            ativos,
            erro,
          };
        };
        const statusChave = async (nome: string) => {
          const { data } = await admin
            .from("config_chaves")
            .select("ultimos4, atualizado_em")
            .eq("nome", nome)
            .maybeSingle();
          const ambiente = Boolean(Deno.env.get(nome));
          return {
            configurada: Boolean(data) || ambiente,
            origem: data ? "cofre" : ambiente ? "ambiente" : null,
            mascarada: data ? mascararChave(data.ultimos4 as string) : null,
            atualizada_em: (data?.atualizado_em as string | null) ?? null,
          };
        };
        const PROVEDOR_CHAVE: Record<string, string> = {
          anthropic: "ANTHROPIC_API_KEY",
          openai: "OPENAI_API_KEY",
        };

        if (acao === "ia_central_ler") {
          const c = await carregar();
          if (c.erro) {
            if (faltaMigration(c.erro))
              return json({ ok: true, disponivel: false, motivo: "migration_pendente" });
            return json(
              { ok: false, reason: "erro_consulta", detalhe: redigirSegredos(c.erro.message) },
              500,
            );
          }
          const [kA, kO, eventos, consumo, visao] = await Promise.all([
            statusChave("ANTHROPIC_API_KEY"),
            statusChave("OPENAI_API_KEY"),
            admin
              .from("ia_eventos")
              .select("id, criado_em, provider, tipo, modelo, status, detalhe, org_id")
              .order("criado_em", { ascending: false })
              .limit(50),
            admin.rpc("ia_consumo_resumo", { p_dias: 30 }),
            admin.rpc("ia_visao_orgs"),
          ]);
          return json({
            ok: true,
            disponivel: true,
            config: c.cfg,
            provedores: c.prov.map((p) => ({
              ...p,
              chave: p.provider === "openai" ? kO : kA,
            })),
            modelos: c.mod,
            // false até a migration do catálogo ser aplicada: a tela deriva o que falta e avisa
            catalogo_migrado: c.mod.length > 0 && "disponibilidade" in c.mod[0],
            modelos_permitidos: modelosPermitidos(c.modelos, c.ativos),
            eventos: eventos.data ?? [],
            consumo: consumo.error ? [] : (consumo.data ?? []),
            visao_orgs: visao.error ? [] : (visao.data ?? []),
          });
        }

        if (acao === "ia_openai_conectar") {
          const f = validarFormatoChaveOpenAI(String(b.chave ?? ""));
          if (!f.ok) return json({ ok: false, reason: `chave_${f.motivo}` });
          const lista = await listarModelosOpenAI(f.chave);
          if (!lista.ok) {
            await evento("conexao_testada", "openai", "falha", lista.motivo);
            return json({ ok: false, reason: lista.motivo });
          }
          const { compativeis, descartados } = classificarModelosOpenAI(lista.ids);
          const cifrado = await cifrar(f.chave);
          const ultimos4 = f.chave.slice(-4);
          const { error } = await admin.from("config_chaves").upsert(
            {
              nome: "OPENAI_API_KEY",
              valor_cifrado: cifrado,
              ultimos4,
              atualizado_em: new Date().toISOString(),
              atualizado_por: userData.user.id,
            },
            { onConflict: "nome" },
          );
          if (error)
            return json({
              ok: false,
              reason: "erro_salvar",
              detalhe: redigirSegredos(error.message),
            });
          await admin
            .from("config_chaves_auditoria")
            .insert({ nome: "OPENAI_API_KEY", alterado_por: userData.user.id });
          // modelos novos entram DESLIGADOS e sem preço; o Super Admin escolhe, precifica e ativa
          if (compativeis.length) {
            await admin.from("ia_modelos").upsert(
              compativeis.map((id) => ({
                id,
                provider: "openai",
                rotulo: id,
                ativo: false,
                validado_em: new Date().toISOString(),
              })),
              { onConflict: "id", ignoreDuplicates: true },
            );
          }
          await admin
            .from("ia_provedores")
            .update({
              conexao_status: "ok",
              conexao_verificada_em: new Date().toISOString(),
              conexao_detalhe: `${compativeis.length} modelos compatíveis`,
              atualizado_por: userData.user.id,
              atualizado_em: new Date().toISOString(),
            })
            .eq("provider", "openai");
          await evento("chave_configurada", "openai", "ok", `••••${ultimos4}`);
          await evento(
            "modelos_sincronizados",
            "openai",
            "ok",
            `${compativeis.length} compatíveis, ${descartados.length} descartados`,
          );
          return json({
            ok: true,
            mascarada: mascararChave(ultimos4),
            modelos_compativeis: compativeis.length,
            modelos_descartados: descartados.length,
          });
        }

        if (acao === "ia_openai_testar") {
          const chave = await resolverChave(admin, "OPENAI_API_KEY");
          if (!chave) return json({ ok: false, reason: "chave_nao_configurada" });
          const lista = await listarModelosOpenAI(chave);
          const agora = new Date().toISOString();
          if (!lista.ok) {
            await admin
              .from("ia_provedores")
              .update({
                conexao_status: "falha",
                conexao_verificada_em: agora,
                conexao_detalhe: lista.motivo,
                atualizado_em: agora,
              })
              .eq("provider", "openai");
            await evento("conexao_testada", "openai", "falha", lista.motivo);
            return json({ ok: false, reason: lista.motivo });
          }
          const { compativeis } = classificarModelosOpenAI(lista.ids);
          if (compativeis.length) {
            await admin.from("ia_modelos").upsert(
              compativeis.map((id) => ({
                id,
                provider: "openai",
                rotulo: id,
                ativo: false,
                validado_em: agora,
              })),
              { onConflict: "id", ignoreDuplicates: true },
            );
          }
          // Autenticação válida (a lista respondeu) ≠ permissão efetiva sobre o modelo do CEO.
          // GET /models/{id} é gratuito: não gera inferência.
          const cfgAtual = (await carregar()).cfg;
          const modeloCeo =
            cfgAtual?.provedor_ceo === "openai" ? (cfgAtual.modelo_ceo as string | null) : null;
          let modeloCeoAcessivel: boolean | null = null;
          if (modeloCeo) {
            const acesso = await verificarAcessoModeloOpenAI(chave, modeloCeo);
            modeloCeoAcessivel = acesso.ok;
          }
          const detalhe =
            `${lista.ids.length} modelos listados, ${compativeis.length} compatíveis com o chat` +
            (modeloCeoAcessivel === null
              ? ""
              : `; CEO ${modeloCeo}: ${modeloCeoAcessivel ? "acessível" : "SEM acesso neste projeto"}`);
          await admin
            .from("ia_provedores")
            .update({
              conexao_status: "ok",
              conexao_verificada_em: agora,
              conexao_detalhe: detalhe,
              atualizado_em: agora,
            })
            .eq("provider", "openai");
          await evento("conexao_testada", "openai", "ok", detalhe);
          return json({
            ok: true,
            autenticacao: "valida",
            total_modelos: lista.ids.length,
            modelos_compativeis: compativeis.length,
            modelo_ceo: modeloCeo,
            modelo_ceo_acessivel: modeloCeoAcessivel,
          });
        }

        // Sincroniza o catálogo COMPLETO da API (GET /v1/models, gratuito) sem tocar em preço, ativação,
        // rótulo nem classificação manual. Modelos que somem viram "indisponivel" (nunca são apagados).
        if (acao === "ia_catalogo_sincronizar") {
          const chave = await resolverChave(admin, "OPENAI_API_KEY");
          if (!chave) return json({ ok: false, reason: "chave_nao_configurada" });
          const c = await carregar();
          if (c.erro)
            return json({
              ok: false,
              reason: faltaMigration(c.erro) ? "migration_pendente" : "erro_consulta",
            });
          if (!c.mod.length || !("disponibilidade" in c.mod[0]))
            return json({ ok: false, reason: "migration_catalogo_pendente" });
          const lista = await listarModelosOpenAI(chave);
          const agora = new Date().toISOString();
          if (!lista.ok) {
            await evento("modelos_sincronizados", "openai", "falha", lista.motivo);
            return json({ ok: false, reason: lista.motivo });
          }
          // lista vazia com 200 = chave sem escopo de modelos: NÃO marcar o catálogo inteiro como indisponível
          if (lista.modelos.length === 0) {
            await evento("modelos_sincronizados", "openai", "falha", "lista vazia");
            return json({ ok: false, reason: "lista_de_modelos_vazia" });
          }
          const emUso = new Set<string>(
            [
              c.cfg?.modelo_ceo,
              c.cfg?.modelo_padrao,
              c.cfg?.fallback_modelo,
              ...Object.values((c.cfg?.modelos_por_papel ?? {}) as Record<string, string>),
              ...Object.values((c.cfg?.modelos_por_capacidade ?? {}) as Record<string, string>),
            ].filter((x): x is string => typeof x === "string"),
          );
          const plano = planejarSincronizacao({
            existentes: c.mod
              .filter((m) => m.provider === "openai")
              .map((m) => ({
                id: String(m.id),
                disponibilidade: m.disponibilidade as string | null,
                classificacao_origem: m.classificacao_origem as string | null,
              })),
            api: lista.modelos.map((m) => ({ id: m.id, criadoEm: m.criadoEm, dono: m.dono })),
            agora,
            emUso,
          });
          for (let i = 0; i < plano.novos.length; i += 100) {
            const { error } = await admin
              .from("ia_modelos")
              .insert(plano.novos.slice(i, i + 100).map((n) => ({ ...n, validado_em: agora })));
            if (error) {
              await evento("modelos_sincronizados", "openai", "falha", error.message);
              return json({
                ok: false,
                reason: "erro_salvar",
                detalhe: redigirSegredos(error.message),
              });
            }
          }
          for (let i = 0; i < plano.atualizar.length; i += 10) {
            const lote = await Promise.all(
              plano.atualizar
                .slice(i, i + 10)
                .map((u) => admin.from("ia_modelos").update(u.patch).eq("id", u.id)),
            );
            const falha = lote.find((r) => r.error)?.error;
            if (falha) {
              await evento("modelos_sincronizados", "openai", "falha", falha.message);
              return json({
                ok: false,
                reason: "erro_salvar",
                detalhe: redigirSegredos(falha.message),
              });
            }
          }
          if (plano.indisponiveis.length) {
            await admin
              .from("ia_modelos")
              .update({ disponibilidade: "indisponivel", atualizado_em: agora })
              .in("id", plano.indisponiveis)
              .eq("provider", "openai");
          }
          const total = lista.modelos.length;
          await admin
            .from("ia_provedores")
            .update({
              conexao_status: "ok",
              conexao_verificada_em: agora,
              conexao_detalhe: `${total} modelos na API`,
              catalogo_sincronizado_em: agora,
              catalogo_total: total,
              atualizado_por: userData.user.id,
              atualizado_em: agora,
            })
            .eq("provider", "openai");
          const resumo =
            `${total} na API; ${plano.novos.length} novos; ${plano.indisponiveis.length} indisponíveis; ` +
            `${plano.reaparecidos.length} reapareceram`;
          await evento("modelos_sincronizados", "openai", "ok", resumo);
          const porCategoria: Record<string, number> = {};
          for (const m of (await carregar()).mod) {
            if (m.provider !== "openai" || m.disponibilidade !== "disponivel") continue;
            for (const cat of (m.categorias as string[] | null) ?? [])
              porCategoria[cat] = (porCategoria[cat] ?? 0) + 1;
          }
          return json({
            ok: true,
            total_api: total,
            paginas: lista.paginas,
            sincronizado_em: agora,
            novos: plano.novos.map((n) => n.id),
            indisponiveis: plano.indisponiveis,
            reaparecidos: plano.reaparecidos,
            indisponiveis_em_uso: plano.indisponiveisEmUso,
            por_categoria: porCategoria,
          });
        }

        if (acao === "ia_openai_revogar") {
          await admin.from("config_chaves").delete().eq("nome", "OPENAI_API_KEY");
          await admin
            .from("config_chaves_auditoria")
            .insert({ nome: "OPENAI_API_KEY", alterado_por: userData.user.id });
          await admin
            .from("ia_provedores")
            .update({
              ativo: false,
              conexao_status: "revogada",
              conexao_detalhe: null,
              atualizado_em: new Date().toISOString(),
            })
            .eq("provider", "openai");
          await evento("chave_revogada", "openai", "ok", "chave removida do cofre");
          return json({
            ok: true,
            // um secret de AMBIENTE com o mesmo nome continuaria valendo: avisar em vez de fingir revogação total
            segredo_de_ambiente_ativo: Boolean(Deno.env.get("OPENAI_API_KEY")),
          });
        }

        if (acao === "ia_provedor_ativar") {
          const provider = String(b.provider ?? "");
          if (!ehProvedor(provider)) return json({ ok: false, reason: "provedor_invalido" });
          const ativar = b.ativo === true;
          const c = await carregar();
          if (c.erro) return json({ ok: false, reason: "migration_pendente" });
          const atual = c.prov.find((p) => p.provider === provider);
          if (ativar && provider === "openai") {
            const chave = await statusChave("OPENAI_API_KEY");
            if (!chave.configurada) return json({ ok: false, reason: "chave_nao_configurada" });
            if (atual?.conexao_status !== "ok")
              return json({ ok: false, reason: "conexao_nao_verificada" });
          }
          if (!ativar) {
            if (c.cfg?.provedor_ceo === provider)
              return json({ ok: false, reason: "provedor_em_uso_pelo_ceo" });
            if (c.cfg?.fallback_provider === provider)
              return json({ ok: false, reason: "provedor_em_uso_como_fallback" });
          }
          await admin
            .from("ia_provedores")
            .update({
              ativo: ativar,
              atualizado_por: userData.user.id,
              atualizado_em: new Date().toISOString(),
            })
            .eq("provider", provider);
          await evento(
            "config_alterada",
            provider,
            ativar ? "ativado" : "desativado",
            `provedor ${provider}`,
          );
          return json({ ok: true, provider, ativo: ativar });
        }

        if (acao === "ia_modelo_salvar") {
          const id = String(b.id ?? "").trim();
          const c = await carregar();
          if (c.erro) return json({ ok: false, reason: "migration_pendente" });
          const m = c.modelos.find((x) => x.id === id);
          if (!m) return json({ ok: false, reason: "modelo_desconhecido" });
          const linha = (c.mod.find((x) => x.id === id) ?? {}) as Rec;
          const migrado = "disponibilidade" in linha;
          const CAMPOS_CATALOGO = [
            "categorias",
            "contexto_tokens",
            "saida_max_tokens",
            "suporta_estruturadas",
            "precos_extra",
            "preco_fonte",
          ];
          if (!migrado && CAMPOS_CATALOGO.some((k) => k in b))
            return json({ ok: false, reason: "migration_catalogo_pendente" });
          const preco = (v: unknown) =>
            v === null || v === "" || v === undefined ? null : Number(v);
          const pin = preco(b.usd_in_mtok);
          const pout = preco(b.usd_out_mtok);
          for (const p of [pin, pout]) {
            if (p !== null && (!Number.isFinite(p) || p < 0 || p > 1000))
              return json({ ok: false, reason: "preco_invalido" });
          }
          const inteiro = (v: unknown): number | null | "invalido" => {
            if (v === null || v === "" || v === undefined) return null;
            const n = Number(v);
            return Number.isInteger(n) && n >= 1 && n <= 100_000_000 ? n : "invalido";
          };
          const contexto = "contexto_tokens" in b ? inteiro(b.contexto_tokens) : undefined;
          const saidaMax = "saida_max_tokens" in b ? inteiro(b.saida_max_tokens) : undefined;
          if (contexto === "invalido" || saidaMax === "invalido")
            return json({ ok: false, reason: "limite_invalido" });
          const extrasBrutos = "precos_extra" in b ? b.precos_extra : linha.precos_extra;
          const extras = validarPrecosExtras(extrasBrutos);
          if (!extras.ok) return json({ ok: false, reason: extras.erro });
          let categorias: Categoria[] | undefined;
          if ("categorias" in b) {
            const bruto = Array.isArray(b.categorias) ? b.categorias : null;
            if (!bruto || !bruto.length || !bruto.every(ehCategoria))
              return json({ ok: false, reason: "categorias_invalidas" });
            categorias = [...new Set(bruto as Categoria[])];
          }
          const categoriasFinais: string[] =
            categorias ??
            (linha.categorias as string[] | undefined) ??
            classificarModelo(id).categorias;
          const chatCeo =
            m.provider !== "openai" ||
            (modeloOpenAICompativel(id) &&
              (categoriasFinais.includes("texto") || categoriasFinais.includes("raciocinio")));
          // preço válido já cadastrado só muda com confirmação explícita do Super Admin
          const antesIn =
            linha.usd_in_mtok === null || linha.usd_in_mtok === undefined
              ? null
              : Number(linha.usd_in_mtok);
          const antesOut =
            linha.usd_out_mtok === null || linha.usd_out_mtok === undefined
              ? null
              : Number(linha.usd_out_mtok);
          // jsonb não preserva a ordem das chaves: compara numa forma canônica
          const canon = (l: readonly PrecoExtra[]) =>
            JSON.stringify(
              l
                .map((p) => [p.item, p.unidade, p.modo, p.usd] as const)
                .sort((x, y) => (String(x) < String(y) ? -1 : 1)),
            );
          const antesExtras = validarPrecosExtras(linha.precos_extra);
          const extrasAntes = canon(antesExtras.ok ? antesExtras.precos : []);
          const mudouPreco =
            antesIn !== pin ||
            antesOut !== pout ||
            ("precos_extra" in b && canon(extras.precos) !== extrasAntes);
          const haPrecoAntes = antesIn !== null || antesOut !== null || extrasAntes !== "[]";
          if (mudouPreco && haPrecoAntes && b.confirmar_preco !== true)
            return json({ ok: false, reason: "confirmacao_preco_necessaria" });
          const ativo = b.ativo === true;
          if (
            ativo &&
            !precoSuficienteParaAtivar({
              chatCeo,
              usd_in_mtok: pin,
              usd_out_mtok: pout,
              precosExtra: extras.precos,
            })
          )
            return json({ ok: false, reason: "preco_obrigatorio_para_ativar" });
          if (ativo && linha.disponibilidade === "indisponivel")
            return json({ ok: false, reason: "modelo_indisponivel" });
          if (!ativo) {
            const emUso =
              c.cfg &&
              [
                c.cfg.modelo_ceo,
                c.cfg.modelo_padrao,
                c.cfg.fallback_modelo,
                ...Object.values((c.cfg.modelos_por_papel ?? {}) as Record<string, string>),
                ...Object.values((c.cfg.modelos_por_capacidade ?? {}) as Record<string, string>),
              ].includes(id);
            if (emUso) return json({ ok: false, reason: "modelo_em_uso_na_configuracao" });
          }
          const rotulo =
            typeof b.rotulo === "string" && b.rotulo.trim()
              ? b.rotulo.trim().slice(0, 80)
              : (m.rotulo ?? id);
          const agora = new Date().toISOString();
          const { error } = await admin
            .from("ia_modelos")
            .update({
              usd_in_mtok: pin,
              usd_out_mtok: pout,
              ativo,
              rotulo,
              atualizado_em: agora,
              ...(migrado
                ? {
                    precos_extra: extras.precos,
                    ...(mudouPreco ? { preco_origem: "manual", preco_atualizado_em: agora } : {}),
                    ...("preco_fonte" in b
                      ? {
                          preco_fonte:
                            typeof b.preco_fonte === "string" && b.preco_fonte.trim()
                              ? b.preco_fonte.trim().slice(0, 200)
                              : null,
                        }
                      : {}),
                    ...(contexto !== undefined ? { contexto_tokens: contexto } : {}),
                    ...(saidaMax !== undefined ? { saida_max_tokens: saidaMax } : {}),
                    ...("suporta_estruturadas" in b
                      ? {
                          suporta_estruturadas:
                            typeof b.suporta_estruturadas === "boolean"
                              ? b.suporta_estruturadas
                              : null,
                        }
                      : {}),
                    ...(categorias
                      ? { categorias, classificacao_origem: "manual", chat_ceo: chatCeo }
                      : {}),
                  }
                : {}),
            })
            .eq("id", id);
          if (error)
            return json({
              ok: false,
              reason: "erro_salvar",
              detalhe: redigirSegredos(error.message),
            });
          await evento(
            "config_alterada",
            m.provider,
            ativo ? "modelo_ativo" : "modelo_inativo",
            `modelo ${id}`,
            id,
          );
          return json({ ok: true });
        }

        if (acao === "ia_config_salvar") {
          const c = await carregar();
          if (c.erro) return json({ ok: false, reason: "migration_pendente" });
          const permitidos = new Set(modelosPermitidos(c.modelos, c.ativos));
          const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
          const provedorCeo = String(b.provedor_ceo ?? c.cfg?.provedor_ceo ?? "anthropic");
          if (!ehProvedor(provedorCeo)) return json({ ok: false, reason: "provedor_invalido" });
          const modeloCeo =
            "modelo_ceo" in b ? txt(b.modelo_ceo) : ((c.cfg?.modelo_ceo as string | null) ?? null);
          const modeloPadrao =
            "modelo_padrao" in b
              ? txt(b.modelo_padrao)
              : ((c.cfg?.modelo_padrao as string | null) ?? null);
          const fallbackProvider =
            "fallback_provider" in b
              ? txt(b.fallback_provider)
              : ((c.cfg?.fallback_provider as string | null) ?? null);
          const fallbackModelo =
            "fallback_modelo" in b
              ? txt(b.fallback_modelo)
              : ((c.cfg?.fallback_modelo as string | null) ?? null);
          const porPapelBruto =
            ("modelos_por_papel" in b ? b.modelos_por_papel : c.cfg?.modelos_por_papel) ?? {};
          if (!porPapelBruto || typeof porPapelBruto !== "object" || Array.isArray(porPapelBruto))
            return json({ ok: false, reason: "modelos_por_papel_invalido" });
          const porPapel: Record<string, string> = {};
          for (const [papel, modelo] of Object.entries(porPapelBruto as Rec)) {
            if (!(PAPEIS_AGENTE as readonly string[]).includes(papel))
              return json({ ok: false, reason: "papel_invalido" });
            if (typeof modelo !== "string" || !permitidos.has(modelo))
              return json({ ok: false, reason: "modelo_nao_permitido", detalhe: papel });
            porPapel[papel] = modelo;
          }
          for (const m of [modeloCeo, modeloPadrao]) {
            if (m && !permitidos.has(m))
              return json({ ok: false, reason: "modelo_nao_permitido", detalhe: m });
          }
          // capacidades independentes (economico, analise_complexa, visao, imagem, transcricao, voz):
          // só gravam o que o Super Admin escolheu; nada é trocado automaticamente
          const migradoCfg = Boolean(c.cfg && "modelos_por_capacidade" in c.cfg);
          if ("modelos_por_capacidade" in b && !migradoCfg)
            return json({ ok: false, reason: "migration_catalogo_pendente" });
          const porCapBruto =
            ("modelos_por_capacidade" in b
              ? b.modelos_por_capacidade
              : c.cfg?.modelos_por_capacidade) ?? {};
          if (!porCapBruto || typeof porCapBruto !== "object" || Array.isArray(porCapBruto))
            return json({ ok: false, reason: "modelos_por_capacidade_invalido" });
          const porCapacidade: Record<string, string> = {};
          for (const [cap, modelo] of Object.entries(porCapBruto as Rec)) {
            if (!ehCapacidade(cap)) return json({ ok: false, reason: "capacidade_invalida" });
            if (modelo === null || modelo === "") continue;
            const mo = c.modelos.find((x) => x.id === modelo);
            const raw = (c.mod.find((x) => x.id === modelo) ?? {}) as Rec;
            if (typeof modelo !== "string" || !mo || !mo.ativo || !c.ativos.has(mo.provider))
              return json({ ok: false, reason: "modelo_nao_permitido", detalhe: cap });
            if (mo.disponibilidade === "indisponivel")
              return json({ ok: false, reason: "modelo_indisponivel", detalhe: cap });
            const categoriasModelo =
              (raw.categorias as string[] | undefined) ?? classificarModelo(modelo).categorias;
            if (
              !modeloServeCapacidade(cap, {
                categorias: categoriasModelo,
                chatCeo: mo.chatCeo,
                ativo: mo.ativo,
              })
            )
              return json({
                ok: false,
                reason: "modelo_incompativel_com_capacidade",
                detalhe: cap,
              });
            if (["economico", "analise_complexa", "visao"].includes(cap) && !permitidos.has(modelo))
              return json({ ok: false, reason: "modelo_nao_permitido", detalhe: cap });
            porCapacidade[cap] = modelo;
          }
          if (provedorCeo === "openai") {
            const mo = c.modelos.find((x) => x.id === modeloCeo);
            if (!modeloCeo || mo?.provider !== "openai")
              return json({ ok: false, reason: "modelo_ceo_deve_ser_openai" });
            if (!c.ativos.has("openai")) return json({ ok: false, reason: "provedor_desativado" });
          } else if (
            modeloCeo &&
            c.modelos.find((x) => x.id === modeloCeo)?.provider !== "anthropic" &&
            !modeloCeo.startsWith("claude-")
          ) {
            return json({ ok: false, reason: "modelo_ceo_deve_ser_anthropic" });
          }
          if (fallbackProvider) {
            if (!ehProvedor(fallbackProvider) || fallbackProvider === provedorCeo)
              return json({ ok: false, reason: "fallback_invalido" });
            const mf = c.modelos.find((x) => x.id === fallbackModelo);
            if (
              !fallbackModelo ||
              !permitidos.has(fallbackModelo) ||
              mf?.provider !== fallbackProvider
            )
              return json({ ok: false, reason: "fallback_modelo_invalido" });
          }
          const num = (v: unknown, atual: unknown) => (v === undefined ? Number(atual) : Number(v));
          const tetoDia = num(b.teto_org_dia_usd, c.cfg?.teto_org_dia_usd);
          const tetoMes = num(b.teto_org_mes_usd, c.cfg?.teto_org_mes_usd);
          if (
            ![tetoDia, tetoMes].every(Number.isFinite) ||
            tetoDia < 0 ||
            tetoMes < tetoDia ||
            tetoDia > 100 ||
            tetoMes > 1000
          )
            return json({ ok: false, reason: "tetos_invalidos" });
          const { error } = await admin
            .from("ia_config")
            .update({
              provedor_ceo: provedorCeo,
              modelo_ceo: modeloCeo,
              modelo_padrao: modeloPadrao,
              modelos_por_papel: porPapel,
              ...(migradoCfg ? { modelos_por_capacidade: porCapacidade } : {}),
              fallback_provider: fallbackProvider,
              fallback_modelo: fallbackProvider ? fallbackModelo : null,
              teto_org_dia_usd: tetoDia,
              teto_org_mes_usd: tetoMes,
              atualizado_por: userData.user.id,
              atualizado_em: new Date().toISOString(),
            })
            .eq("id", true);
          if (error)
            return json({
              ok: false,
              reason: "erro_salvar",
              detalhe: redigirSegredos(error.message),
            });
          await evento(
            "config_alterada",
            provedorCeo,
            "config",
            `CEO ${provedorCeo}/${modeloCeo ?? "—"}; fallback ${fallbackProvider ?? "nenhum"}`,
          );
          return json({ ok: true });
        }

        if (acao === "ia_orcamento_org_salvar") {
          const orgId = String(b.org_id ?? "");
          if (!/^[0-9a-f-]{36}$/i.test(orgId)) return json({ ok: false, reason: "org_invalida" });
          if (b.teto_dia_usd === null && b.teto_mes_usd === null) {
            await admin.from("agent_orcamento_org").delete().eq("org_id", orgId);
            await evento(
              "config_alterada",
              null,
              "orcamento_org",
              `org ${orgId}: teto agregado volta ao padrão`,
            );
            return json({ ok: true, padrao: true });
          }
          const dia = Number(b.teto_dia_usd);
          const mes = Number(b.teto_mes_usd);
          if (![dia, mes].every(Number.isFinite) || dia < 0 || mes < dia || dia > 100 || mes > 1000)
            return json({ ok: false, reason: "tetos_invalidos" });
          const { error } = await admin.from("agent_orcamento_org").upsert(
            {
              org_id: orgId,
              teto_dia_usd: dia,
              teto_mes_usd: mes,
              atualizado_por: userData.user.id,
              atualizado_em: new Date().toISOString(),
            },
            { onConflict: "org_id" },
          );
          if (error)
            return json({
              ok: false,
              reason: "erro_salvar",
              detalhe: redigirSegredos(error.message),
            });
          await evento(
            "config_alterada",
            null,
            "orcamento_org",
            `org ${orgId}: ${dia}/dia ${mes}/mês`,
          );
          return json({ ok: true });
        }

        return json({ ok: false, reason: "acao_desconhecida" });
      }

      return json({ ok: false, reason: "acao_desconhecida" });
    } catch (e) {
      return json({
        ok: false,
        reason: "erro",
        detalhe: e instanceof Error ? e.message : String(e),
      });
    }
  }),
);
