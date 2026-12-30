// Máquina de prospecção no navegador. Cadastros (serviços, semana, fluxos) passam pelo RLS da
// organização; simular, ativar, pausar e o painel passam pela Edge prospeccao-orquestrador.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getActiveOrganizationContext } from "@/lib/active-organization";
import { mensagemDaEdge } from "@/lib/edge-error";
import {
  ORDEM_DIAS,
  REGRAS_PADRAO,
  regrasDoFluxo,
  type DiaPlano,
  type Comando,
  type EstadoChip,
  type EstadoLead,
  type Grupo,
  type NomeRitmo,
  type Regras,
  type Servico,
} from "@/lib/prospeccao";

// As tabelas novas ainda não estão nos tipos gerados do banco.
const db = supabase as unknown as SupabaseClient;

const orgId = async () => (await getActiveOrganizationContext()).orgId;

function exigir(error: unknown, mensagem: string): void {
  if (error) throw new Error(mensagem);
}

// Serviços -------------------------------------------------------------------
type LinhaServico = Record<string, unknown>;

const paraServico = (l: LinhaServico): Servico & { ativo: boolean } => ({
  id: String(l.id),
  nome: String(l.nome),
  paraQuem: String(l.para_quem ?? ""),
  problema: String(l.problema ?? ""),
  entrega: String(l.entrega ?? ""),
  precoModo: l.preco_modo as Servico["precoModo"],
  precoTexto: String(l.preco_texto ?? ""),
  provas: String(l.provas ?? ""),
  nichos: (l.nichos as string[]) ?? [],
  ehSite: l.eh_site === true,
  ativo: l.ativo !== false,
});

export type ServicoDaConta = ReturnType<typeof paraServico>;

export async function listarServicos(): Promise<ServicoDaConta[]> {
  const { data, error } = await db
    .from("prospeccao_servicos")
    .select("*")
    .eq("org_id", await orgId())
    .order("created_at");
  exigir(error, "Não foi possível carregar os serviços.");
  return ((data ?? []) as LinhaServico[]).map(paraServico);
}

export async function salvarServico(
  s: Omit<ServicoDaConta, "id"> & { id?: string },
): Promise<void> {
  const linha = {
    org_id: await orgId(),
    nome: s.nome.trim(),
    para_quem: s.paraQuem.trim(),
    problema: s.problema.trim(),
    entrega: s.entrega.trim(),
    preco_modo: s.precoModo,
    preco_texto: s.precoModo === "nao_mencionar" ? "" : s.precoTexto.trim(),
    provas: s.provas.trim(),
    nichos: s.nichos,
    eh_site: s.ehSite,
    ativo: s.ativo,
    updated_at: new Date().toISOString(),
  };
  const { error } = s.id
    ? await db.from("prospeccao_servicos").update(linha).eq("id", s.id).eq("org_id", linha.org_id)
    : await db.from("prospeccao_servicos").insert(linha);
  exigir(error, "Não foi possível salvar o serviço.");
}

// Semana ---------------------------------------------------------------------
export function semanaVazia(): DiaPlano[] {
  return ORDEM_DIAS.map((diaSemana) => ({
    diaSemana,
    nicho: "",
    cidade: "",
    uf: "",
    quantidade: 50,
    servicoId: null,
    janelaInicio: "08:30",
    janelaFim: "18:30",
    vendedorId: null,
    pausado: false,
    bairro: "",
  }));
}

export async function carregarSemana(): Promise<DiaPlano[]> {
  const { data, error } = await db
    .from("prospeccao_semana")
    .select("*")
    .eq("org_id", await orgId());
  exigir(error, "Não foi possível carregar a semana.");
  return semanaVazia().map((vazio) => {
    const l = ((data ?? []) as Record<string, unknown>[]).find(
      (x) => Number(x.dia_semana) === vazio.diaSemana,
    );
    if (!l) return vazio;
    return {
      diaSemana: vazio.diaSemana,
      nicho: String(l.nicho ?? ""),
      cidade: String(l.cidade ?? ""),
      uf: String(l.uf ?? ""),
      quantidade: Number(l.quantidade),
      servicoId: (l.servico_id as string) ?? null,
      janelaInicio: String(l.janela_inicio).slice(0, 5),
      janelaFim: String(l.janela_fim).slice(0, 5),
      vendedorId: (l.vendedor_id as string) ?? null,
      pausado: l.pausado === true,
      bairro: String(l.bairro ?? ""),
    };
  });
}

export async function salvarSemana(semana: DiaPlano[]): Promise<void> {
  const org = await orgId();
  const { error } = await db.from("prospeccao_semana").upsert(
    semana.map((d) => ({
      org_id: org,
      dia_semana: d.diaSemana,
      nicho: d.nicho.trim(),
      cidade: d.cidade.trim(),
      uf: d.uf.trim().toUpperCase(),
      quantidade: d.quantidade,
      servico_id: d.servicoId,
      janela_inicio: d.janelaInicio,
      janela_fim: d.janelaFim,
      vendedor_id: d.vendedorId,
      pausado: d.pausado,
      bairro: (d.bairro ?? "").trim(),
      updated_at: new Date().toISOString(),
    })),
    { onConflict: "org_id,dia_semana" },
  );
  exigir(error, "Não foi possível salvar a semana. Confira os horários.");
}

