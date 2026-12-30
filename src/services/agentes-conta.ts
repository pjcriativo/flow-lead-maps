// Agentes de WhatsApp treinados pela conta. O modelo base fica no código; aqui vive a cópia da
// organização (tabela wa_agentes_conta, RLS por org_id).
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getActiveOrganizationContext } from "@/lib/active-organization";
import {
  AGENTES_WA,
  MAX_PROMPT,
  camposDoBanco,
  promptDoTreinamento,
  treinamentoPadrao,
  type DadosDoAgente,
  type TreinamentoCampos,
  type WaAgente,
} from "@/lib/wa-agentes";

// A tabela é nova e ainda não consta nos tipos gerados do Supabase.
const tabela = () => (supabase as unknown as SupabaseClient).from("wa_agentes_conta");

export type AgenteDaConta = {
  id: string;
  baseId: WaAgente["id"];
  nome: string;
  campos: TreinamentoCampos;
  prompt: string;
  promptLivre: boolean;
  versao: number;
  atualizadoEm: string;
};

type Linha = {
  id: string;
  base_id: WaAgente["id"];
  nome: string;
  campos: unknown;
  prompt: string;
  prompt_livre: boolean;
  versao: number;
  updated_at: string;
};

const COLUNAS = "id,base_id,nome,campos,prompt,prompt_livre,versao,updated_at";

export function modeloBase(baseId: string): WaAgente | undefined {
  return AGENTES_WA.find((a) => a.id === baseId);
}

function paraAgente(l: Linha): AgenteDaConta {
  const base = modeloBase(l.base_id);
  return {
    id: l.id,
    baseId: l.base_id,
    nome: l.nome,
    campos: base ? camposDoBanco(base, l.campos) : (l.campos as TreinamentoCampos),
    prompt: l.prompt,
    promptLivre: l.prompt_livre,
    versao: l.versao,
    atualizadoEm: l.updated_at,
  };
}

export async function listarAgentesDaConta(): Promise<AgenteDaConta[]> {
  const org = await getActiveOrganizationContext();
  const { data, error } = await tabela().select(COLUNAS).eq("org_id", org.orgId);
  if (error) throw new Error("Não foi possível carregar os agentes treinados da conta.");
  return ((data ?? []) as Linha[]).map(paraAgente);
}

/** A cópia da conta para este modelo; cria com o treinamento padrão se ainda não existir. */
export async function garantirAgenteDaConta(
  base: WaAgente,
  dados: Partial<DadosDoAgente> = {},
): Promise<AgenteDaConta> {
  const org = await getActiveOrganizationContext();
  const existente = await tabela()
    .select(COLUNAS)
    .eq("org_id", org.orgId)
    .eq("base_id", base.id)
    .maybeSingle();
  if (existente.data) return paraAgente(existente.data as Linha);
  const campos = treinamentoPadrao(base, dados);
  const { data, error } = await tabela()
    .insert({
      org_id: org.orgId,
      base_id: base.id,
      nome: base.nome,
      campos,
      prompt: promptDoTreinamento(base, campos),
      prompt_livre: false,
    })
    .select(COLUNAS)
    .single();
  if (error || !data) throw new Error("Não foi possível criar o seu agente a partir do modelo.");
  return paraAgente(data as Linha);
}

export function validarTreinamento(prompt: string): string | null {
  if (!prompt.trim()) return "O prompt do agente não pode ficar vazio.";
  if (prompt.length > MAX_PROMPT) return `O prompt passa de ${MAX_PROMPT} caracteres.`;
  return null;
}

/** Salva o treinamento. Só a cópia desta conta muda; a versão sobe no banco. */
export async function salvarTreinamento(
  agente: AgenteDaConta,
  entrada: { campos: TreinamentoCampos; prompt: string; promptLivre: boolean },
): Promise<AgenteDaConta> {
  const erro = validarTreinamento(entrada.prompt);
  if (erro) throw new Error(erro);
  const org = await getActiveOrganizationContext();
  const { data, error } = await tabela()
    .update({
      campos: entrada.campos,
      prompt: entrada.prompt,
      prompt_livre: entrada.promptLivre,
    })
    .eq("id", agente.id)
    .eq("org_id", org.orgId)
    .select(COLUNAS)
    .single();
  if (error || !data) throw new Error("Não foi possível salvar o treinamento. Nada foi alterado.");
  return paraAgente(data as Linha);
}

/** Volta a cópia ao padrão do modelo, mantendo quem atende, empresa e oferta já informados. */
export async function restaurarPadrao(agente: AgenteDaConta): Promise<AgenteDaConta> {
  const base = modeloBase(agente.baseId);
  if (!base) throw new Error("Modelo base não encontrado.");
  const campos = treinamentoPadrao(base, {
    nomeAgente: agente.campos.nomeAgente,
    minhaEmpresa: agente.campos.minhaEmpresa,
    oferta: agente.campos.oferta,
  });
  return salvarTreinamento(agente, {
    campos,
    prompt: promptDoTreinamento(base, campos),
    promptLivre: false,
  });
}
