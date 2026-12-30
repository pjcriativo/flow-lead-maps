// Orquestrador da prospecção ativa: executa o plano do Canvas no horário da semana.
// Ações do usuário (JWT): configurar, simular, ativar, pausar, retomar, desativar, pausar_dia, painel.
// Ação do cron (x-cron-secret): tick.
// Não cria caminho paralelo de envio: usa lista, campanha e fila iguais às manuais, e o envio
// continua sendo do wa-send-worker (consentimento, janela, rodízio e teto).
// Busca em fonte sem custo (Geoapify/OSM); a paga só se um administrador interno ligou, com teto.
// Nunca marca autorização de contato.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { corsHeaders, json } from "../_shared/cors.ts";
import {
  authorizeWhatsappRequest,
  whatsappAuthorizationFailure,
} from "../_shared/whatsapp-authorization.ts";
import {
  type ChipPlano,
  type DiaPlano,
  type NomeRitmo,
  type Regras,
  type Ritmo,
  type Servico,
  type LinhaRelatorio,
  type MotivoForaDaAbordagem,
  NOME_DIA_SEMANA,
  agrupar,
  assinatura,
  dataBrasilia,
  descricaoDoServico,
  diaCompleto,
  diaDaSemana,
  erroNoDia,
  erroNasMensagens,
  estadoDoChip,
  estadoDoLead,
  sugestoes,
  horaBrasilia,
  instanteBrasilia,
  mensagemPara,
  motivoDoFreio,
  motivoFora,
  planejarEnvios,
  ehChipDoTeste,
  respondeuDepois,
  pontosPorServico,
  regrasDoFluxo,
  ritmoEfetivo,
} from "../../../src/lib/prospeccao.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const URL_SB = () => Deno.env.get("SUPABASE_URL")!;
const ENVIADOS = ["accepted", "sent", "delivered", "read"];

type Config = {
  org_id: string;
  fluxo_id: string | null;
  agente_conta_id: string | null;
  ritmo: NomeRitmo;
  ritmo_custom: Record<string, number> | null;
  chip_ids: string[];
  somente_numeros: string[];
  simulacao_assinatura: string | null;
  simulacao_em: string | null;
  ativa: boolean;
  pausada: boolean;
  pausa_motivo: string | null;
  exige_conferencia: boolean;
  ativada_por: string | null;
  fonte_paga: boolean;
  teto_usd_mes: number;
  receptivo_ativo: boolean;
  receptivo_agente_id: string | null;
  receptivo_numeros: string[];
  receptivo_regras: Record<string, unknown>;
};

type Contexto = {
  orgId: string;
  config: Config;
  semana: DiaPlano[];
  servicos: Map<string, Servico>;
  regras: Regras;
  fluxoVersao: number | null;
  agente: { id: string; nome: string; versao: number; campos: Record<string, unknown> } | null;
  empresa: string;
};

function falha(error: { message?: string } | null | undefined, onde: string): void {
  if (error) throw new Error(`${onde}: ${error.message ?? "erro no banco"}`);
}

async function carregarContexto(admin: Db, orgId: string): Promise<Contexto | null> {
  const [{ data: config }, { data: semana }, { data: servicos }, { data: org }] = await Promise.all(
    [
      admin.from("prospeccao_config").select("*").eq("org_id", orgId).maybeSingle(),
      admin.from("prospeccao_semana").select("*").eq("org_id", orgId),
      admin.from("prospeccao_servicos").select("*").eq("org_id", orgId),
      admin.from("orgs").select("nome").eq("id", orgId).maybeSingle(),
    ],
  );
  if (!config) return null;
  const [{ data: fluxo }, { data: agente }] = await Promise.all([
    config.fluxo_id
      ? admin
          .from("prospeccao_fluxos")
          .select("regras,versao")
          .eq("id", config.fluxo_id)
          .eq("org_id", orgId)
          .maybeSingle()
      : { data: null },
    config.agente_conta_id
      ? admin
          .from("wa_agentes_conta")
          .select("id,nome,versao,campos")
          .eq("id", config.agente_conta_id)
          .eq("org_id", orgId)
          .maybeSingle()
      : { data: null },
  ]);
  return {
    orgId,
    config: config as Config,
    semana: (semana ?? []).map((d: Record<string, unknown>) => ({
      diaSemana: Number(d.dia_semana),
      nicho: String(d.nicho ?? ""),
      cidade: String(d.cidade ?? ""),
      uf: String(d.uf ?? ""),
      quantidade: Number(d.quantidade),
      servicoId: (d.servico_id as string) ?? null,
      janelaInicio: String(d.janela_inicio).slice(0, 5),
      janelaFim: String(d.janela_fim).slice(0, 5),
      vendedorId: (d.vendedor_id as string) ?? null,
      pausado: d.pausado === true,
      bairro: String(d.bairro ?? ""),
    })),
    servicos: new Map(
      (servicos ?? []).map((s: Record<string, unknown>) => [
        s.id as string,
        {
          id: s.id,
          nome: s.nome,
          paraQuem: s.para_quem,
          problema: s.problema,
          entrega: s.entrega,
          precoModo: s.preco_modo,
          precoTexto: s.preco_texto,
          provas: s.provas,
          nichos: s.nichos,
          ehSite: s.eh_site,
        } as Servico,
      ]),
    ),
    regras: regrasDoFluxo(fluxo?.regras),
    fluxoVersao: fluxo?.versao ?? null,
    agente: agente ?? null,
    empresa: String(agente?.campos?.minhaEmpresa || org?.nome || ""),
  };
}

function assinaturaAtual(c: Contexto): string {
  return assinatura(c.semana, {
    ritmo: c.config.ritmo,
    custom: c.config.ritmo_custom,
    chips: c.config.chip_ids ?? [],
    agenteId: c.config.agente_conta_id,
    mensagem: c.regras.mensagem,
    somenteNumeros: c.config.somente_numeros ?? [],
  });
}

const ritmoDe = (c: Contexto): Ritmo => ritmoEfetivo(c.config.ritmo, c.config.ritmo_custom);

type Chip = ChipPlano & { numero: string; nome: string; saudavel: boolean };

/** Chips do rodízio desta prospecção, com o histórico que define o aquecimento. */
async function carregarChips(admin: Db, c: Contexto): Promise<Chip[]> {
  const { data: linhas, error } = await admin
    .from("wa_instancias")
    .select("id,nome,numero,status,funcao,provider_status,operational_health,is_notification_chip")
    .eq("org_id", c.orgId)
    .is("deleted_at", null)
    .eq("funcao", "disparo")
    .eq("status", "conectado");
  falha(error, "números");
  // Celular de alerta nunca entra no rodízio.
  const escolhidos = (linhas ?? []).filter(
    (i: Record<string, unknown>) =>
      !i.is_notification_chip &&
      !ehChipDoTeste(String(i.numero ?? ""), c.config.somente_numeros ?? []) &&
      (!c.config.chip_ids?.length || c.config.chip_ids.includes(i.id as string)),
  );
  const desde = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: envios } = await admin
    .from("wa_envios")
    .select("instancia_id,enviado_em")
    .eq("org_id", c.orgId)
    .in("status", ENVIADOS)
    .gte("enviado_em", desde)
    .limit(5000);
  const hoje = dataBrasilia(new Date());
  return escolhidos.map((i: Record<string, unknown>) => {
    const dias = new Set<string>();
    let enviadosHoje = 0;
    for (const e of envios ?? []) {
      if (e.instancia_id !== i.id) continue;
      const dia = dataBrasilia(new Date(e.enviado_em));
      if (dia === hoje) enviadosHoje++;
      else dias.add(dia);
    }
    return {
      id: i.id as string,
      numero: String(i.numero ?? ""),
      nome: String(i.nome ?? "Número"),
      saudavel: i.provider_status === "connected" && i.operational_health === "healthy",
      enviadosHoje,
      diasComHistorico: dias.size,
    };
  });
}

async function registrar(
  admin: Db,
  orgId: string,
  no: string,
  resultado: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await admin
    .from("prospeccao_registros")
    .insert({ org_id: orgId, no, resultado, ...extra });
  if (error) console.error("prospeccao registro", error.code);
}