export async function cotaDeLeads(): Promise<{ usado: number; limite: number | null } | null> {
  const { data, error } = await db.rpc("meu_estado_consumo", { p_recurso: "leads" });
  if (error || !data) return null;
  return data as { usado: number; limite: number | null };
}

// Fluxos ---------------------------------------------------------------------
export type Fluxo = { id: string; nome: string; versao: number; regras: Regras };

const paraFluxo = (l: Record<string, unknown>): Fluxo => ({
  id: String(l.id),
  nome: String(l.nome),
  versao: Number(l.versao),
  regras: regrasDoFluxo(l.regras),
});

export async function listarFluxos(): Promise<Fluxo[]> {
  const { data, error } = await db
    .from("prospeccao_fluxos")
    .select("id,nome,versao,regras")
    .eq("org_id", await orgId())
    .order("created_at");
  exigir(error, "Não foi possível carregar os fluxos.");
  return ((data ?? []) as Record<string, unknown>[]).map(paraFluxo);
}

export async function criarFluxo(nome: string, regras: Partial<Regras>): Promise<Fluxo> {
  const { data, error } = await db
    .from("prospeccao_fluxos")
    .insert({ org_id: await orgId(), nome, regras: { ...REGRAS_PADRAO, ...regras } })
    .select("id,nome,versao,regras")
    .single();
  exigir(error, "Não foi possível criar o fluxo.");
  return paraFluxo(data as Record<string, unknown>);
}

export async function salvarFluxo(id: string, regras: Regras): Promise<Fluxo> {
  const { data, error } = await db
    .from("prospeccao_fluxos")
    .update({ regras })
    .eq("id", id)
    .eq("org_id", await orgId())
    .select("id,nome,versao,regras")
    .single();
  exigir(error, "Não foi possível salvar o fluxo.");
  return paraFluxo(data as Record<string, unknown>);
}

// Configuração e orquestrador --------------------------------------------------
export type ConfigProspeccao = {
  fluxoId: string | null;
  agenteContaId: string | null;
  ritmo: NomeRitmo;
  ritmoCustom: { intervaloMinS: number; intervaloMaxS: number; tetoChip: number } | null;
  chipIds: string[];
  somenteNumeros: string[];
  ativa: boolean;
  pausada: boolean;
  pausaMotivo: string | null;
  exigeConferencia: boolean;
};

export async function carregarConfig(): Promise<ConfigProspeccao> {
  const { data, error } = await db
    .from("prospeccao_config")
    .select("*")
    .eq("org_id", await orgId())
    .maybeSingle();
  exigir(error, "Não foi possível carregar a configuração.");
  const l = (data ?? {}) as Record<string, unknown>;
  return {
    fluxoId: (l.fluxo_id as string) ?? null,
    agenteContaId: (l.agente_conta_id as string) ?? null,
    ritmo: (l.ritmo as NomeRitmo) ?? "conservador",
    ritmoCustom: (l.ritmo_custom as ConfigProspeccao["ritmoCustom"]) ?? null,
    chipIds: (l.chip_ids as string[]) ?? [],
    somenteNumeros: (l.somente_numeros as string[]) ?? [],
    ativa: l.ativa === true,
    pausada: l.pausada === true,
    pausaMotivo: (l.pausa_motivo as string) ?? null,
    exigeConferencia: l.exige_conferencia === true,
  };
}

async function chamar<T>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("prospeccao-orquestrador", {
    body: { action, org_id: await orgId(), ...extra },
  });
  if (error) throw new Error(await mensagemDaEdge(error, "A prospecção não respondeu."));
  return data as T;
}

export type EscolhasProspeccao = Pick<
  ConfigProspeccao,
  "fluxoId" | "agenteContaId" | "ritmo" | "ritmoCustom" | "chipIds" | "somenteNumeros"
>;

export async function salvarEscolhas(e: EscolhasProspeccao): Promise<void> {
  await chamar("configurar", {
    config: {
      fluxo_id: e.fluxoId,
      agente_conta_id: e.agenteContaId,
      ritmo: e.ritmo,
      ritmo_custom: e.ritmoCustom,
      chip_ids: e.chipIds,
      somente_numeros: e.somenteNumeros,
    },
  });
}

export type DiaSimulado = {
  dia: string;
  pausado: boolean;
  nicho: string;
  cidade: string;
  servico: string;
  pedido: number;
  encontrados: number;
  jaNaBase: number;
  novos: number;
  comContato: number;
  erro: string | null;
  janela: string;
  mensagem: string;
  abordagensNoDia: number;
  ficaParaDepois: number;
  porChip: Record<string, number>;
  primeiroEnvio: string | null;
  ultimoEnvio: string | null;
  vendedor: string | null;
  vendedorTemAlerta: boolean;
};

