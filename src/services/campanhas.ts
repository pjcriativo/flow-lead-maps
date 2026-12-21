// Camada de serviço — CAMPANHAS (Fase 2, portão do site) LIGADA ao Supabase (RLS).
// Modelo SOB DEMANDA: criar campanha de uma lista NÃO gera nada — só cria campanha_leads
// 'pendente' (custo zero). O usuário SELECIONA quem preparar → só esses geram site
// (reusando redesign pronto quando houver) + proposta rascunho, revisada por PREVIEW
// (iframe do HTML, sem publicar). Publicar (URL pública) só acontece na APROVAÇÃO.
// Mantém intactos: portão da proposta, envio em lote, rampa por org.
import { supabase } from "@/integrations/supabase/client";
import type { Campanha, CampanhaLeadView, Proposta } from "@/types";
import { classificarMotivo } from "@/lib/copy-proposta";
import { configPadraoWa, type WaCampanhaConfig } from "@/lib/wa-copy";
import {
  injetarLinkPrevia,
  salvarProposta,
  listarPropostasPorCampanha,
  gerarPropostaRascunhoSemSite,
} from "@/services/propostas";
import { publicarSite } from "@/services/publicacao";
import { gerarRedesign } from "@/services/redesign";
import { throwPersistenceError } from "@/lib/persistence-errors";

type CampanhaRow = {
  id: string;
  list_id: string | null;
  nome: string;
  canal: "email" | "whatsapp" | string;
  status: Campanha["status"];
  criada_em: string;
  atualizado_em: string;
  revisao: number;
  ai_auto_reply?: boolean | null;
  ai_prompt?: string | null;
  lead_lists: { name: string } | null;
};

export type CampanhaComCanal = Campanha & {
  canal: "email" | "whatsapp";
  ai_auto_reply?: boolean;
  ai_prompt?: string | null;
};

const CONTAGEM_VAZIA = {
  total: 0,
  pendente: 0,
  rascunho: 0,
  aprovado: 0,
  enviado: 0,
  descartado: 0,
  erro: 0,
};

/** Lista as campanhas do usuário com as contagens dos leads por estado. 'enviado' =
 * lead aprovado cuja proposta já saiu (proposta.status='enviada'). Filtra por CANAL
 * (default 'email' — preserva a tela de e-mail; a tela de WhatsApp passa 'whatsapp'). */
