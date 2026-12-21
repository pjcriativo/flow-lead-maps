// Agenda interna do Flow Business. Leitura pelas tabelas (RLS por organização); toda escrita passa
// pelas funções do banco, que checam conflito de horário e criam o cronograma de lembretes.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getActiveOrganizationContext } from "@/lib/active-organization";

// As tabelas novas ainda não estão no tipo gerado do banco.
const db = supabase as unknown as SupabaseClient;

export const FUSO_AGENDA = "America/Sao_Paulo";
const OFFSET_BRASILIA = "-03:00"; // o Brasil não usa horário de verão desde 2019

export type StatusCompromisso = "agendado" | "cancelado" | "concluido";
export type TipoLembrete = "d1" | "h2" | "m10" | "m10_vendedor";
export type StatusLembrete = "pendente" | "enviado" | "cancelado" | "falhou" | "ignorado";

export interface Compromisso {
  id: string;
  vendedor_id: string;
  lead_id: string | null;
  conversa_id: string | null;
  titulo: string;
  inicio: string;
  fim: string;
  status: StatusCompromisso;
  origem: "sdr" | "manual";
  notas: string | null;
  historico: Array<{ em: string; evento: string; detalhe?: string }>;
}

export interface Lembrete {
  id: string;
  compromisso_id: string;
  tipo: TipoLembrete;
  enviar_em: string;
  status: StatusLembrete;
  motivo: string | null;
  erro: string | null;
}

export interface Vendedor {
  user_id: string;
  nome: string;
}

export interface DiaDisponivel {
  dia_semana: number; // 0 = domingo
  ativo: boolean;
  inicio: string; // HH:MM
  fim: string;
}

export const NOME_DIA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const NOME_LEMBRETE: Record<TipoLembrete, string> = {
  d1: "1 dia antes (cliente)",
  h2: "2 horas antes, confirmando (cliente)",
  m10: "10 minutos antes (cliente)",
  m10_vendedor: "10 minutos antes: abrir o Meet e enviar o convite (vendedor)",
};

/** "2026-12-22T10:00" digitado na tela, entendido como horário de Brasília. */
export function brasiliaParaIso(valor: string): string {
  const completo = valor.length === 16 ? `${valor}:00` : valor;
  return new Date(`${completo}${OFFSET_BRASILIA}`).toISOString();
}

export function partesBrasilia(iso: string): { data: string; hora: string; dow: number } {
  const d = new Date(iso);
  const data = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_AGENDA }).format(d);
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO_AGENDA,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const dow = new Date(`${data}T12:00:00${OFFSET_BRASILIA}`).getUTCDay();
  return { data, hora, dow };
}

export function mensagemDeErroAgenda(err: unknown): string {
  const texto =
    err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  if (texto.includes("conflito_agenda"))
    return "Esse horário já está ocupado na agenda deste vendedor. Escolha outro.";
  if (texto.includes("horario_no_passado")) return "Escolha um horário no futuro.";
  if (texto.includes("vendedor_invalido")) return "Esse vendedor não pertence à organização.";
  if (texto.includes("lead_invalido")) return "Esse lead não pertence à organização.";
  return texto || "Não foi possível concluir a operação.";
}

export async function listarVendedores(): Promise<Vendedor[]> {
  const org = await getActiveOrganizationContext();
  const { data: membros, error } = await db
    .from("memberships")
    .select("user_id")
    .eq("org_id", org.orgId)
    .limit(100);
  if (error) throw error;
  const ids = ((membros ?? []) as Array<{ user_id: string }>).map((m) => m.user_id);
  if (!ids.length) return [];
  const { data: perfis } = await db.from("profiles").select("id,full_name,email").in("id", ids);
  const mapa = new Map(
    ((perfis ?? []) as Array<{ id: string; full_name?: string | null; email?: string | null }>).map(
      (p) => [p.id, p.full_name || p.email || "Vendedor"],
    ),
  );
  return ids.map((id) => ({ user_id: id, nome: mapa.get(id) ?? "Vendedor" }));
}