// ---------------------------------------------------------------------------
// Busca: a mesma search-leads da tela manual, em modo interno.
// ---------------------------------------------------------------------------
async function chamarBusca(
  c: Contexto,
  actor: string,
  dia: DiaPlano,
  limite: number,
  simular: boolean,
  aoReceber: (evento: Record<string, unknown>) => Promise<void>,
): Promise<void> {
  // Modo de teste nunca capta: trava aqui, por onde toda busca passa.
  if (!simular && c.config.somente_numeros?.length) {
    throw new Error("Modo de teste: nenhuma busca é feita.");
  }
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  let ultimoErro = "";
  // Gratuitas por padrão. A paga entra só se ligada pelo administrador interno (nunca na
  // simulação); se o teto do mês não comportar, a busca recusa e cai nas gratuitas.
  const fontes =
    !simular && c.config.fonte_paga ? ["apify", "geoapify", "osm"] : ["geoapify", "osm"];
  for (const fonte of fontes) {
    const resp = await fetch(`${URL_SB()}/functions/v1/search-leads`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${anon}`,
        apikey: anon,
        "content-type": "application/json",
        "x-cron-secret": Deno.env.get("CRON_SECRET") ?? "",
      },
      body: JSON.stringify({
        org_id: c.orgId,
        actor_user_id: actor,
        nicho: dia.nicho,
        cidade: dia.cidade,
        uf: dia.uf,
        limite,
        fonte,
        simular,
        buscarEmails: !simular && c.regras.buscarContatosNoSite,
        ...(dia.bairro?.trim() ? { bairro: dia.bairro.trim() } : {}),
        ...(c.regras.raioKm > 0 ? { raio_km: c.regras.raioKm } : {}),
      }),
    });
    if (!resp.ok || !resp.body) {
      ultimoErro = `busca recusada (${resp.status})`;
      continue;
    }
    const leitor = resp.body.getReader();
    const decoder = new TextDecoder();
    let resto = "";
    let erro = "";
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      resto += decoder.decode(value, { stream: true });
      const linhas = resto.split("\n");
      resto = linhas.pop() ?? "";
      for (const linha of linhas) {
        if (!linha.trim()) continue;
        const evento = JSON.parse(linha);
        if (evento.type === "error") erro = String(evento.message ?? "falha na busca");
        else await aoReceber(evento);
      }
    }
    if (!erro) return;
    ultimoErro = erro;
  }
  throw new Error(ultimoErro || "A busca não respondeu.");
}

/** Cadastros dos contatos de teste (casados pelos 8 últimos dígitos). */
async function contatosDoTeste(admin: Db, c: Contexto): Promise<Linha[]> {
  const achados: Linha[] = [];
  for (const numero of c.config.somente_numeros ?? []) {
    const fim = numero.replace(/\D/g, "").slice(-8);
    if (fim.length < 8) continue;
    const { data, error } = await admin
      .from("leads")
      .select(
        "id,business_name,whatsapp,phone,whatsapp_opt_in,whatsapp_opt_in_at,whatsapp_consent_source,whatsapp_consent_purpose,whatsapp_opt_out",
      )
      .eq("org_id", c.orgId)
      .or(`whatsapp.like.%${fim},phone.like.%${fim}`);
    falha(error, "contato de teste");
    achados.push(...((data ?? []) as Linha[]));
  }
  return achados;
}

/** Texto exato do primeiro envio: a simulação e o disparo usam esta mesma função. */
function textoDoEnvio(c: Contexto, servico: Servico, empresa: string, cidade: string): string {
  return mensagemPara(c.regras.mensagem, {
    empresa,
    cidade,
    servico: servico.nome,
    agente: String(c.agente?.campos?.nomeAgente ?? ""),
    minhaEmpresa: c.empresa,
  });
}

function ehContatoDeTeste(c: Contexto, lead: Linha): boolean {
  const finais = (c.config.somente_numeros ?? []).map((n) => n.replace(/\D/g, "").slice(-8));
  return [lead.whatsapp, lead.phone].some((n) => {
    const fim = String(n ?? "")
      .replace(/\D/g, "")
      .slice(-8);
    return fim.length === 8 && finais.includes(fim);
  });
}

/** Captado = entrou na base naquele dia e não é contato de teste (cadastrado à mão). */
function foiCaptado(c: Contexto, lead: Linha, data: string): boolean {
  return !ehContatoDeTeste(c, lead) && dataBrasilia(new Date(lead.created_at)) === data;
}

// ---------------------------------------------------------------------------
// Simulação: não envia e não grava lead. Só a busca gratuita em modo de contagem.
// ---------------------------------------------------------------------------
async function simular(admin: Db, c: Contexto, actor: string) {
  const dias = c.semana.filter(diaCompleto);
  const incompletos = c.semana.filter((d) => !diaCompleto(d) && (d.nicho || d.cidade));
  const chips = await carregarChips(admin, c);
  const ritmo = ritmoDe(c);
  const hoje = dataBrasilia(new Date());

  const [{ count: descadastrados }, { data: membros }] = await Promise.all([
    admin
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("org_id", c.orgId)
      .eq("whatsapp_opt_out", true),
    admin.from("memberships").select("user_id,whatsapp_notificacao").eq("org_id", c.orgId),
  ]);
  const ids = (membros ?? []).map((m: { user_id: string }) => m.user_id);
  const { data: perfis } = await admin.from("profiles").select("id,full_name,email").in("id", ids);

  const buscas = new Map<string, Record<string, unknown>>();
  const resultado = [];
  const numerosTeste = c.config.somente_numeros ?? [];
  const contatosTeste = numerosTeste.length ? await contatosDoTeste(admin, c) : [];
  const autorizados = contatosTeste.filter((l) => !motivoFora(l, c.regras, numerosTeste));
  const saidas = contatosTeste.filter((l) => l.whatsapp_opt_out).length;
  for (const dia of numerosTeste.length ? [] : dias) {
    const chave = `${dia.nicho}|${dia.cidade}|${dia.uf}|${dia.bairro ?? ""}|${dia.quantidade}`;
    let contagem = buscas.get(chave);
    if (!contagem) {
      contagem = {};
      try {
        await chamarBusca(c, actor, dia, dia.quantidade, true, async (e) => {
          if (e.type === "simulacao") contagem = e;
        });
      } catch (error) {
        contagem = { erro: error instanceof Error ? error.message : "busca indisponível" };
      }
      buscas.set(chave, contagem!);
    }
    const servico = c.servicos.get(dia.servicoId!)!;
    const novos = Math.min(Number(contagem!.novos ?? 0), dia.quantidade);
    const comContato = Math.min(Number(contagem!.comContato ?? 0), novos);
    const quantos = comContato;
    const plano = planejarEnvios(
      quantos,
      chips.map((x) => ({ ...x, enviadosHoje: 0 })),
      instanteBrasilia(hoje, dia.janelaInicio),
      instanteBrasilia(hoje, dia.janelaFim),
      ritmo,
      `${hoje}:${dia.diaSemana}`,
    );
    const vendedor = (membros ?? []).find((m: { user_id: string }) => m.user_id === dia.vendedorId);
    const perfil = (perfis ?? []).find((p: { id: string }) => p.id === dia.vendedorId);
    resultado.push({
      dia: NOME_DIA_SEMANA[dia.diaSemana],
      pausado: dia.pausado,
      nicho: dia.nicho,
      cidade: dia.cidade,
      servico: servico.nome,
      pedido: dia.quantidade,
      encontrados: Number(contagem!.encontrados ?? 0),
      jaNaBase: Number(contagem!.jaConhecidos ?? 0),
      novos,
      comContato,
      erro: (contagem!.erro as string) ?? null,
      janela: `${dia.janelaInicio} às ${dia.janelaFim}`,
      mensagem: textoDoEnvio(c, servico, "Empresa Exemplo", dia.cidade),
      abordagensNoDia: plano.envios.length,
      ficaParaDepois: plano.sobra,
      porChip: plano.porChip,
      primeiroEnvio: plano.envios[0] ? horaBrasilia(new Date(plano.envios[0].em)) : null,
      ultimoEnvio: plano.envios.length
        ? horaBrasilia(new Date(plano.envios[plano.envios.length - 1].em))
        : null,
      vendedor: perfil?.full_name || perfil?.email || null,
      vendedorTemAlerta: Boolean(vendedor?.whatsapp_notificacao),
    });
  }

  // Modo de teste: nenhuma busca, nenhum número de produção. Sai na hora, dentro da janela.
  for (const dia of numerosTeste.length ? dias : []) {
    const servico = c.servicos.get(dia.servicoId!)!;
    const vendedor = (membros ?? []).find((m: { user_id: string }) => m.user_id === dia.vendedorId);
    const perfil = (perfis ?? []).find((p: { id: string }) => p.id === dia.vendedorId);
    resultado.push({
      dia: NOME_DIA_SEMANA[dia.diaSemana],
      pausado: dia.pausado,
      nicho: dia.nicho,
      cidade: dia.cidade,
      servico: servico.nome,
      pedido: numerosTeste.length,
      encontrados: contatosTeste.length,
      jaNaBase: contatosTeste.length,
      novos: 0,
      comContato: autorizados.length,
      erro: null,
      janela: `${dia.janelaInicio} às ${dia.janelaFim}`,
      mensagem: textoDoEnvio(
        c,
        servico,
        String(autorizados[0]?.business_name ?? "Contato de teste"),
        dia.cidade,
      ),
      abordagensNoDia: autorizados.length,
      ficaParaDepois: 0,
      porChip: {},
      primeiroEnvio: null,
      ultimoEnvio: null,
      vendedor: perfil?.full_name || perfil?.email || null,
      vendedorTemAlerta: Boolean(vendedor?.whatsapp_notificacao),
    });
  }

  const avisos: string[] = [];
  if (numerosTeste.length && !autorizados.length)
    avisos.push(
      saidas
        ? "O contato de teste está descadastrado: reative a autorização na ficha do lead."
        : "O contato de teste não tem cadastro com autorização de WhatsApp: nada será enviado.",
    );
  if (!dias.length) avisos.push("Nenhum dia completo em Minha semana.");
  for (const d of incompletos)
    avisos.push(`${NOME_DIA_SEMANA[d.diaSemana]} está incompleto: ${erroNoDia(d)}`);
  if (!chips.length) avisos.push("Nenhum número de disparo conectado.");
  else if (!chips.some((x) => x.saudavel)) avisos.push("Nenhum número está saudável agora.");
  if (!c.agente) avisos.push("Escolha o agente que vai responder.");
  if (!c.config.fluxo_id) avisos.push("Escolha o fluxo no Canvas.");
  const erroMensagem = erroNasMensagens(c.regras);
  if (erroMensagem) avisos.push(erroMensagem);
  for (const r of resultado) {
    if (r.erro) avisos.push(`${r.dia}: ${r.erro}`);
    if (r.ficaParaDepois > 0)
      avisos.push(
        `${r.dia}: ${r.ficaParaDepois} não cabem no ritmo seguro e passam para o dia seguinte. Reduza a quantidade, espalhe na semana ou adicione um número.`,
      );
  }
  const podeAtivar = Boolean(
    dias.length && chips.some((x) => x.saudavel) && c.agente && c.config.fluxo_id && !erroMensagem,
  );
  if (podeAtivar) {
    const { error } = await admin
      .from("prospeccao_config")
      .update({
        simulacao_assinatura: assinaturaAtual(c),
        simulacao_em: new Date().toISOString(),
      })
      .eq("org_id", c.orgId);
    falha(error, "simulação");
  }
  return {
    dias: resultado,
    avisos,
    podeAtivar,
    descadastrados: numerosTeste.length ? saidas : (descadastrados ?? 0),
    chips: chips.map((x) => ({
      id: x.id,
      nome: x.nome,
      final: x.numero.slice(-4),
      saudavel: x.saudavel,
    })),
    agente: c.agente ? { nome: c.agente.nome, versao: c.agente.versao } : null,
    modoTeste: (c.config.somente_numeros ?? []).map((n) => n.replace(/\D/g, "").slice(-4)),
    ritmo: {
      nome: ritmo.nome,
      intervaloMin: Math.round(ritmo.intervaloMinS / 60),
      intervaloMax: Math.round(ritmo.intervaloMaxS / 60),
      tetoChip: ritmo.tetoChip,
      inicialChip: ritmo.inicialChip,
    },
  };
}

// ---------------------------------------------------------------------------
// Execução do dia
// ---------------------------------------------------------------------------
type Execucao = {
  id: string;
  data: string;
  nicho: string;
  cidade: string;
  uf: string;
  servico_id: string;
  vendedor_id: string | null;
  list_id: string | null;
  campanha_id: string | null;
  status: string;
  contagens: Record<string, number>;
  updated_at: string;
};

async function atualizarExecucao(admin: Db, id: string, patch: Record<string, unknown>) {
  const { error } = await admin
    .from("prospeccao_execucoes")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  falha(error, "execução");
}

/** Nó Buscar + Criar lista: cada lead entra na lista assim que chega, então uma queda no meio
 *  não perde nem repete ninguém. */
async function buscarELista(admin: Db, c: Contexto, dia: DiaPlano, exec: Execucao, actor: string) {
  const servico = c.servicos.get(dia.servicoId!)!;
  let listId = exec.list_id;
  if (!listId) {
    const [ano, mes, d] = exec.data.split("-");
    const { data, error } = await admin
      .from("lead_lists")
      .insert({
        user_id: actor,
        org_id: c.orgId,
        name: `Prospecção ${d}/${mes}/${ano} · ${dia.nicho} · ${servico.nome}`.slice(0, 160),
        niche: dia.nicho,
        city: dia.cidade,
        uf: dia.uf || null,
        fonte: "google_maps",
      })
      .select("id")
      .single();
    falha(error, "lista do dia");
    listId = data.id as string;
    await atualizarExecucao(admin, exec.id, { list_id: listId });
    exec.list_id = listId;
  }
  const { count: jaNaLista } = await admin
    .from("leads")
    .select("id", { count: "exact", head: true })
    .eq("org_id", c.orgId)
    .eq("list_id", listId);
  let naLista = jaNaLista ?? 0;
  const faltam = dia.quantidade - naLista;
  if (faltam > 0 && !c.config.somente_numeros?.length) {
    await chamarBusca(c, actor, dia, faltam, false, async (evento) => {
      if (evento.type !== "lead") return;
      const lead = evento.lead as { id: string };
      const { error } = await admin
        .from("leads")
        .update({ list_id: listId })
        .eq("id", lead.id)
        .eq("org_id", c.orgId);
      falha(error, "lead na lista");
      naLista++;
    });
  }
  // Modo de teste: os contatos informados entram na lista do dia.
  for (const numero of c.config.somente_numeros ?? []) {
    const fim = numero.replace(/\D/g, "").slice(-8);
    if (fim.length < 8) continue;
    await admin
      .from("leads")
      .update({ list_id: listId })
      .eq("org_id", c.orgId)
      // quem se descadastrou não volta para a lista de prospecção
      .not("whatsapp_opt_out", "is", true)
      .or(`whatsapp.like.%${fim},phone.like.%${fim}`);
  }
  const { data: linhas, error: erroLista } = await admin
    .from("leads")
    .select("id,whatsapp,phone,created_at")
    .eq("org_id", c.orgId)
    .eq("list_id", listId)
    .limit(1000);
  falha(erroLista, "lista do dia");
  const captados = ((linhas ?? []) as Linha[]).filter((l) => foiCaptado(c, l, exec.data)).length;
  await admin
    .from("lead_lists")
    .update({ total_leads: (linhas ?? []).length })
    .eq("id", listId);
  exec.contagens = { ...exec.contagens, captados };
  const status = naLista || c.config.somente_numeros?.length ? "lista_criada" : "sem_resultado";
  await atualizarExecucao(admin, exec.id, { status, contagens: exec.contagens, erro: null });
  exec.status = status;
  await registrar(
    admin,
    c.orgId,
    "buscar",
    c.config.somente_numeros?.length
      ? "modo de teste: nenhuma busca foi feita"
      : `${captados} contatos captados`,
    { execucao_id: exec.id },
  );
}

function promptDaCampanha(c: Contexto, servico: Servico): string {
  return [
    descricaoDoServico(servico),
    !c.regras.qualificarAtivo
      ? "Este fluxo não tem etapa de qualificação: não faça perguntas de qualificação."
      : c.regras.perguntas.length
        ? `Perguntas de qualificação desta prospecção (uma por vez, no máximo 3): ${c.regras.perguntas.join("; ")}.`
        : null,
    !c.regras.agendarAtivo
      ? "Este fluxo não agenda: não ofereça nem confirme horários; quem combina é o vendedor."
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Planeja a partir de agora; o que não cabe na janela vai para os dias seguintes. */
function planejarComSobra(
  total: number,
  chips: ChipPlano[],
  dia: DiaPlano,
  ritmo: Ritmo,
  agora: number,
) {
  const envios: { chipId: string; em: number }[] = [];
  let data = dataBrasilia(new Date(agora));
  let doDia = chips;
  for (let i = 0; i < 15 && envios.length < total; i++) {
    const inicio = Math.max(agora, instanteBrasilia(data, dia.janelaInicio));
    const fimDeSemana = [0, 6].includes(diaDaSemana(data));
    if (i === 0 || !fimDeSemana) {
      const plano = planejarEnvios(
        total - envios.length,
        doDia,
        inicio,
        instanteBrasilia(data, dia.janelaFim),
        ritmo,
        data,
      );
      envios.push(...plano.envios);
    }
    data = dataBrasilia(new Date(instanteBrasilia(data, "12:00") + 86400_000));
    doDia = chips.map((x) => ({
      ...x,
      enviadosHoje: 0,
      diasComHistorico: x.diasComHistorico + i + 1,
    }));
  }
  return envios;
}

/** Nó Abordar: a campanha do dia é uma campanha comum, preparada e liberada pelas mesmas funções. */
async function abordar(admin: Db, c: Contexto, dia: DiaPlano, exec: Execucao, actor: string) {
  // Modo de teste: vale a semana como está agora (a mesma que a simulação mostrou), não a
  // fotografia guardada na primeira rodada do dia.
  const teste = Boolean(c.config.somente_numeros?.length);
  const servico =
    c.servicos.get(teste ? dia.servicoId! : exec.servico_id) ?? c.servicos.get(dia.servicoId!)!;
  const cidade = teste ? dia.cidade : exec.cidade;
  const { data: leads, error } = await admin
    .from("leads")
    .select(
      "id,business_name,whatsapp,phone,website,instagram_url,rating,whatsapp_opt_in,whatsapp_opt_in_at,whatsapp_consent_source,whatsapp_consent_purpose,whatsapp_opt_out,last_contacted_at",
    )
    .eq("org_id", c.orgId)
    .eq("list_id", exec.list_id);
  falha(error, "lista do dia");

  let campanhaId = exec.campanha_id;
  const jaNaFila = new Set<string>();
  if (campanhaId) {
    const { data } = await admin
      .from("wa_envios")
      .select("lead_id")
      .eq("org_id", c.orgId)
      .eq("campanha_id", campanhaId);
    for (const e of data ?? []) jaNaFila.add(e.lead_id);
  }
  const fora: Record<string, number> = {};
  const aptos = [];
  for (const l of leads ?? []) {
    if (jaNaFila.has(l.id)) continue;
    const motivo = motivoFora(l, c.regras, c.config.somente_numeros ?? []);
    if (motivo) fora[motivo] = (fora[motivo] ?? 0) + 1;
    else aptos.push(l);
  }
  aptos.sort((a, b) => pontosPorServico(b, servico.ehSite) - pontosPorServico(a, servico.ehSite));
  exec.contagens = {
    ...exec.contagens,
    aguardando_autorizacao: fora.sem_autorizacao ?? 0,
    descadastrados: fora.descadastrado ?? 0,
    fora_do_filtro: fora.fora_do_filtro ?? 0,
    ja_abordados: fora.ja_abordado ?? 0,
    na_fila: jaNaFila.size,
  };
  if (!aptos.length) {
    await atualizarExecucao(admin, exec.id, {
      contagens: exec.contagens,
      status: jaNaFila.size
        ? exec.status
        : fora.sem_autorizacao
          ? "aguardando_autorizacao"
          : "lista_criada",
    });
    return;
  }
  const chips = (await carregarChips(admin, c)).filter((x) => x.saudavel);
  if (!chips.length) return;
  const ritmo = ritmoDe(c);
  const idsAptos = aptos.map((l) => l.id);

  if (!campanhaId) {
    const { data, error: erroRascunho } = await admin.rpc("wa_create_campaign_draft", {
      p_org: c.orgId,
      p_actor: actor,
      p_list: exec.list_id,
      p_name: `Prospecção ${exec.data.split("-").reverse().join("/")} · ${exec.nicho}`,
      p_message: c.regras.mensagem,
      p_campaign_type: "prospeccao",
      p_scheduled_at: null,
      p_timezone: "America/Sao_Paulo",
    });
    falha(erroRascunho, "campanha do dia");
    const criada = Array.isArray(data) ? data[0] : data;
    campanhaId = criada.campaign_id as string;
    // Só entra na fila quem pode ser abordado.
    const excluidos: string[] = (leads ?? [])
      .map((l: { id: string }) => l.id)
      .filter((id: string) => !idsAptos.includes(id));
    if (excluidos.length) {
      await admin
        .from("campanha_leads")
        .delete()
        .eq("campanha_id", campanhaId)
        .eq("org_id", c.orgId)
        .in("lead_id", excluidos);
    }
  } else {
    const { error: erroInclusao } = await admin.from("campanha_leads").upsert(
      idsAptos.map((id) => ({
        campanha_id: campanhaId,
        lead_id: id,
        user_id: actor,
        org_id: c.orgId,
        estado: "pendente",
      })),
      { onConflict: "campanha_id,lead_id", ignoreDuplicates: true },
    );
    falha(erroInclusao, "inclusão na campanha");
    await admin
      .from("campanhas")
      .update({ status: "ativa" })
      .eq("id", campanhaId)
      .eq("org_id", c.orgId)
      .eq("status", "concluida");
  }

  // Modo de teste: só há contatos de teste na fila; sai na hora, sem o ritmo de produção.
  const { error: erroAjuste } = await admin
    .from("campanhas")
    .update({
      execucao_id: exec.id,
      ritmo: teste ? null : { ...ritmo, fimDeSemana: [0, 6].includes(dia.diaSemana) },
      ai_auto_reply: true,
      ai_prompt: promptDaCampanha(c, servico),
      ai_max_turns: c.regras.maxRespostas,
      ai_target_stage: "enriched",
      agente_conta_id: c.config.agente_conta_id,
      sdr_config: {
        notify_seller_id: teste ? dia.vendedorId : (exec.vendedor_id ?? dia.vendedorId),
        sdr_name: c.agente?.campos?.nomeAgente ?? "",
        company_offer: servico.nome,
        fluxo: { agendar: c.regras.agendarAtivo, aoInteresse: c.regras.aoInteresse },
      },
      allowed_instance_ids: chips.map((x) => x.id),
      send_window_start: dia.janelaInicio,
      send_window_end: dia.janelaFim,
      dispatch_interval_seconds: 1,
      daily_limit_per_chip: ritmo.tetoChip,
    })
    .eq("id", campanhaId)
    .eq("org_id", c.orgId);
  falha(erroAjuste, "configuração da campanha");
  await atualizarExecucao(admin, exec.id, { campanha_id: campanhaId });
  exec.campanha_id = campanhaId;

  const { error: erroFila } = await admin.rpc("wa_prepare_campaign", {
    p_org: c.orgId,
    p_campaign: campanhaId,
    p_actor: actor,
    p_scheduled_at: null,
    p_timezone: "America/Sao_Paulo",
    p_purpose: `Apresentar ${servico.nome}`,
  });
  falha(erroFila, "preparação da fila");

  const { data: fila } = await admin
    .from("wa_envios")
    .select("id,lead_id")
    .eq("org_id", c.orgId)
    .eq("campanha_id", campanhaId)
    .in("status", ["queued", "scheduled"])
    .in("lead_id", idsAptos);
  const porLead = new Map(
    (fila ?? []).map((e: { lead_id: string; id: string }) => [e.lead_id, e.id]),
  );
  const naOrdem = aptos.filter((l) => porLead.has(l.id));
  const plano = planejarComSobra(naOrdem.length, chips, dia, ritmo, Date.now());
  for (let i = 0; i < naOrdem.length; i++) {
    const lead = naOrdem[i];
    const envio = plano[i];
    const quando = new Date(
      teste ? Date.now() : (envio?.em ?? Date.now() + 86400_000),
    ).toISOString();
    const { error: erroEnvio } = await admin
      .from("wa_envios")
      .update({
        status: "queued",
        next_attempt_at: quando,
        scheduled_at: quando,
        ...(envio ? { instancia_id: envio.chipId } : {}),
        mensagem: textoDoEnvio(c, servico, lead.business_name ?? "", cidade),
      })
      .eq("id", porLead.get(lead.id))
      .eq("org_id", c.orgId);
    falha(erroEnvio, "agenda do envio");
    await registrar(admin, c.orgId, "abordar", "na fila", {
      execucao_id: exec.id,
      lead_id: lead.id,
      detalhes: {
        chip: envio?.chipId ?? null,
        quando,
        agente: c.agente?.nome ?? null,
        agente_versao: c.agente?.versao ?? null,
        fluxo_versao: c.fluxoVersao,
      },
    });
  }
  const { error: erroLiberar } = await admin.rpc("wa_control_campaign", {
    p_org: c.orgId,
    p_campaign: campanhaId,
    p_actor: actor,
    p_action: "release_dispatch",
    p_reason: "Prospecção ativada pelo usuário após simulação conferida",
  });
  falha(erroLiberar, "liberação do disparo");
  exec.contagens = { ...exec.contagens, na_fila: jaNaFila.size + naOrdem.length };
  exec.status = "disparando";
  await atualizarExecucao(admin, exec.id, { status: "disparando", contagens: exec.contagens });
}

async function hashDe(texto: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Ativação em modo de teste: nova rodada no mesmo dia e disparo imediato, sem esperar o relógio.
 * Marcar "buscando" antes impede o tick do cron de rodar a mesma execução ao mesmo tempo.
 */
async function dispararTeste(admin: Db, orgId: string): Promise<void> {
  const hoje = dataBrasilia(new Date());
  const { error } = await admin
    .from("prospeccao_execucoes")
    .update({ status: "buscando", campanha_id: null, updated_at: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("data", hoje);
  falha(error, "nova rodada de teste");
  const r = await tickDaConta(admin, orgId, true);
  console.log(JSON.stringify({ event: "prospeccao_teste", resultado: r }));
  await fetch(`${URL_SB()}/functions/v1/wa-send-worker`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${Deno.env.get("SUPABASE_ANON_KEY")}`,
      "x-cron-secret": Deno.env.get("CRON_SECRET") ?? "",
    },
    body: "{}",
  });
}