export async function listarCampanhas(
  canal: "email" | "whatsapp" | "all" = "email",
  orgId?: string,
): Promise<CampanhaComCanal[]> {
  let campaignsQuery = supabase
    .from("campanhas")
    .select(
      "id, list_id, nome, canal, status, criada_em, atualizado_em, revisao, ai_auto_reply, ai_prompt, lead_lists(name)",
    )
    .order("criada_em", { ascending: false });
  if (canal !== "all") {
    campaignsQuery = campaignsQuery.eq("canal", canal);
  } else {
    campaignsQuery = campaignsQuery.in("canal", ["email", "whatsapp"]);
  }
  let campaignLeadsQuery = supabase
    .from("campanha_leads")
    .select("campanha_id, estado, proposta_id");
  let proposalsQuery = supabase
    .from("propostas")
    .select("id, status")
    .not("campanha_id", "is", null);
  let waEnviosQuery = supabase
    .from("wa_envios")
    .select("campanha_id, status");
  if (orgId) {
    campaignsQuery = campaignsQuery.eq("org_id", orgId);
    campaignLeadsQuery = campaignLeadsQuery.eq("org_id", orgId);
    proposalsQuery = proposalsQuery.eq("org_id", orgId);
    waEnviosQuery = waEnviosQuery.eq("org_id", orgId);
  }
  const [
    { data: camps, error: cErr },
    { data: cls, error: clErr },
    { data: props, error: pErr },
    { data: emailRecipients, error: recipientsError },
    { data: waEnvios },
  ] = await Promise.all([
    campaignsQuery,
    campaignLeadsQuery,
    proposalsQuery,
    supabase.from("campanha_email_destinatarios").select("campanha_id").eq("selecionado", true),
    waEnviosQuery,
  ]);
  if (cErr) throwPersistenceError(cErr);
  if (clErr) throwPersistenceError(clErr);
  if (pErr) throwPersistenceError(pErr);
  if (recipientsError) throwPersistenceError(recipientsError);

  const waCounts = new Map<string, typeof CONTAGEM_VAZIA>();
  const waSentStatuses = new Set(["accepted", "sent", "delivered", "read"]);
  for (const row of (waEnvios ?? []) as Array<{ campanha_id: string | null; status: string }>) {
    if (!row.campanha_id) continue;
    const w = waCounts.get(row.campanha_id) ?? { ...CONTAGEM_VAZIA };
    w.total += 1;
    if (waSentStatuses.has(row.status)) w.enviado += 1;
    else if (row.status === "failed") w.erro += 1;
    else w.pendente += 1;
    waCounts.set(row.campanha_id, w);
  }

  const emailRecipientCounts = new Map<string, number>();
  for (const recipient of emailRecipients ?? []) {
    emailRecipientCounts.set(
      recipient.campanha_id,
      (emailRecipientCounts.get(recipient.campanha_id) ?? 0) + 1,
    );
  }

  const statusProposta = new Map(
    (props ?? []).map((p) => [(p as { id: string }).id, (p as { status: string }).status]),
  );
  const contagem = new Map<string, typeof CONTAGEM_VAZIA>();
  for (const cl of (cls ?? []) as Array<{
    campanha_id: string;
    estado: string;
    proposta_id: string | null;
  }>) {
    const c = contagem.get(cl.campanha_id) ?? { ...CONTAGEM_VAZIA };
    c.total += 1;
    // 'gerando' conta como pendente (em preparo).
    if (cl.estado === "aprovado") {
      if (cl.proposta_id && statusProposta.get(cl.proposta_id) === "enviada") c.enviado += 1;
      else c.aprovado += 1;
    } else if (cl.estado === "gerando") {
      c.pendente += 1;
    } else if (cl.estado in c) {
      (c as unknown as Record<string, number>)[cl.estado] += 1;
    }
    contagem.set(cl.campanha_id, c);
  }

  return ((camps ?? []) as unknown as CampanhaRow[]).map((c) => {
    const canalResolvido: "email" | "whatsapp" = c.canal === "whatsapp" ? "whatsapp" : "email";
    const stats =
      canalResolvido === "whatsapp"
        ? (waCounts.get(c.id) ?? { ...CONTAGEM_VAZIA })
        : (contagem.get(c.id) ?? {
            ...CONTAGEM_VAZIA,
            total: emailRecipientCounts.get(c.id) ?? 0,
            pendente: emailRecipientCounts.get(c.id) ?? 0,
          });
    return {
      id: c.id,
      list_id: c.list_id,
      list_name: c.lead_lists?.name ?? "Lista removida",
      nome: c.nome,
      canal: canalResolvido,
      ai_auto_reply: Boolean(c.ai_auto_reply),
      ai_prompt: c.ai_prompt ?? null,
      status: c.status,
      criada_em: c.criada_em,
      atualizado_em: c.atualizado_em,
      revisao: c.revisao,
      ...stats,
    };
  });
}

/** Cria a campanha a partir de uma lista. CUSTO ZERO: NÃO gera site nem proposta —
 * só cria os campanha_leads 'pendente' (TODOS os leads da lista entram). */