export async function listarCompromissos(deIso: string, ateIso: string): Promise<Compromisso[]> {
  const org = await getActiveOrganizationContext();
  const { data, error } = await db
    .from("agenda_compromissos")
    .select("id,vendedor_id,lead_id,conversa_id,titulo,inicio,fim,status,origem,notas,historico")
    .eq("org_id", org.orgId)
    .gte("inicio", deIso)
    .lt("inicio", ateIso)
    .order("inicio", { ascending: true })
    .limit(500);
  if (error) throw error;
  return (data ?? []) as Compromisso[];
}

export async function listarLembretes(compromissoId: string): Promise<Lembrete[]> {
  const { data, error } = await db
    .from("agenda_lembretes")
    .select("id,compromisso_id,tipo,enviar_em,status,motivo,erro")
    .eq("compromisso_id", compromissoId)
    .order("enviar_em", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Lembrete[];
}

export async function listarLeadsParaAgenda(): Promise<Array<{ id: string; nome: string }>> {
  const org = await getActiveOrganizationContext();
  const { data, error } = await db
    .from("leads")
    .select("id,business_name")
    .eq("org_id", org.orgId)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return ((data ?? []) as Array<{ id: string; business_name: string | null }>).map((l) => ({
    id: l.id,
    nome: l.business_name ?? "Lead sem nome",
  }));
}

export async function criarCompromisso(input: {
  vendedorId: string;
  inicioIso: string;
  duracaoMin: number;
  titulo: string;
  leadId: string | null;
  notas: string | null;
}): Promise<string> {
  const org = await getActiveOrganizationContext();
  const { data, error } = await db.rpc("agenda_agendar", {
    p_org: org.orgId,
    p_vendedor: input.vendedorId,
    p_inicio: input.inicioIso,
    p_duracao_min: input.duracaoMin,
    p_lead_id: input.leadId,
    p_conversa_id: null,
    p_titulo: input.titulo || null,
    p_origem: "manual",
    p_notas: input.notas,
    p_campanha_id: null,
  });
  if (error) throw new Error(mensagemDeErroAgenda(error));
  return data as string;
}

export async function cancelarCompromisso(id: string, motivo: string): Promise<void> {
  const org = await getActiveOrganizationContext();
  const { error } = await db.rpc("agenda_cancelar", {
    p_org: org.orgId,
    p_id: id,
    p_motivo: motivo || null,
  });
  if (error) throw new Error(mensagemDeErroAgenda(error));
}

export async function remarcarCompromisso(id: string, novoInicioIso: string): Promise<void> {
  const org = await getActiveOrganizationContext();
  const { error } = await db.rpc("agenda_remarcar", {
    p_org: org.orgId,
    p_id: id,
    p_novo_inicio: novoInicioIso,
    p_motivo: "Remarcado pelo vendedor",
  });
  if (error) throw new Error(mensagemDeErroAgenda(error));
}

export async function carregarDisponibilidade(userId: string): Promise<DiaDisponivel[] | null> {
  const org = await getActiveOrganizationContext();
  const { data, error } = await db
    .from("agenda_disponibilidade")
    .select("dia_semana,ativo,inicio,fim")
    .eq("org_id", org.orgId)
    .eq("user_id", userId);
  if (error) throw error;
  const linhas = (data ?? []) as Array<{
    dia_semana: number;
    ativo: boolean;
    inicio: string;
    fim: string;
  }>;
  if (!linhas.length) return null; // sem configuração: vale o padrão (seg a sex, 09:00 às 18:00)
  return linhas.map((l) => ({ ...l, inicio: l.inicio.slice(0, 5), fim: l.fim.slice(0, 5) }));
}

export async function salvarDisponibilidade(userId: string, dias: DiaDisponivel[]): Promise<void> {
  const org = await getActiveOrganizationContext();
  const { error } = await db.rpc("agenda_salvar_disponibilidade", {
    p_org: org.orgId,
    p_user: userId,
    p_dias: dias,
  });
  if (error) throw new Error(mensagemDeErroAgenda(error));
}

export async function usuarioAtual(): Promise<string> {
  return (await getActiveOrganizationContext()).userId;
}