/** Nós Follow-up e Recuperação: só quem nunca respondeu; a primeira resposta encerra. */
async function retomar(admin: Db, c: Contexto, dia: DiaPlano) {
  const r = c.regras;
  if (!r.followupAtivo && !r.recuperacaoAtiva) return;
  const { data: execs } = await admin
    .from("prospeccao_execucoes")
    .select("id,campanha_id,cidade,servico_id")
    .eq("org_id", c.orgId)
    .not("campanha_id", "is", null)
    .gte("created_at", new Date(Date.now() - 100 * 86400_000).toISOString());
  if (!execs?.length) return;
  const limiteAntigo = new Date(Date.now() - r.followupIntervaloDias * 86400_000).toISOString();
  const { data: enviados } = await admin
    .from("wa_envios")
    .select(
      "id,user_id,lead_id,instancia_id,campanha_id,campanha_lead_id,recipient,stage,accepted_at,consent_source,consented_at,communication_purpose,status",
    )
    .eq("org_id", c.orgId)
    .in(
      "campanha_id",
      execs.map((e: { campanha_id: string }) => e.campanha_id),
    )
    .limit(5000);
  const porLead = new Map<string, Record<string, string>[]>();
  for (const e of enviados ?? []) porLead.set(e.lead_id, [...(porLead.get(e.lead_id) ?? []), e]);

  const chips = await carregarChips(admin, c);
  let feitos = 0;
  const agora = Date.now();
  for (const [leadId, historico] of porLead) {
    if (feitos >= 20) break;
    const inicial = historico.find((e) => e.stage === "initial" && ENVIADOS.includes(e.status));
    if (!inicial?.accepted_at || inicial.accepted_at > limiteAntigo) continue;
    // um envio ainda na fila (ou com erro) segura a próxima retomada
    if (historico.some((e) => !ENVIADOS.includes(e.status))) continue;
    const tentativas = historico.filter((e) => e.stage.startsWith("follow_up")).length;
    const ultima = historico
      .map((e) => e.accepted_at ?? "")
      .sort()
      .pop()!;
    let estagio = "";
    let modelo = "";
    if (r.followupAtivo && tentativas < r.followupTentativas && ultima <= limiteAntigo) {
      estagio = `follow_up_${tentativas + 1}`;
      modelo = r.followupMensagem;
    } else if (
      r.recuperacaoAtiva &&
      !historico.some((e) => e.stage === "recuperacao") &&
      agora - Date.parse(inicial.accepted_at) >= r.recuperacaoDias * 86400_000
    ) {
      estagio = "recuperacao";
      modelo = r.recuperacaoMensagem;
    } else continue;

    const [{ data: lead }, { count: respostas }] = await Promise.all([
      admin
        .from("leads")
        .select("business_name,whatsapp_opt_out")
        .eq("id", leadId)
        .eq("org_id", c.orgId)
        .maybeSingle(),
      admin
        .from("wa_mensagens")
        .select("id", { count: "exact", head: true })
        .eq("org_id", c.orgId)
        .eq("lead_id", leadId)
        .eq("direcao", "in"),
    ]);
    if (!lead || lead.whatsapp_opt_out || respostas) continue;
    const exec = execs.find((e: { campanha_id: string }) => e.campanha_id === inicial.campanha_id);
    const servico = c.servicos.get(exec.servico_id);
    if (!servico) continue;
    const plano = planejarComSobra(
      feitos + 1,
      chips.filter((x) => x.saudavel),
      dia,
      ritmoDe(c),
      agora,
    );
    const quando = new Date(plano[feitos]?.em ?? agora + 86400_000).toISOString();
    const { error } = await admin.from("wa_envios").insert({
      user_id: inicial.user_id,
      org_id: c.orgId,
      lead_id: leadId,
      instancia_id: inicial.instancia_id,
      campanha_id: inicial.campanha_id,
      campanha_lead_id: inicial.campanha_lead_id,
      variacao_id: "snapshot-v1",
      mensagem: mensagemPara(modelo, {
        empresa: lead.business_name ?? "",
        cidade: exec.cidade,
        servico: servico.nome,
        agente: String(c.agente?.campos?.nomeAgente ?? ""),
        minhaEmpresa: c.empresa,
      }),
      recipient: inicial.recipient,
      status: "queued",
      stage: estagio,
      idempotency_key: await hashDe(`${c.orgId}|${inicial.campanha_id}|${leadId}|${estagio}`),
      scheduled_at: quando,
      next_attempt_at: quando,
      enviado_em: quando,
      max_attempts: 3,
      consent_source: inicial.consent_source,
      consented_at: inicial.consented_at,
      communication_purpose: inicial.communication_purpose,
    });
    if (error) {
      if (error.code !== "23505") console.error("prospeccao retomada", error.code);
      continue;
    }
    await admin
      .from("campanhas")
      .update({ status: "ativa" })
      .eq("id", inicial.campanha_id)
      .eq("org_id", c.orgId)
      .eq("status", "concluida");
    await registrar(
      admin,
      c.orgId,
      estagio === "recuperacao" ? "recuperacao" : "followup",
      "na fila",
      {
        execucao_id: exec.id,
        lead_id: leadId,
        detalhes: { estagio, quando },
      },
    );
    feitos++;
  }
}