export async function criarCampanhaDaLista(
  listId: string,
  nome: string,
): Promise<{ campanha_id: string; total: number }> {
  const { data: userRes } = await supabase.auth.getUser();
  const userId = userRes.user?.id;
  if (!userId) throw new Error("Não autenticado");

  const { data: leadsDaLista, error: lErr } = await supabase
    .from("leads")
    .select("id")
    .eq("list_id", listId);
  if (lErr) throw lErr;
  const leadIds = (leadsDaLista ?? []).map((l) => (l as { id: string }).id);
  if (leadIds.length === 0) throw new Error("Esta lista está vazia — não há leads.");

  const { data: camp, error: cErr } = await supabase
    .from("campanhas")
    .insert({ user_id: userId, list_id: listId, nome: nome.trim() || "Campanha", status: "ativa" })
    .select("id")
    .single();
  if (cErr || !camp) throw new Error(cErr?.message ?? "Falha ao criar a campanha");

  const linhas = leadIds.map((lead_id) => ({
    campanha_id: camp.id,
    lead_id,
    user_id: userId,
    estado: "pendente",
  }));
  const { error: iErr } = await supabase.from("campanha_leads").insert(linhas);
  if (iErr) {
    // desfaz a campanha se não conseguiu semear os leads (não deixa campanha órfã)
    await supabase.from("campanhas").delete().eq("id", camp.id);
    throw new Error("Falha ao adicionar os leads à campanha: " + iErr.message);
  }
  return { campanha_id: camp.id, total: leadIds.length };
}

/** Cria a campanha de WhatsApp de uma lista. Mesmo motor (custo zero, só campanha_leads
 * 'pendente'); a diferença é canal='whatsapp' + wa_config (variações + intervalo padrão). */
export async function criarCampanhaWaDaLista(
  listId: string,
  nome: string,
): Promise<{ campanha_id: string; total: number }> {
  const { data: userRes } = await supabase.auth.getUser();
  const userId = userRes.user?.id;
  if (!userId) throw new Error("Não autenticado");

  const { data: leadsDaLista, error: lErr } = await supabase
    .from("leads")
    .select("id")
    .eq("list_id", listId);
  if (lErr) throw lErr;
  const leadIds = (leadsDaLista ?? []).map((l) => (l as { id: string }).id);
  if (leadIds.length === 0) throw new Error("Esta lista está vazia — não há leads.");

  const { data: camp, error: cErr } = await supabase
    .from("campanhas")
    .insert({
      user_id: userId,
      list_id: listId,
      nome: nome.trim() || "Campanha WhatsApp",
      status: "ativa",
      canal: "whatsapp",
      wa_config: configPadraoWa(),
    })
    .select("id")
    .single();
  if (cErr || !camp) throw new Error(cErr?.message ?? "Falha ao criar a campanha");

  const linhas = leadIds.map((lead_id) => ({
    campanha_id: camp.id,
    lead_id,
    user_id: userId,
    estado: "pendente",
  }));
  const { error: iErr } = await supabase.from("campanha_leads").insert(linhas);
  if (iErr) {
    await supabase.from("campanhas").delete().eq("id", camp.id);
    throw new Error("Falha ao adicionar os leads à campanha: " + iErr.message);
  }
  return { campanha_id: camp.id, total: leadIds.length };
}

/** Cria a campanha de WhatsApp a partir de uma SELEÇÃO de leads (tela única de disparo), com a
 * config (variações + intervalo) já composta. Mesmo motor; sem list_id. */
export async function criarCampanhaWaDaSelecao(
  nome: string,
  leadIds: string[],
  config: WaCampanhaConfig,
): Promise<{ campanha_id: string }> {
  const { data: userRes } = await supabase.auth.getUser();
  const userId = userRes.user?.id;
  if (!userId) throw new Error("Não autenticado");
  if (leadIds.length === 0) throw new Error("Selecione ao menos um lead.");

  const { data: camp, error } = await supabase
    .from("campanhas")
    .insert({
      user_id: userId,
      list_id: null,
      nome: nome.trim() || "Campanha WhatsApp",
      status: "ativa",
      canal: "whatsapp",
      wa_config: config,
    })
    .select("id")
    .single();
  if (error || !camp) throw new Error(error?.message ?? "Falha ao criar a campanha");

  const linhas = leadIds.map((lead_id) => ({
    campanha_id: camp.id,
    lead_id,
    user_id: userId,
    estado: "pendente",
  }));
  const { error: iErr } = await supabase.from("campanha_leads").insert(linhas);
  if (iErr) {
    await supabase.from("campanhas").delete().eq("id", camp.id);
    throw new Error("Falha ao adicionar os leads: " + iErr.message);
  }
  return { campanha_id: camp.id };
}

