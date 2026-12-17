// Painel /admin — agora alimentado pela Edge `admin-metricas` (visão da PLATAFORMA, multi-org).
//
// RASTREABILIDADE (regra anti-mentira): cada card/gráfico/tabela ← um campo do retorno da Edge,
// que por sua vez nasce de UMA query com service role (comentadas lá). O guard REAL é o da Edge
// (403 para quem não é super admin — o redirect do client é só UX).
import { supabase } from "@/integrations/supabase/client";

export type AdminKpis = {
  /** card "Usuários da plataforma" ← count(profiles) */
  usuarios: number;
  /** card "Total de leads" ← count(leads) global */
  leads: number;
  /** card "Campanhas" ← count(campanhas) global + status='ativa' */
  campanhas: number;
  campanhasAtivas: number;
  /** card "Chips WhatsApp" ← count(wa_instancias) + conectados com número pareado */
  chips: number;
  chipsProntos: number;
  /** card "Disparos WhatsApp" ← count(wa_envios) — só envio confirmado */
  disparos: number;
  /** card "Mensagens de conversa" ← count(wa_mensagens) */
  conversas: number;
  /** card "Buscas de leads" ← count(lead_lists) + count(redes_buscas ≠ ia_site) */
  buscasMaps: number;
  buscasRedes: number;
  /** card "Sites publicados" ← count(sites_publicados) */
  sites: number;
  /** card "Follow-ups enviados" ← sum(propostas.follow_up_count) */
  followups: number;
  /** card "Gasto de API no mês" ← sum(redes_buscas.custo_usd) do mês (livro-caixa global) */
  gastoMesUsd: number;
  tetoMesUsd: number;
  /** card "Tickets abertos" ← count(tickets) status in (aberto, em_andamento), todas as orgs */
  ticketsAbertos: number;
};

export type UsuarioPlataforma = {
  id: string;
  email: string;
  full_name?: string | null;
  plan: string | null;
  plan_status: string | null;
  trial_ends_at: string | null;
  phone: string | null;
  org_id: string | null;
  org_nome: string | null;
  /** Nome real do plano do catálogo (ex: "Pro") — vem da org do usuário */
  plano_nome: string | null;
  /** UUID do plano da org (orgs.plano_id) */
  plano_id: string | null;
  /** Override individual de limite de leads (orgs.limite_leads_override) */
  leads_override: number | null;
  /** Override individual de limite de sites/redesigns (orgs.limite_sites_override) */
  sites_override: number | null;
  /** Redesigns/tokens bônus manuais concedidos pelo admin (orgs.sites_bonus) */
  sites_bonus: number;
  created_at: string;
  acesso_liberado: boolean;
  is_super_admin: boolean;
  operacao: UsuarioOperacao;
};
export type UsuarioServico = {
  service: string;
  requests_count: number;
  quantity: number;
  cost_usd: number;
  cost_brl: number;
};
export type UsuarioOperacao = {
  custo_hoje_usd: number;
  custo_mes_usd: number;
  custo_mes_brl: number;
  requisicoes_mes: number;
  servicos: UsuarioServico[];
  serie_14d: { data: string; custo_usd: number; requisicoes: number }[];
  ultima_atividade: { em: string; servico: string; acao: string } | null;
  consumo_mes: { leads: number; sites: number; campanhas: number; mensagens: number };
  whatsapp: {
    total: number;
    conectados: number;
    numeros: { id: string; nome: string; numero: string | null; status: string }[];
  };
};
export type OperacaoUsuariosResumo = {
  periodo: string;
  fuso_horario: string;
  custo_hoje_usd: number;
  custo_mes_usd: number;
  custo_mes_brl: number;
  usuarios_com_custo_hoje: number;
  whatsapp_total: number;
  whatsapp_conectados: number;
  custo_nao_atribuido_usd: number;
  serie_14d: { data: string; custo_usd: number; requisicoes: number }[];
};
export type PontoSerie = { dia: string; leads: number; disparos: number };
export type LeadRecente = {
  id: string;
  business_name: string;
  city: string | null;
  created_at: string;
  dono: string;
};
export type CampanhaRecente = {
  id: string;
  nome: string;
  canal: string;
  status: string;
  criada_em: string;
  dono: string;
  /** enviados ← count(wa_envios)+count(propostas 'enviada') da campanha; total ← campanha_leads */
  total: number;
  enviados: number;
};

/** "Platform Snapshot" — cada número ← uma query real na Edge (comentadas lá). */
export type SnapshotPlataforma = {
  scrape: { rodando: number; concluidas: number; paradasTeto: number; erros: number };
  segmentos: { categoria: string; total: number }[];
  templatesWa: number;
  leadsAcionaveis: number;
  aprovadosDisparo: number;
};
export type BuscaRecente = {
  id: string;
  fonte: string;
  estrategia: string;
  status: string;
  inseridos: number;
  custo_usd: number;
  criado_em: string;
  dono: string;
  /** qual chave Apify do pool pagou esta busca (livro-caixa) — null = fontes grátis/antigas */
  chave_apelido: string | null;
};