async function controlarCampanhas(
  admin: Db,
  c: Contexto,
  actor: string,
  acao: "pause" | "resume",
  data?: string,
) {
  let consulta = admin
    .from("prospeccao_execucoes")
    .select("campanha_id")
    .eq("org_id", c.orgId)
    .not("campanha_id", "is", null);
  if (data) consulta = consulta.eq("data", data);
  const { data: execs } = await consulta;
  for (const e of execs ?? []) {
    const { error } = await admin.rpc("wa_control_campaign", {
      p_org: c.orgId,
      p_campaign: e.campanha_id,
      p_actor: actor,
      p_action: acao,
      p_reason: "Prospecção",
    });
    // campanha já encerrada ou já no estado pedido não é erro
    if (error && !/cannot be paused|is not paused/.test(error.message)) {
      console.error("prospeccao controle", error.message);
    }
  }
}

async function sinaisDeRisco(admin: Db, c: Contexto, chips: Chip[]) {
  const inicio = new Date(instanteBrasilia(dataBrasilia(new Date()), "00:00")).toISOString();
  const { data: execs } = await admin
    .from("prospeccao_execucoes")
    .select("campanha_id")
    .eq("org_id", c.orgId)
    .not("campanha_id", "is", null);
  const ids = (execs ?? []).map((e: { campanha_id: string }) => e.campanha_id);
  if (!ids.length) return null;
  const [{ data: envios }, { data: campanhas }, { data: notas }] = await Promise.all([
    admin
      .from("wa_envios")
      .select("status,accepted_at,processed_at")
      .eq("org_id", c.orgId)
      .in("campanha_id", ids)
      .gte("processed_at", inicio),
    admin
      .from("campanhas")
      .select("auto_paused_reason")
      .in("id", ids)
      .eq("status", "pausada")
      .not("auto_paused_reason", "is", null)
      .limit(1),
    admin
      .from("wa_conversa_notas")
      .select("body")
      .eq("org_id", c.orgId)
      .gte("created_at", inicio)
      .like("body", "[Alerta ao vendedor]%"),
  ]);
  const maduro = new Date(Date.now() - 30 * 60_000).toISOString();
  const lista = (envios ?? []) as { status: string; accepted_at: string | null }[];
  const aceitos = lista.filter((e) => e.accepted_at && e.accepted_at < maduro);
  return motivoDoFreio({
    tentativasHoje: lista.length,
    errosHoje: lista.filter((e) => e.status === "failed" || e.status === "uncertain").length,
    aceitosMaduros: aceitos.length,
    entreguesMaduros: aceitos.filter((e) => e.status === "delivered" || e.status === "read").length,
    descadastrosHoje: (notas ?? []).filter((n: { body: string }) =>
      n.body.includes("] descadastrou"),
    ).length,
    recusasHoje: (notas ?? []).filter((n: { body: string }) => n.body.includes("] recusou")).length,
    campanhaAutoPausada: campanhas?.[0]?.auto_paused_reason ?? null,
    chipsSaudaveis: chips.filter((x) => x.saudavel).length,
  });
}