/** Adiciona leads a uma campanha existente (campanha de trabalho), ignorando os que já estão
 * nela (unique campanha_id+lead_id). Usado quando o dono prepara mais leads na mesma tela. */
export async function adicionarLeadsCampanha(campanhaId: string, leadIds: string[]): Promise<void> {
  if (leadIds.length === 0) return;
  const { data: userRes } = await supabase.auth.getUser();
  const userId = userRes.user?.id;
  if (!userId) throw new Error("Não autenticado");
  const linhas = leadIds.map((lead_id) => ({
    campanha_id: campanhaId,
    lead_id,
    user_id: userId,
    estado: "pendente",
  }));
  // upsert ignorando conflito (lead já na campanha)
  const { error } = await supabase
    .from("campanha_leads")
    .upsert(linhas, { onConflict: "campanha_id,lead_id", ignoreDuplicates: true });
  if (error) throw error;
}

/** Lê a config de WhatsApp de uma campanha (variações + intervalo). Preenche defaults se faltar. */
export async function obterWaConfig(campanhaId: string): Promise<WaCampanhaConfig> {
  const { data, error } = await supabase
    .from("campanhas")
    .select("wa_config")
    .eq("id", campanhaId)
    .single();
  if (error) throw error;
  const cfg = (data?.wa_config as Partial<WaCampanhaConfig> | null) ?? {};
  const padrao = configPadraoWa();
  return {
    intervalo_min: cfg.intervalo_min ?? padrao.intervalo_min,
    intervalo_max: cfg.intervalo_max ?? padrao.intervalo_max,
    variacoes: cfg.variacoes?.length ? cfg.variacoes : padrao.variacoes,
  };
}

/** Salva a config de WhatsApp (variações/intervalo) da campanha. */
export async function salvarWaConfig(campanhaId: string, cfg: WaCampanhaConfig): Promise<void> {
  const { error } = await supabase
    .from("campanhas")
    .update({ wa_config: cfg })
    .eq("id", campanhaId);
  if (error) throw error;
}

/** Conta quantos leads já receberam WhatsApp nesta campanha (ledger wa_envios). */
export async function contarEnviadosWa(campanhaId: string): Promise<number> {
  const { count, error } = await supabase
    .from("wa_envios")
    .select("id", { count: "exact", head: true })
    .eq("campanha_id", campanhaId)
    .or("status.eq.accepted,status.eq.sent,status.eq.delivered,status.eq.read");
  if (error) throw error;
  return count ?? 0;
}

/** Ids dos leads que já receberam WhatsApp nesta campanha (p/ marcar "enviado" na lista). */
export async function leadsEnviadosWa(campanhaId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("wa_envios")
    .select("lead_id")
    .eq("campanha_id", campanhaId)
    .or("status.eq.accepted,status.eq.sent,status.eq.delivered,status.eq.read");
  if (error) throw error;
  return new Set((data ?? []).map((r) => (r as { lead_id: string }).lead_id));
}

/** Carrega a revisão em lote: cada lead da campanha + o que já foi preparado
 * (redesign/proposta) + indicadores (tem site próprio, tem redesign pronto reusável). */