export type Simulacao = {
  dias: DiaSimulado[];
  avisos: string[];
  podeAtivar: boolean;
  descadastrados: number;
  chips: { id: string; nome: string; final: string; saudavel: boolean }[];
  agente: { nome: string; versao: number } | null;
  modoTeste: string[];
  ritmo: {
    nome: NomeRitmo;
    intervaloMin: number;
    intervaloMax: number;
    tetoChip: number;
    inicialChip: number;
  };
};

export const simular = () => chamar<Simulacao>("simular");

export type LeadDaProspeccao = {
  id: string;
  empresa: string;
  cidade: string | null;
  origem: string;
  captadoEm: string;
  telefoneFinal: string;
  temNumero: boolean;
  autorizacao: { origem: string; finalidade: string | null; em: string | null } | null;
  estado: EstadoLead;
  historico: { estado: EstadoLead; motivo: string; comando: Comando; em: string }[];
};
export type Relatorio = {
  dias: number;
  total: Grupo | null;
  porDia: Grupo[];
  porNicho: Grupo[];
  porServico: Grupo[];
  porCidade: Grupo[];
  porVendedor: Grupo[];
  sugestoes: {
    nichos: { nicho: string; taxaResposta: number; reunioes: number }[];
    melhorHora: number | null;
  };
};
export const listarLeadsDaProspeccao = () =>
  chamar<{ leads: LeadDaProspeccao[]; captadosHoje: number }>("leads");
export const carregarRelatorio = (dias: number) => chamar<Relatorio>("relatorio", { dias });

/** Registro individual, o mesmo da ficha do lead: origem e finalidade informadas por uma pessoa. */
export async function registrarAutorizacao(
  leadId: string,
  origem: string,
  finalidade: string,
): Promise<void> {
  if (!origem.trim() || !finalidade.trim()) throw new Error("Informe a origem e a finalidade.");
  const org = await getActiveOrganizationContext();
  const { error } = await supabase
    .from("leads")
    .update({
      whatsapp_opt_in: true,
      whatsapp_opt_in_at: new Date().toISOString(),
      whatsapp_consent_source: origem.trim().slice(0, 120),
      whatsapp_consent_purpose: finalidade.trim().slice(0, 120),
    })
    .eq("id", leadId)
    .eq("org_id", org.orgId)
    .eq("whatsapp_opt_out", false);
  if (error) throw new Error("Não foi possível registrar a autorização.");
}

export const configurarFontePaga = (ligada: boolean, tetoUsd: number) =>
  chamar<{ ok: boolean }>("configurar_fonte", { fonte_paga: ligada, teto_usd_mes: tetoUsd });

export type RegrasReceptivo = {
  boasVindas?: string;
  duvidas?: string;
  perguntas?: string;
  agendar?: boolean;
};
export const configurarReceptivo = (r: {
  ativo: boolean;
  agenteContaId: string | null;
  numeros: string[];
  regras: RegrasReceptivo;
}) =>
  chamar<{ ok: boolean }>("configurar_receptivo", {
    ativo: r.ativo,
    agente_conta_id: r.agenteContaId,
    numeros: r.numeros,
    regras: r.regras,
  });
export const ativar = () => chamar<{ ok: boolean }>("ativar");
export const pausar = () => chamar<{ ok: boolean }>("pausar");
export const desativar = () => chamar<{ ok: boolean }>("desativar");
export const retomar = (conferido: boolean) => chamar<{ ok: boolean }>("retomar", { conferido });
export const pausarDia = (diaSemana: number, pausado: boolean) =>
  chamar<{ ok: boolean }>("pausar_dia", { dia_semana: diaSemana, pausado });

export type SaudeChip = {
  id: string;
  final: string;
  estado: EstadoChip;
  abordagens: number;
  teto: number;
  entregues: number;
  respostas: number;
  pedidosParaParar: number;
  erros: number;
};

export type Painel = {
  data: string;
  config: {
    ativa: boolean;
    pausada: boolean;
    motivo: string | null;
    exigeConferencia: boolean;
    modoTeste: string[];
  } | null;
  execucao: {
    nicho: string;
    cidade: string;
    status: string;
    erro: string | null;
    contagens: Record<string, number>;
  } | null;
  numeros: {
    captados: number;
    aguardandoAutorizacao: number;
    naFila: number;
    abordados: number;
    responderam: number;
    qualificados: number;
    reunioes: number;
  };
  aguardandoVendedor: {
    id: string;
    contact_name: string | null;
    last_message_preview: string | null;
  }[];
  registros: { no: string; resultado: string; erro: string | null; created_at: string }[];
  chips: SaudeChip[];
  alertas: string[];
  fontePaga?: { ligada: boolean; tetoUsd: number };
  podeLigarFontePaga?: boolean;
  receptivo?: {
    ativo: boolean;
    agenteContaId: string | null;
    numeros: string[];
    regras: RegrasReceptivo;
  };
};

export const carregarPainel = () => chamar<Painel>("painel");