async function tickDaConta(admin: Db, orgId: string, forcar = false): Promise<string> {
  const c = await carregarContexto(admin, orgId);
  if (!c || !c.config.ativa || c.config.pausada || !c.config.ativada_por) return "parada";
  const actor = c.config.ativada_por;
  const agora = new Date();
  const hoje = dataBrasilia(agora);
  const dia = c.semana.find((d) => d.diaSemana === diaDaSemana(hoje));
  if (!dia || dia.pausado || !diaCompleto(dia) || !c.servicos.get(dia.servicoId!)) return "sem_dia";
  const hora = horaBrasilia(agora);
  if (hora < dia.janelaInicio || hora > dia.janelaFim) return "fora_da_janela";

  const chips = await carregarChips(admin, c);
  const freio = await sinaisDeRisco(admin, c, chips);
  if (freio) {
    await admin
      .from("prospeccao_config")
      .update({ pausada: true, pausa_motivo: freio, exige_conferencia: true })
      .eq("org_id", orgId);
    await controlarCampanhas(admin, c, actor, "pause");
    await registrar(admin, orgId, "freio", freio);
    return "freada";
  }
  if (assinaturaAtual(c) !== c.config.simulacao_assinatura) {
    await admin
      .from("prospeccao_config")
      .update({
        pausada: true,
        pausa_motivo: "A semana mudou depois da simulação. Simule de novo antes de enviar.",
      })
      .eq("org_id", orgId);
    await controlarCampanhas(admin, c, actor, "pause");
    await registrar(admin, orgId, "agenda", "aguardando nova simulação");
    return "simular_de_novo";
  }

  let { data: exec } = await admin
    .from("prospeccao_execucoes")
    .select("*")
    .eq("org_id", orgId)
    .eq("data", hoje)
    .maybeSingle();
  if (!exec) {
    const { data, error } = await admin
      .from("prospeccao_execucoes")
      .insert({
        org_id: orgId,
        data: hoje,
        nicho: dia.nicho,
        cidade: dia.cidade,
        uf: dia.uf,
        servico_id: dia.servicoId,
        vendedor_id: dia.vendedorId,
        fluxo_id: c.config.fluxo_id,
        fluxo_versao: c.fluxoVersao,
      })
      .select("*")
      .single();
    // outro tick criou primeiro: ele cuida
    if (error) return error.code === "23505" ? "em_andamento" : `erro: ${error.message}`;
    exec = data;
  } else if (exec.status === "buscando" || exec.status === "erro") {
    // retoma busca interrompida depois de 10 minutos, sem repetir quem já entrou na lista
    if (!forcar && Date.now() - Date.parse(exec.updated_at) < 10 * 60_000) return "em_andamento";
    await atualizarExecucao(admin, exec.id, { status: "buscando", erro: null });
    exec.status = "buscando";
  }

  try {
    if (exec.status === "buscando") await buscarELista(admin, c, dia, exec, actor);
    if (["lista_criada", "aguardando_autorizacao", "disparando"].includes(exec.status)) {
      await abordar(admin, c, dia, exec, actor);
    }
    await retomar(admin, c, dia);
    await sincronizarEstados(admin, c).catch((e) => console.error("prospeccao estados", String(e)));
    if (exec.campanha_id) {
      const { count } = await admin
        .from("wa_envios")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId)
        .eq("campanha_id", exec.campanha_id)
        .in("status", ["queued", "scheduled", "processing"]);
      if (!count) await atualizarExecucao(admin, exec.id, { status: "concluida" });
      else if (exec.status !== "disparando")
        await atualizarExecucao(admin, exec.id, { status: "disparando" });
    }
    return "ok";
  } catch (error) {
    const msg = error instanceof Error ? error.message : "falha";
    await atualizarExecucao(admin, exec.id, {
      ...(exec.status === "buscando" ? { status: "erro" } : {}),
      erro: msg.slice(0, 500),
    });
    await registrar(admin, orgId, "orquestrador", "erro", { execucao_id: exec.id, erro: msg });
    return `erro: ${msg}`;
  }
}