export async function listarCampanhaLeadsView(campanhaId: string): Promise<CampanhaLeadView[]> {
  const { data: cls, error } = await supabase
    .from("campanha_leads")
    .select("id, lead_id, estado, redesign_id, proposta_id, motivo_descarte, erro, criado_em")
    .eq("campanha_id", campanhaId)
    .order("criado_em", { ascending: true });
  if (error) throw error;
  const linhas = (cls ?? []) as Array<{
    id: string;
    lead_id: string;
    estado: CampanhaLeadView["estado"];
    redesign_id: string | null;
    proposta_id: string | null;
    motivo_descarte: string | null;
    erro: string | null;
  }>;
  const leadIds = linhas.map((l) => l.lead_id);
  if (leadIds.length === 0) return [];

  const nowIso = new Date().toISOString();
  const redesignIds = linhas.map((l) => l.redesign_id).filter((x): x is string => !!x);
  const [{ data: leads }, { data: reds }, { data: sites }, propostas] = await Promise.all([
    supabase.from("leads").select("id, business_name, email, website").in("id", leadIds),
    // redesigns 'pronto' NÃO expirados desses leads → reusáveis (não regenera).
    supabase
      .from("redesigns")
      .select("lead_id")
      .in("lead_id", leadIds)
      .eq("status", "pronto")
      .gt("expira_em", nowIso),
    // site publicado ativo de cada redesign da campanha → url_publica ("Abrir site").
    redesignIds.length
      ? supabase
          .from("sites_publicados")
          .select("redesign_id, url_publica")
          .in("redesign_id", redesignIds)
          .eq("arquivos_removidos", false)
          .neq("status", "reprovado")
          .gt("expira_em", nowIso)
      : Promise.resolve({ data: [] as { redesign_id: string; url_publica: string }[] }),
    listarPropostasPorCampanha(campanhaId),
  ]);

  const leadById = new Map((leads ?? []).map((l) => [(l as { id: string }).id, l]));
  const temRedesignPronto = new Set((reds ?? []).map((r) => (r as { lead_id: string }).lead_id));
  const urlPorRedesign = new Map(
    ((sites ?? []) as { redesign_id: string; url_publica: string }[]).map((s) => [
      s.redesign_id,
      s.url_publica,
    ]),
  );
  const propById = new Map(propostas.map((p) => [p.id, p]));

  return linhas.map((cl) => {
    const lead = leadById.get(cl.lead_id) as
      { business_name: string; email: string | null; website: string | null } | undefined;
    return {
      id: cl.id,
      lead_id: cl.lead_id,
      lead_nome: lead?.business_name ?? "—",
      lead_email: lead?.email ?? null,
      tem_website: !!lead?.website,
      tem_redesign_pronto: temRedesignPronto.has(cl.lead_id),
      estado: cl.estado,
      redesign_id: cl.redesign_id,
      proposta_id: cl.proposta_id,
      proposta: cl.proposta_id ? (propById.get(cl.proposta_id) ?? null) : null,
      url_publica: cl.redesign_id ? (urlPorRedesign.get(cl.redesign_id) ?? null) : null,
      motivo_descarte: cl.motivo_descarte,
      erro: cl.erro,
    };
  });
}

/** Lead da campanha de WhatsApp: a view base + os campos do lead que a tela WA usa
 * (tabs por status do pipeline, filtros por cidade/categoria, preview das variáveis) + se já
 * recebeu WhatsApp nesta campanha. REUSA listarCampanhaLeadsView (estado/url_publica/proposta). */
export type WaCampanhaLead = CampanhaLeadView & {
  whatsapp: string | null;
  city: string | null;
  category: string | null;
  lead_status: string;
  score: number | null;
  rating: number | null;
  review_count: number | null;
  score_breakdown: unknown;
  enviado: boolean;
};