export type Role = { papel: string; ativo: boolean };
export type Staff = {
  user_id: string;
  papel: string;
  email: string;
  nome: string | null;
  criada_em: string;
};
export type Plano = {
  id: string;
  nome: string;
  descricao: string | null;
  preco: number;
  periodo: "mensal" | "anual";
  limite_leads: number | null;
  limite_sites: number | null;
  limite_campanhas: number | null;
  limite_mensagens: number | null;
  limite_whatsapp: number | null;
  limite_templates: number | null;
  limite_segmentos: number | null;
  has_instagram_search: boolean | null;
  has_linkedin_search: boolean | null;
  has_propostas: boolean | null;
  has_contratos: boolean | null;
  has_financeiro: boolean | null;
  has_whatsapp: boolean | null;
  has_redesign: boolean | null;
  has_publicar: boolean | null;
  instagram_nivel: "basico" | "pro" | "agencia";
  limite_instagram_leads: number;
  limite_instagram_audiencia: number;
  limite_instagram_concorrentes: number;
  limite_instagram_cacadas: number;
  limite_instagram_cruzamentos: number;
  limite_instagram_enriquecimentos: number;
  limite_instagram_marcas: number;
  teto_instagram_usd: number;
  monitoramento_instagram: "manual" | "weekly" | "daily";
  ativo: boolean;
  ordem: number;
};

export type PainelAdmin = {
  kpis: AdminKpis;
  usuarios: UsuarioPlataforma[];
  operacaoUsuarios: OperacaoUsuariosResumo;
  statusCampanhas: { status: string; total: number }[];
  serie14d: PontoSerie[];
  leadsRecentes: LeadRecente[];
  campanhasRecentes: CampanhaRecente[];
  buscasRecentes: BuscaRecente[];
  snapshot: SnapshotPlataforma;
  orgAdmin: string | null;
  roles: Role[];
  staffs: Staff[];
  subscribers: null; // sem base de newsletter → "Em breve"
  planos: Plano[];
};

/** Uma chamada só: a Edge valida o papel no servidor e devolve a plataforma inteira. */
export async function carregarPainelAdmin(): Promise<PainelAdmin> {
  const { data, error } = await supabase.functions.invoke("admin-metricas", { body: {} });
  if (error) throw new Error(error.message ?? "Falha ao carregar as métricas");
  if (data?.error) throw new Error(String(data.error));
  return data as PainelAdmin;
}

/** Ações (leitura e escrita) do painel admin — Edge admin-acoes valida super_admin no servidor.
 * Tipo do retorno é genérico de propósito: cada ação devolve um formato próprio (tickets_listar
 * devolve {tickets:[...]}, plano_upsert devolve {id}, etc.) — quem chama sabe o que espera. */
export type AdminAcao =
  | "role_toggle"
  | "staff_add"
  | "staff_remove"
  | "user_add"
  | "user_access_set"
  | "user_plan_set"
  | "user_leads_override"
  | "user_sites_override"
  | "user_sites_bonus"
  | "user_delete"
  | "users_delete_bulk"
  | "user_delete_forced"
  | "user_password_set"
  | "user_recovery_link"
  | "plano_upsert"
  | "plano_toggle"
  | "plano_delete"
  | "tickets_listar"
  | "ticket_responder"
  | "ticket_status"
  | "relatorios_ler"
  | "config_ler"
  | "config_salvar"
  | "instagram_integracoes_listar"
  | "notificacao_enviar"
  | "notificacoes_listar"
  | "assinantes_listar"
  | "assinante_add"
  | "assinante_remove"
  | "cms_ler"
  | "cms_salvar"
  | "wa_agente_ler"
  | "wa_agente_testar"
  | "chaves_listar"
  | "chave_salvar"
  | "chaves_auditoria_listar"
  | "api_consumo_resumo"
  | "apify_pool_listar"
  | "apify_chave_add"
  | "apify_chave_importar_secret"
  | "apify_chave_remove"
  | "apify_chave_status"
  | "apify_chave_ordem"
  | "apify_chave_testar"
  | "apify_simular_esgotamento"
  | "ia_central_ler"
  | "ia_openai_conectar"
  | "ia_openai_testar"
  | "ia_catalogo_sincronizar"
  | "ia_openai_revogar"
  | "ia_provedor_ativar"
  | "ia_modelo_salvar"
  | "ia_config_salvar"
  | "ia_orcamento_org_salvar";

export async function adminAcao(
  acao: AdminAcao,
  payload: Record<string, unknown> = {},
): Promise<Record<string, unknown> & { ok: boolean; reason?: string; detalhe?: string }> {
  const { data, error } = await supabase.functions.invoke("admin-acoes", {
    body: { acao, ...payload },
  });
  if (error) throw new Error(error.message);
  return data as Record<string, unknown> & { ok: boolean; reason?: string; detalhe?: string };
}