// ---------------------------------------------------------------------------
// Estado de cada lead da prospecção (e do receptivo), com histórico das mudanças.
// ---------------------------------------------------------------------------
function contextoVazio(orgId: string): Contexto {
  return {
    orgId,
    config: { somente_numeros: [] } as unknown as Config,
    semana: [],
    servicos: new Map(),
    regras: regrasDoFluxo(null),
    fluxoVersao: null,
    agente: null,
    empresa: "",
  };
}

// Linhas do banco sem tipo gerado.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Linha = Record<string, any>;

async function emBlocos<T>(ids: string[], buscar: (bloco: string[]) => Promise<T[]>): Promise<T[]> {
  const tudo: T[] = [];
  for (let i = 0; i < ids.length; i += 150) tudo.push(...(await buscar(ids.slice(i, i + 150))));
  return tudo;
}

async function sincronizarEstados(admin: Db, c: Contexto) {
  const { data: execs, error } = await admin
    .from("prospeccao_execucoes")
    .select("data,nicho,cidade,servico_id,vendedor_id,list_id,campanha_id")
    .eq("org_id", c.orgId)
    .order("data", { ascending: false })
    .limit(60);
  falha(error, "execuções");
  const porLista = new Map<string, Record<string, string>>(
    (execs ?? [])
      .filter((e: { list_id: string | null }) => e.list_id)
      .map((e: Record<string, string>) => [e.list_id, e]),
  );
  const campanhas = (execs ?? [])
    .map((e: { campanha_id: string }) => e.campanha_id)
    .filter(Boolean);

  const colunas =
    "id,list_id,business_name,city,category,status,whatsapp,phone,website,instagram_url,rating,origem_estrategia,created_at,last_contacted_at,whatsapp_opt_in,whatsapp_opt_in_at,whatsapp_consent_source,whatsapp_consent_purpose,whatsapp_opt_out";
  const doFluxo = await emBlocos([...porLista.keys()], async (bloco) => {
    const { data } = await admin
      .from("leads")
      .select(colunas)
      .eq("org_id", c.orgId)
      .in("list_id", bloco)
      .limit(1000);
    return (data ?? []) as Linha[];
  });
  const { data: receptivos } = await admin
    .from("leads")
    .select(colunas)
    .eq("org_id", c.orgId)
    .eq("origem_estrategia", "receptivo")
    .order("created_at", { ascending: false })
    .limit(200);
  const leads = [
    ...new Map([...doFluxo, ...((receptivos ?? []) as Linha[])].map((l) => [l.id, l])).values(),
  ].slice(0, 2000);
  if (!leads.length) return [];
  const ids = leads.map((l) => l.id as string);

  const porLead = async (tabela: string, campos: string) =>
    await emBlocos(ids, async (bloco) => {
      const { data } = await admin
        .from(tabela)
        .select(campos)
        .eq("org_id", c.orgId)
        .in("lead_id", bloco)
        .limit(2000);
      return (data ?? []) as Linha[];
    });
  const [envios, mensagens, conversas, reunioes, historico, membros] = await Promise.all([
    porLead("wa_envios", "lead_id,campanha_id,status,stage,accepted_at"),
    porLead("wa_mensagens", "lead_id,direcao,criado_em"),
    porLead("wa_conversas", "lead_id,ai_turns_count,atendimento_humano_desde"),
    porLead("agenda_compromissos", "lead_id,status,fim"),
    emBlocos(ids, async (bloco) => {
      const { data } = await admin
        .from("prospeccao_lead_estados")
        .select("lead_id,estado,motivo,comandado_por,created_at")
        .eq("org_id", c.orgId)
        .in("lead_id", bloco)
        .order("id", { ascending: false })
        .limit(1000);
      return (data ?? []) as Linha[];
    }),
    admin.from("memberships").select("user_id").eq("org_id", c.orgId),
  ]);
  const { data: perfis } = await admin
    .from("profiles")
    .select("id,full_name,email")
    .in(
      "id",
      (membros.data ?? []).map((m: { user_id: string }) => m.user_id),
    );
  const nomeDe = new Map<string, string>(
    (perfis ?? []).map((p: Record<string, string>) => [p.id, p.full_name || p.email]),
  );

  const agrupados = (linhas: Linha[]) => {
    const m = new Map<string, Linha[]>();
    for (const l of linhas) m.set(l.lead_id, [...(m.get(l.lead_id) ?? []), l]);
    return m;
  };
  const eEnvios = agrupados(envios.filter((e) => campanhas.includes(e.campanha_id)));
  const eMsgs = agrupados(mensagens);
  const eConv = agrupados(conversas);
  const eReu = agrupados(reunioes);
  const eHist = agrupados(historico);
  const agora = new Date().toISOString();
  const novos: Record<string, unknown>[] = [];

  const saida = leads.map((l) => {
    const exec = porLista.get(l.list_id);
    const env = (eEnvios.get(l.id) ?? []).filter((e) => ENVIADOS.includes(e.status));
    const msgs = eMsgs.get(l.id) ?? [];
    const conv = eConv.get(l.id) ?? [];
    const respostas = msgs.filter((m) => m.direcao === "in").length;
    const reuniao = (eReu.get(l.id) ?? []).some((r) => r.status === "agendado" && r.fim > agora);
    const enviado = env.some((e) => e.stage === "initial");
    const motivoLead: MotivoForaDaAbordagem | null = motivoFora(
      l,
      c.regras,
      c.config.somente_numeros ?? [],
    );
    const e = estadoDoLead({
      optOut: l.whatsapp_opt_out === true,
      statusPipeline: l.status,
      jaContatadoAntes: Boolean(l.last_contacted_at),
      enviado,
      retomadas: env.filter((x) => x.stage !== "initial").length,
      respostas,
      respostasDaIa: conv.reduce((t, x) => t + Number(x.ai_turns_count ?? 0), 0),
      humanoNaConversa: conv.some((x) => x.atendimento_humano_desde),
      reuniaoFutura: reuniao,
      motivoFora: motivoLead,
    });
    const hist = eHist.get(l.id) ?? [];
    if (hist[0]?.estado !== e.estado) {
      novos.push({
        org_id: c.orgId,
        lead_id: l.id,
        estado: e.estado,
        motivo: e.motivo,
        comandado_por: e.comando,
      });
      hist.unshift({ ...e, comandado_por: e.comando, created_at: agora });
    }
    const inicial = env.find((x) => x.stage === "initial" && x.accepted_at);
    const servico = exec ? c.servicos.get(exec.servico_id) : undefined;
    return {
      lead: {
        id: l.id,
        empresa: l.business_name,
        cidade: l.city,
        origem: l.origem_estrategia === "receptivo" ? "Chamou primeiro" : "Google Maps",
        captadoEm: l.created_at,
        telefoneFinal: String(l.whatsapp ?? l.phone ?? "")
          .replace(/\D/g, "")
          .slice(-4),
        temNumero: Boolean(l.whatsapp ?? l.phone),
        autorizacao:
          l.whatsapp_opt_in && l.whatsapp_consent_source
            ? {
                origem: l.whatsapp_consent_source,
                finalidade: l.whatsapp_consent_purpose,
                em: l.whatsapp_opt_in_at,
              }
            : null,
        estado: e.estado,
        historico: hist.slice(0, 10).map((h) => ({
          estado: h.estado,
          motivo: h.motivo,
          comando: h.comandado_por,
          em: h.created_at,
        })),
      },
      relatorio: {
        nicho: exec?.nicho ?? l.category ?? "Receptivo",
        servico: servico?.nome ?? (exec ? "Serviço removido" : "Receptivo"),
        cidade: exec?.cidade ?? l.city ?? "",
        vendedor: exec?.vendedor_id ? (nomeDe.get(exec.vendedor_id) ?? "") : "Rodízio",
        data: exec?.data ?? dataBrasilia(new Date(l.created_at)),
        captado: foiCaptado(c, l, exec?.data ?? dataBrasilia(new Date(l.created_at))),
        abordado: enviado,
        respondeu: respondeuDepois(
          msgs.filter((m) => m.direcao === "in").map((m) => m.criado_em),
          inicial?.accepted_at ?? null,
        ),
        qualificado:
          e.estado === "qualificado" ||
          e.estado === "reuniao_marcada" ||
          e.estado === "em_negociacao",
        reuniao,
        descadastrou: l.whatsapp_opt_out === true,
        horaEnvio: inicial ? Number(horaBrasilia(new Date(inicial.accepted_at)).slice(0, 2)) : null,
      } satisfies LinhaRelatorio,
    };
  });
  if (novos.length) {
    const { error: erroHist } = await admin.from("prospeccao_lead_estados").insert(novos);
    falha(erroHist, "histórico de estados");
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Painel "Hoje" e saúde dos números
// ---------------------------------------------------------------------------
async function painel(admin: Db, orgId: string) {
  const agora = new Date();
  const hoje = dataBrasilia(agora);
  const inicio = new Date(instanteBrasilia(hoje, "00:00")).toISOString();
  const c = await carregarContexto(admin, orgId);
  const [
    { data: exec },
    { data: envios },
    { data: entradas },
    { count: reunioesHoje },
    { data: aguardando },
    { data: registros },
    { data: instancias },
    { data: notas },
    { data: membros },
  ] = await Promise.all([
    admin
      .from("prospeccao_execucoes")
      .select("*")
      .eq("org_id", orgId)
      .eq("data", hoje)
      .maybeSingle(),
    admin
      .from("wa_envios")
      .select("status,instancia_id,accepted_at,enviado_em,campanha_id")
      .eq("org_id", orgId)
      .gte("updated_at", inicio)
      .limit(5000),
    admin
      .from("wa_mensagens")
      .select("conversa_id,instancia_id,campanha_id")
      .eq("org_id", orgId)
      .eq("direcao", "in")
      .gte("criado_em", inicio)
      .limit(5000),
    admin
      .from("agenda_compromissos")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("status", "agendado")
      .gte("created_at", inicio),
    admin
      .from("wa_conversas")
      .select("id,contact_name,last_message_preview,last_message_at")
      .eq("org_id", orgId)
      .eq("ai_enabled", true)
      .eq("ai_paused", true)
      .eq("last_message_direction", "in")
      .not("lead_id", "is", null)
      .order("last_message_at", { ascending: false })
      .limit(10),
    admin
      .from("prospeccao_registros")
      .select("no,resultado,erro,created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(12),
    admin
      .from("wa_instancias")
      .select("id,numero,status,funcao,provider_status,operational_health,is_notification_chip")
      .eq("org_id", orgId)
      .is("deleted_at", null),
    admin
      .from("wa_conversa_notas")
      .select("body,conversa_id")
      .eq("org_id", orgId)
      .gte("created_at", inicio)
      .like("body", "[Alerta ao vendedor] descadastrou%"),
    admin
      .from("memberships")
      .select("user_id,whatsapp_notificacao,receber_alertas_wa")
      .eq("org_id", orgId),
  ]);

  // Abordados e responderam saem das mesmas linhas que Estado dos leads e Desempenho usam.
  const linhasHoje = c
    ? (await sincronizarEstados(admin, c)).map((l) => l.relatorio).filter((l) => l.data === hoje)
    : [];
  const doDia = (envios ?? []).filter(
    (e: { accepted_at: string | null }) => e.accepted_at && e.accepted_at >= inicio,
  );
  const saiu = (notas ?? []).map((n: { conversa_id: string }) => n.conversa_id);
  const { data: conversasSaida } = saiu.length
    ? await admin.from("wa_conversas").select("instancia_id").in("id", saiu)
    : { data: [] };

  const chips = c
    ? await carregarChips(admin, { ...c, config: { ...c.config, chip_ids: [] } })
    : [];
  const ritmo = c ? ritmoDe(c) : ritmoEfetivo("conservador");
  const saude = (instancias ?? []).map((i: Record<string, unknown>) => {
    const meus = (envios ?? []).filter((e: { instancia_id: string }) => e.instancia_id === i.id);
    const enviadosHoje = doDia.filter(
      (e: { instancia_id: string }) => e.instancia_id === i.id,
    ).length;
    const erros = meus.filter((e: { status: string }) =>
      ["failed", "uncertain"].includes(e.status),
    ).length;
    const paraParar = (conversasSaida ?? []).filter(
      (x: { instancia_id: string }) => x.instancia_id === i.id,
    ).length;
    const historico = chips.find((x) => x.id === i.id)?.diasComHistorico ?? 0;
    const naRotacao =
      i.funcao === "disparo" &&
      !i.is_notification_chip &&
      !ehChipDoTeste(String(i.numero ?? ""), c?.config.somente_numeros ?? []) &&
      (!c?.config.chip_ids?.length || c.config.chip_ids.includes(i.id as string));
    return {
      id: i.id,
      final: String(i.numero ?? "").slice(-4),
      estado: estadoDoChip({
        naRotacao,
        conectado: i.status === "conectado",
        saudavel: i.provider_status === "connected" && i.operational_health === "healthy",
        errosHoje: erros,
        descadastrosHoje: paraParar,
        diasComHistorico: historico,
        enviadosHoje,
        ritmo,
      }),
      abordagens: enviadosHoje,
      teto: Math.min(ritmo.tetoChip, ritmo.inicialChip + ritmo.passoDia * historico),
      entregues: doDia.filter(
        (e: { instancia_id: string; status: string }) =>
          e.instancia_id === i.id && ["delivered", "read"].includes(e.status),
      ).length,
      respostas: new Set(
        (entradas ?? [])
          .filter((m: { instancia_id: string }) => m.instancia_id === i.id)
          .map((m: { conversa_id: string }) => m.conversa_id),
      ).size,
      pedidosParaParar: paraParar,
      erros,
    };
  });

  let qualificados = 0;
  if (exec?.list_id) {
    const { count } = await admin
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("list_id", exec.list_id)
      .not("pipeline_em", "is", null)
      .neq("status", "lost");
    qualificados = count ?? 0;
  }

  return {
    data: hoje,
    config: c
      ? {
          ativa: c.config.ativa,
          pausada: c.config.pausada,
          motivo: c.config.pausa_motivo,
          exigeConferencia: c.config.exige_conferencia,
          modoTeste: (c.config.somente_numeros ?? []).map((n) => n.replace(/\D/g, "").slice(-4)),
        }
      : null,
    fontePaga: {
      ligada: c?.config.fonte_paga === true,
      tetoUsd: Number(c?.config.teto_usd_mes ?? 0),
    },
    receptivo: {
      ativo: c?.config.receptivo_ativo === true,
      agenteContaId: c?.config.receptivo_agente_id ?? null,
      numeros: c?.config.receptivo_numeros ?? [],
      regras: c?.config.receptivo_regras ?? {},
    },
    execucao: exec,
    numeros: {
      // mesma fonte de Estado dos leads e Desempenho
      captados: linhasHoje.filter((l) => l.captado).length,
      aguardandoAutorizacao: exec?.contagens?.aguardando_autorizacao ?? 0,
      naFila: (envios ?? []).filter((e: { status: string }) =>
        ["queued", "scheduled", "processing"].includes(e.status),
      ).length,
      abordados: linhasHoje.filter((l) => l.abordado).length,
      responderam: linhasHoje.filter((l) => l.abordado && l.respondeu).length,
      qualificados,
      reunioes: reunioesHoje ?? 0,
    },
    aguardandoVendedor: aguardando ?? [],
    registros: registros ?? [],
    chips: saude,
    alertas: (membros ?? [])
      .filter(
        (m: { whatsapp_notificacao: string | null; receber_alertas_wa: boolean | null }) =>
          m.whatsapp_notificacao && m.receber_alertas_wa !== false,
      )
      .map((m: { whatsapp_notificacao: string }) =>
        m.whatsapp_notificacao.replace(/\D/g, "").slice(-4),
      ),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405, req);
  const body = await req.json().catch(() => ({}));
  const acao = String(body.action ?? "");
  const admin = createClient(URL_SB(), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
  if (acao === "tick") {
    if (!cronSecret || req.headers.get("x-cron-secret") !== cronSecret) {
      return json({ error: "Não autorizado." }, 401, req);
    }
    const { data: ativas, error } = await admin
      .from("prospeccao_config")
      .select("org_id")
      .eq("ativa", true)
      .eq("pausada", false);
    if (error) return json({ error: "Falha ao ler as contas ativas." }, 503, req);
    const trabalho = (async () => {
      for (const conta of ativas ?? []) {
        const r = await tickDaConta(admin, conta.org_id).catch((e) => `erro: ${String(e)}`);
        console.log(JSON.stringify({ event: "prospeccao_tick", resultado: r }));
      }
    })();
    // a busca passa do tempo do cron: termina em segundo plano
    // deno-lint-ignore no-explicit-any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const runtime = (globalThis as any).EdgeRuntime;
    if (runtime?.waitUntil) runtime.waitUntil(trabalho);
    else await trabalho;
    return json({ ok: true, contas: (ativas ?? []).length }, 200, req);
  }

  const userClient = createClient(URL_SB(), Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  let auth;
  try {
    auth = await authorizeWhatsappRequest({
      admin,
      userClient,
      requestedOrgId: body.org_id,
      permission: ["painel", "leads", "relatorio"].includes(acao)
        ? "view_dashboard"
        : "manage_campaigns",
    });
  } catch (error) {
    const f = whatsappAuthorizationFailure(error);
    return json({ error: f.message }, f.status, req);
  }

  try {
    if (acao === "painel") {
      const dados = await painel(admin, auth.orgId);
      return json({ ...dados, podeLigarFontePaga: auth.isSuperAdmin }, 200, req);
    }

    if (acao === "leads" || acao === "relatorio") {
      const c = await carregarContexto(admin, auth.orgId);
      const contexto = c ?? contextoVazio(auth.orgId);
      const linhas = await sincronizarEstados(admin, contexto);
      if (acao === "leads") {
        const hoje = dataBrasilia(new Date());
        const captadosHoje = linhas.filter(
          (l) => l.relatorio.data === hoje && l.relatorio.captado,
        ).length;
        return json({ leads: linhas.map((l) => l.lead), captadosHoje }, 200, req);
      }
      const dias = [1, 7, 30].includes(Number(body.dias)) ? Number(body.dias) : 7;
      const desde = dataBrasilia(new Date(Date.now() - (dias - 1) * 86400_000));
      const rel = linhas.map((l) => l.relatorio).filter((l) => l.data >= desde);
      return json(
        {
          dias,
          total:
            agrupar(
              rel.map((l) => ({ ...l, data: "total" })),
              "data",
            )[0] ?? null,
          porDia: agrupar(rel, "data"),
          porNicho: agrupar(rel, "nicho"),
          porServico: agrupar(rel, "servico"),
          porCidade: agrupar(rel, "cidade"),
          porVendedor: agrupar(rel, "vendedor"),
          sugestoes: sugestoes(linhas.map((l) => l.relatorio)),
        },
        200,
        req,
      );
    }

    if (acao === "configurar_fonte") {
      // Gasta o saldo da plataforma: só o administrador interno decide.
      if (!auth.isSuperAdmin) {
        return json({ error: "Só o administrador interno liga a fonte paga." }, 403, req);
      }
      const ligada = body.fonte_paga === true;
      const teto = Math.min(Math.max(Number(body.teto_usd_mes) || 0, 0), 500);
      if (ligada && teto <= 0) {
        return json({ error: "Defina o teto mensal em dólar antes de ligar." }, 422, req);
      }
      const { error } = await admin
        .from("prospeccao_config")
        .upsert(
          { org_id: auth.orgId, fonte_paga: ligada, teto_usd_mes: teto },
          { onConflict: "org_id" },
        );
      falha(error, "fonte paga");
      await registrar(
        admin,
        auth.orgId,
        "buscar",
        ligada ? `fonte paga ligada (teto US$ ${teto})` : "fonte paga desligada",
      );
      return json({ ok: true }, 200, req);
    }

    if (acao === "configurar_receptivo") {
      let agente: string | null = null;
      if (typeof body.agente_conta_id === "string" && body.agente_conta_id) {
        const { data } = await admin
          .from("wa_agentes_conta")
          .select("id")
          .eq("id", body.agente_conta_id)
          .eq("org_id", auth.orgId)
          .maybeSingle();
        agente = data?.id ?? null;
      }
      if (body.ativo === true && !agente) {
        return json({ error: "Escolha o agente que vai atender antes de ligar." }, 422, req);
      }
      const regras = (body.regras ?? {}) as Record<string, unknown>;
      const txt = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 2000) : "");
      const { error } = await admin.from("prospeccao_config").upsert(
        {
          org_id: auth.orgId,
          receptivo_ativo: body.ativo === true,
          receptivo_agente_id: agente,
          receptivo_numeros: (Array.isArray(body.numeros) ? body.numeros : [])
            .map((n: unknown) => String(n).replace(/\D/g, ""))
            .filter((n: string) => n.length >= 8)
            .slice(0, 20),
          receptivo_regras: {
            boasVindas: txt(regras.boasVindas),
            duvidas: txt(regras.duvidas),
            perguntas: txt(regras.perguntas),
            agendar: regras.agendar !== false,
          },
        },
        { onConflict: "org_id" },
      );
      falha(error, "receptivo");
      await registrar(admin, auth.orgId, "receptivo", body.ativo === true ? "ligado" : "desligado");
      return json({ ok: true }, 200, req);
    }

    if (acao === "configurar") {
      const e = (body.config ?? {}) as Record<string, unknown>;
      const daOrg = async (tabela: string, id: unknown) => {
        if (typeof id !== "string" || !id) return null;
        const { data } = await admin
          .from(tabela)
          .select("id")
          .eq("id", id)
          .eq("org_id", auth.orgId)
          .maybeSingle();
        return data?.id ?? null;
      };
      const lista = (v: unknown) =>
        Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 50) : [];
      const { error } = await admin.from("prospeccao_config").upsert(
        {
          org_id: auth.orgId,
          fluxo_id: await daOrg("prospeccao_fluxos", e.fluxo_id),
          agente_conta_id: await daOrg("wa_agentes_conta", e.agente_conta_id),
          ritmo: ["conservador", "normal", "personalizado"].includes(String(e.ritmo))
            ? e.ritmo
            : "conservador",
          ritmo_custom: e.ritmo === "personalizado" ? (e.ritmo_custom ?? null) : null,
          chip_ids: lista(e.chip_ids),
          somente_numeros: lista(e.somente_numeros)
            .map((n) => n.replace(/\D/g, ""))
            .filter((n) => n.length >= 8),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "org_id" },
      );
      falha(error, "configuração");
      return json({ ok: true }, 200, req);
    }

    if (acao === "pausar_dia" && !(await carregarContexto(admin, auth.orgId))) {
      const { error } = await admin
        .from("prospeccao_semana")
        .update({ pausado: body.pausado === true })
        .eq("org_id", auth.orgId)
        .eq("dia_semana", Number(body.dia_semana));
      falha(error, "dia");
      return json({ ok: true }, 200, req);
    }

    const c = await carregarContexto(admin, auth.orgId);
    if (!c) return json({ error: "Escolha o fluxo e o agente antes de continuar." }, 409, req);

    if (acao === "simular") return json(await simular(admin, c, auth.userId), 200, req);

    if (acao === "ativar") {
      if (!c.config.simulacao_assinatura || c.config.simulacao_assinatura !== assinaturaAtual(c)) {
        return json({ error: "Simule de novo: algo mudou desde a última simulação." }, 409, req);
      }
      const { error } = await admin
        .from("prospeccao_config")
        .update({
          ativa: true,
          pausada: false,
          pausa_motivo: null,
          exige_conferencia: false,
          ativada_em: new Date().toISOString(),
          ativada_por: auth.userId,
        })
        .eq("org_id", auth.orgId);
      falha(error, "ativação");
      await registrar(admin, auth.orgId, "agenda", "semana ativada");
      if (c.config.somente_numeros?.length) {
        const trabalho = dispararTeste(admin, auth.orgId).catch((e) =>
          console.error("prospeccao teste", String(e)),
        );
        // deno-lint-ignore no-explicit-any
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const runtime = (globalThis as any).EdgeRuntime;
        if (runtime?.waitUntil) runtime.waitUntil(trabalho);
        else await trabalho;
      }
      return json({ ok: true }, 200, req);
    }

    if (acao === "pausar" || acao === "desativar") {
      await admin
        .from("prospeccao_config")
        .update({
          pausada: true,
          pausa_motivo: "Pausada por você.",
          ...(acao === "desativar" ? { ativa: false } : {}),
        })
        .eq("org_id", auth.orgId);
      await controlarCampanhas(admin, c, auth.userId, "pause");
      await registrar(admin, auth.orgId, "agenda", "semana pausada");
      return json({ ok: true }, 200, req);
    }

    if (acao === "retomar") {
      if (c.config.exige_conferencia && body.conferido !== true) {
        return json({ error: "Confira o motivo da parada antes de retomar." }, 409, req);
      }
      // parada por risco volta em ritmo conservador
      const porRisco = c.config.exige_conferencia;
      if (porRisco) {
        c.config.ritmo = "conservador";
      } else if (assinaturaAtual(c) !== c.config.simulacao_assinatura) {
        return json({ error: "A semana mudou: simule de novo antes de retomar." }, 409, req);
      }
      const { error } = await admin
        .from("prospeccao_config")
        .update({
          pausada: false,
          pausa_motivo: null,
          exige_conferencia: false,
          ...(porRisco ? { ritmo: "conservador", simulacao_assinatura: assinaturaAtual(c) } : {}),
        })
        .eq("org_id", auth.orgId);
      falha(error, "retomada");
      if (porRisco) {
        await admin
          .from("campanhas")
          .update({ ritmo: ritmoEfetivo("conservador"), consecutive_failures: 0 })
          .eq("org_id", auth.orgId)
          .not("execucao_id", "is", null);
      }
      await controlarCampanhas(admin, c, auth.userId, "resume");
      await registrar(admin, auth.orgId, "agenda", "semana retomada");
      return json({ ok: true }, 200, req);
    }

    if (acao === "pausar_dia") {
      const diaSemana = Number(body.dia_semana);
      const pausado = body.pausado === true;
      const { error } = await admin
        .from("prospeccao_semana")
        .update({ pausado })
        .eq("org_id", auth.orgId)
        .eq("dia_semana", diaSemana);
      falha(error, "dia");
      const hoje = dataBrasilia(new Date());
      if (diaDaSemana(hoje) === diaSemana && !c.config.pausada) {
        await controlarCampanhas(admin, c, auth.userId, pausado ? "pause" : "resume", hoje);
      }
      return json({ ok: true }, 200, req);
    }

    return json({ error: "Ação inválida." }, 422, req);
  } catch (error) {
    console.error("prospeccao", acao, error instanceof Error ? error.message : error);
    return json({ error: "Não foi possível concluir. Tente de novo." }, 500, req);
  }
});