export async function listarCampanhaLeadsWaView(campanhaId: string): Promise<WaCampanhaLead[]> {
  const base = await listarCampanhaLeadsView(campanhaId);
  if (base.length === 0) return [];
  const leadIds = base.map((b) => b.lead_id);
  const [{ data: leads, error: lErr }, enviados] = await Promise.all([
    supabase
      .from("leads")
      .select("id, whatsapp, city, category, status, score, rating, review_count, score_breakdown")
      .in("id", leadIds),
    leadsEnviadosWa(campanhaId),
  ]);
  if (lErr) throw lErr;
  const byId = new Map((leads ?? []).map((l) => [(l as { id: string }).id, l]));
  return base.map((b) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const l = byId.get(b.lead_id) as any;
    return {
      ...b,
      whatsapp: l?.whatsapp ?? null,
      city: l?.city ?? null,
      category: l?.category ?? null,
      lead_status: l?.status ?? "new",
      score: l?.score ?? null,
      rating: l?.rating ?? null,
      review_count: l?.review_count ?? null,
      score_breakdown: l?.score_breakdown ?? null,
      enviado: enviados.has(b.lead_id),
    };
  });
}

/** Conclui a campanha (status='concluida'). NÃO apaga nada — leads 'pendente' ficam
 * intactos; a UI apenas trava as ações. Reabrir volta para 'ativa'. */
export async function concluirCampanha(id: string): Promise<void> {
  const { error } = await supabase.from("campanhas").update({ status: "concluida" }).eq("id", id);
  if (error) throw error;
}

export async function reabrirCampanha(id: string): Promise<void> {
  const { error } = await supabase.from("campanhas").update({ status: "ativa" }).eq("id", id);
  if (error) throw error;
}

/** redesign 'pronto' não expirado do lead (o mais recente) para REUSO — ou null. */
export async function redesignProntoDoLead(leadId: string): Promise<string | null> {
  const { data } = await supabase
    .from("redesigns")
    .select("id")
    .eq("lead_id", leadId)
    .eq("status", "pronto")
    .gt("expira_em", new Date().toISOString())
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * PORTÃO DA COPY: o lead tem um {motivo} classificável no score_breakdown?
 * Chamado ANTES de gerar o redesign (que custa IA) — barrar depois seria pagar por um lead
 * que nunca receberia e-mail. false → o lead vira 'sem_motivo' e o dono decide.
 */
export async function leadTemMotivoClaro(leadId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("leads")
    .select("score_breakdown")
    .eq("id", leadId)
    .single();
  if (error || !data) return false;
  return classificarMotivo((data as { score_breakdown: unknown }).score_breakdown) !== null;
}

/** Atualiza estado/vínculos de um campanha_lead (patch parcial). */
export async function atualizarCampanhaLead(
  id: string,
  patch: {
    estado?: CampanhaLeadView["estado"];
    redesign_id?: string | null;
    proposta_id?: string | null;
    erro?: string | null;
    motivo_descarte?: string | null;
  },
): Promise<void> {
  const { error } = await supabase
    .from("campanha_leads")
    .update({ ...patch, atualizado_em: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/** Resultado de preparar UM lead da campanha (sob demanda). */
export type PreparaResultado = {
  estado: "rascunho" | "sem_motivo" | "erro";
  redesign_id?: string;
  proposta_id?: string;
  proposta?: Proposta;
  reusado?: boolean;
  erro?: string;
};

/**
 * PREPARAR UM lead (a REGRA de preparo, uma fonte só — usada pela campanha de e-mail E de
 * WhatsApp). Ordem que importa: portão "sem motivo claro" vem ANTES do redesign (o redesign
 * custa IA; não se queima IA num lead que não recebe nada). Reusa redesign pronto quando há.
 * Não decide nada de canal — só produz o rascunho + o redesign, que a APROVAÇÃO publica.
 */
export async function prepararCampanhaLead(
  v: Pick<CampanhaLeadView, "id" | "lead_id" | "tem_redesign_pronto">,
  campanhaId: string,
): Promise<PreparaResultado> {
  await atualizarCampanhaLead(v.id, { estado: "gerando", erro: null });
  if (!(await leadTemMotivoClaro(v.lead_id))) {
    await atualizarCampanhaLead(v.id, { estado: "sem_motivo", erro: null });
    return { estado: "sem_motivo" };
  }
  let redesignId: string | null = null;
  let reusado = false;
  if (v.tem_redesign_pronto) {
    redesignId = await redesignProntoDoLead(v.lead_id);
    reusado = !!redesignId;
  }
  if (!redesignId) {
    const r = await gerarRedesign(v.lead_id);
    redesignId = r.redesign.id;
  }
  const prop = await gerarPropostaRascunhoSemSite(v.lead_id, campanhaId);
  await atualizarCampanhaLead(v.id, {
    estado: "rascunho",
    redesign_id: redesignId,
    proposta_id: prop.id,
    erro: null,
  });
  return {
    estado: "rascunho",
    redesign_id: redesignId,
    proposta_id: prop.id,
    proposta: prop,
    reusado,
  };
}

/** Descarta um lead da campanha (com motivo). Apaga a proposta rascunho (barata);
 * mantém o redesign (caro) para reuso. Não pode descartar o que já foi enviado. */
export async function descartarCampanhaLead(id: string, motivo: string): Promise<void> {
  const { data: cl } = await supabase
    .from("campanha_leads")
    .select("proposta_id")
    .eq("id", id)
    .single();
  const propostaId = (cl as { proposta_id: string | null } | null)?.proposta_id;
  if (propostaId) {
    // só remove a proposta se ainda for rascunho/aprovada (não enviada)
    await supabase
      .from("propostas")
      .delete()
      .eq("id", propostaId)
      .in("status", ["rascunho", "aprovada"]);
  }
  await atualizarCampanhaLead(id, {
    estado: "descartado",
    proposta_id: null,
    motivo_descarte: motivo.trim() || "Sem motivo informado",
  });
}

/** APROVAÇÃO (publish-on-approve, Etapa 3): publica o redesign do lead (gera a URL
 * pública), injeta o link na proposta (preservando o texto editado), aprova a proposta
 * e marca o lead 'aprovado'. ANTES disso, o redesign não tem NENHUMA URL pública.
 * Recebe a proposta editada (do diálogo) para gravar o texto final antes de publicar. */
export async function aprovarCampanhaLead(
  campanhaLeadId: string,
  propostaEditada: Proposta,
): Promise<Proposta> {
  const { data: cl, error: clErr } = await supabase
    .from("campanha_leads")
    .select("id, estado, redesign_id, proposta_id")
    .eq("id", campanhaLeadId)
    .single();
  if (clErr || !cl) throw new Error("Lead da campanha não encontrado");
  const row = cl as { estado: string; redesign_id: string | null; proposta_id: string | null };
  if (row.estado !== "rascunho") throw new Error("Só é possível aprovar um rascunho.");
  if (!row.redesign_id) throw new Error("Este lead não tem site gerado para publicar.");
  if (!row.proposta_id) throw new Error("Este lead não tem proposta para enviar.");

  // 1) grava o texto editado à mão (antes de publicar/injetar).
  await salvarProposta(propostaEditada);
  // 2) publica o redesign → URL pública real (só agora nasce a URL).
  const site = await publicarSite(row.redesign_id);
  // 3) injeta o link no corpo editado + aprova a proposta + liga o site_id.
  const corpoComLink = injetarLinkPrevia(propostaEditada.corpo, site.url_publica);
  const { data: prop, error: upErr } = await supabase
    .from("propostas")
    .update({
      corpo: corpoComLink,
      site_id: site.id,
      status: "aprovada",
      aprovada_em: new Date().toISOString(),
    })
    .eq("id", row.proposta_id)
    .eq("status", "rascunho")
    .select(
      "id, lead_id, assunto, corpo, valor, status, criada_em, aprovada_em, enviada_em, respondida_em, leads(business_name, email)",
    )
    .single();
  if (upErr || !prop) throw new Error(upErr?.message ?? "Falha ao aprovar a proposta");
  // 4) marca o lead da campanha aprovado.
  await atualizarCampanhaLead(campanhaLeadId, { estado: "aprovado" });

  const r = prop as unknown as {
    id: string;
    lead_id: string;
    assunto: string;
    corpo: string;
    valor: number | null;
    status: Proposta["status"];
    criada_em: string;
    aprovada_em: string | null;
    enviada_em: string | null;
    respondida_em: string | null;
    leads?: { business_name: string; email: string | null } | null;
  };
  return {
    id: r.id,
    lead_id: r.lead_id,
    lead_nome: r.leads?.business_name ?? "—",
    lead_email: r.leads?.email ?? null,
    assunto: r.assunto,
    corpo: r.corpo,
    valor: r.valor,
    status: r.status,
    criada_em: r.criada_em,
    aprovada_em: r.aprovada_em,
    enviada_em: r.enviada_em,
    respondida_em: r.respondida_em,
  };
}

export type AprovarLoteResult = { aprovados: number; erros: number };

/** REVISÃO EM LOTE — aprova (publish-on-approve) todos os leads 'rascunho' da campanha.
 * Publica um a um (Storage), injeta o link e aprova. Erros por lead são contados. */
export async function aprovarTodosDaCampanha(campanhaId: string): Promise<AprovarLoteResult> {
  const view = await listarCampanhaLeadsView(campanhaId);
  const rascunhos = view.filter((v) => v.estado === "rascunho" && v.proposta);
  const r: AprovarLoteResult = { aprovados: 0, erros: 0 };
  for (const v of rascunhos) {
    try {
      await aprovarCampanhaLead(v.id, v.proposta as Proposta);
      r.aprovados += 1;
    } catch {
      r.erros += 1;
    }
  }
  return r;
}

/** Renomeia a campanha. */
export async function renomearCampanha(id: string, nome: string): Promise<void> {
  const { error } = await supabase.from("campanhas").update({ nome: nome.trim() }).eq("id", id);
  if (error) throw error;
}

/** Exclui a campanha pelo servidor (confere papel, cancela a fila pendente e solta o histórico;
 * leads e listas ficam). O erro volta com o texto real do banco, nunca um objeto opaco. */
export async function excluirCampanha(id: string): Promise<void> {
  const { error } = await supabase.rpc("excluir_campanha", { p_campanha: id });
  if (!error) return;
  // Servidor ainda sem a função (migration não aplicada): cai na exclusão direta de antes.
  if (error.code === "PGRST202") {
    const direto = await supabase.from("campanhas").delete().eq("id", id);
    if (!direto.error) return;
    throw new Error(direto.error.message || direto.error.code || "erro desconhecido do servidor");
  }
  throw new Error(error.message || error.code || "erro desconhecido do servidor");
}

export type EnviarLoteResult = {
  enviadas: number;
  sem_email: number;
  opt_out: number;
  teto_dia: number;
  erro: number;
  /** Falta o "E-mail para respostas" da org: problema de CONFIG, não do lead. */
  sem_reply_to: number;
};

export const BULK_SEND_BLOCKED_MESSAGE =
  "Envio em massa temporariamente bloqueado: a reserva atômica e a chave idempotente ainda precisam ser instaladas no servidor.";

/** REVISÃO EM LOTE — envia todas as propostas APROVADAS da campanha, respeitando o
 * portão (só aprovada) e a rampa por org (para no teto do dia). */
export async function enviarAprovadasDaCampanha(campanhaId: string): Promise<EnviarLoteResult> {
  void campanhaId;
  throw new Error(BULK_SEND_BLOCKED_MESSAGE);
}

export type { Campanha, CampanhaLeadView, Proposta };
