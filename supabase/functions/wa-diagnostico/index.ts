// Diagnóstico operacional do pareamento WhatsApp (Evolution GO) — backend-only.
//
// Por que existe: o pareamento depende de um servidor externo (Evolution GO) cujo estado não é
// observável pela UI nem pelos logs acessíveis ao time. Esta função roda o protocolo REAL de
// pareamento numa instância TEMPORÁRIA (create → connect → esperar Connected → QR), devolve um
// relatório SEM segredos (tokens/ids redigidos, QR nunca devolvido) e SEMPRE apaga a instância
// temporária no fim. Não toca em linhas de wa_instancias nem em instâncias de clientes.
//
// Auth: mesmo segredo dos crons (x-cron-secret === CRON_SECRET). Chamada via pg_net pelo
// próprio banco, então o segredo nunca transita fora da infraestrutura.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { json } from "../_shared/cors.ts";
import {
  inicializarCofreWa,
  instanciaDaOrgComToken,
  jidCanonicoWhatsapp,
  reconciliarWebhooks,
  urlWebhookRecebimento,
  selecionarChipParaEnvio,
  waBase,
  waGlobalKey,
} from "../_shared/wa.ts";

const PRAZO_SESSAO_MS = 20_000;
const PRAZO_QR_MS = 20_000;
const INTERVALO_MS = 1_000;

function redigir(value: string): string {
  return value
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/[A-Za-z0-9+/_=-]{24,}/g, "<redigido>")
    .replace(/(password|senha|apikey|token)[^\s,;]*/gi, "$1=<redigido>")
    .slice(0, 400);
}

function dormir(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function chamar(
  path: string,
  init: { method?: string; apikey: string; body?: unknown },
): Promise<{ status: number; payload: unknown; ms: number; erro?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${waBase()}${path}`, {
      method: init.method ?? "GET",
      headers: { apikey: init.apikey, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    const payload: unknown = await response.json().catch(() => null);
    return { status: response.status, payload, ms: Date.now() - started };
  } catch (error) {
    return {
      status: 0,
      payload: null,
      ms: Date.now() - started,
      erro: error instanceof Error ? error.name : "erro_de_rede",
    };
  } finally {
    clearTimeout(timeout);
  }
}

function mensagem(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  const value = record.error ?? record.message;
  return typeof value === "string" ? redigir(value) : "";
}

function dados(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object") return null;
  const data = (payload as Record<string, unknown>).data;
  return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
}

type Etapa = { etapa: string; status: number; ms: number; detalhe: string };

async function sondarPareamento(nomesAtivos: Set<string>) {
  const etapas: Etapa[] = [];
  const registrar = (etapa: string, r: Awaited<ReturnType<typeof chamar>>, detalhe = "") =>
    etapas.push({
      etapa,
      status: r.status,
      ms: r.ms,
      detalhe: detalhe || r.erro || mensagem(r.payload),
    });

  // 1. Inventário do servidor (só contagens — nada de nomes de clientes no relatório).
  const all = await chamar("/instance/all", { apikey: waGlobalKey() });
  const rawList = (all.payload as { data?: unknown } | null)?.data;
  const lista: Array<Record<string, unknown>> = Array.isArray(rawList) ? rawList : [];
  const inventario = {
    http: all.status,
    total: lista.length,
    conectadas: lista.filter((i) => (i.connected ?? i.Connected) === true).length,
    orfas: lista.filter((i) => {
      const nome = String(i.name ?? i.Name ?? "");
      return !nomesAtivos.has(nome);
    }).length,
    orfas_conectadas: lista.filter((i) => {
      const nome = String(i.name ?? i.Name ?? "");
      return !nomesAtivos.has(nome) && (i.connected ?? i.Connected) === true;
    }).length,
  };
  registrar("inventario", all, `total=${inventario.total}`);
  if (all.status !== 200) return { inventario, etapas, qr_gerado: false, logs: [] as string[] };

  // 2. Instância temporária.
  const nome = `diag-${Date.now().toString(36)}`;
  const token = crypto.randomUUID();
  const criar = await chamar("/instance/create", {
    method: "POST",
    apikey: waGlobalKey(),
    body: { name: nome, token },
  });
  registrar("create", criar);
  let qrGerado = false;
  let logs: string[] = [];
  let remoteId = "";
  try {
    if (criar.status < 200 || criar.status >= 300)
      return { inventario, etapas, qr_gerado: false, logs };
    const criada = dados(criar.payload);
    remoteId = String(criada?.id ?? criada?.Id ?? "");

    // 3. connect → esperar Connected.
    const connect = await chamar("/instance/connect", {
      method: "POST",
      apikey: token,
      body: { subscribe: ["MESSAGE", "CONNECTION", "QRCODE"] },
    });
    registrar("connect", connect);

    let conectado = false;
    const limiteSessao = Date.now() + PRAZO_SESSAO_MS;
    let ultimoStatus = "";
    while (Date.now() < limiteSessao) {
      await dormir(INTERVALO_MS);
      const st = await chamar("/instance/status", { apikey: token });
      const d = dados(st.payload);
      const atual = `${st.status}:${d?.Connected ?? d?.connected}/${d?.LoggedIn ?? d?.loggedIn}`;
      if (atual !== ultimoStatus) registrar("status", st, atual);
      ultimoStatus = atual;
      if ((d?.Connected ?? d?.connected) === true) {
        conectado = true;
        break;
      }
    }

    // 4. QR (só com sessão conectada — não provoca o segundo StartClient).
    if (conectado) {
      const limiteQr = Date.now() + PRAZO_QR_MS;
      let ultimo = "";
      while (Date.now() < limiteQr) {
        const q = await chamar("/instance/qr", { apikey: token });
        const d = dados(q.payload);
        const code = String(d?.Qrcode ?? d?.qrcode ?? "");
        if (q.status === 200 && code.startsWith("data:image/png;base64,")) {
          registrar("qr", q, `png_base64_len=${code.length}`);
          qrGerado = true;
          break;
        }
        const atual = `${q.status}:${mensagem(q.payload)}`;
        if (atual !== ultimo) registrar("qr", q);
        ultimo = atual;
        await dormir(INTERVALO_MS);
      }
    }

    // 5. Logs do servidor para esta instância (redigidos).
    if (!remoteId) {
      const again = await chamar("/instance/all", { apikey: waGlobalKey() });
      const found = Array.isArray((again.payload as { data?: unknown })?.data)
        ? (again.payload as { data: Array<Record<string, unknown>> }).data.find(
            (i) => String(i.name ?? i.Name ?? "") === nome,
          )
        : null;
      remoteId = String(found?.id ?? found?.Id ?? "");
    }
    if (remoteId) {
      const l = await chamar(`/instance/logs/${encodeURIComponent(remoteId)}?limit=40`, {
        apikey: waGlobalKey(),
      });
      if (Array.isArray(l.payload)) {
        logs = (l.payload as Array<Record<string, unknown>>).map((entry) =>
          redigir(`${entry.level ?? "LOG"}:${entry.message ?? ""}`),
        );
      } else {
        registrar("logs", l);
      }
    }
    return { inventario, etapas, qr_gerado: qrGerado, logs };
  } finally {
    // 6. SEMPRE remove a instância temporária.
    if (remoteId) {
      const del = await chamar(`/instance/delete/${encodeURIComponent(remoteId)}`, {
        method: "DELETE",
        apikey: waGlobalKey(),
      });
      registrar("delete", del);
    } else {
      etapas.push({ etapa: "delete", status: 0, ms: 0, detalhe: "id_remoto_nao_encontrado" });
    }
  }
}

/**
 * Sonda de fotos: para conversas ativas, chama /user/avatar exatamente como a Edge de conversas
 * faz e devolve SÓ o formato do identificador, o HTTP e a mensagem do provedor (dígitos
 * redigidos). Nenhum telefone, nome ou URL de foto sai daqui. Somente leitura.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function sondarAvatares(admin: any, limite: number) {
  const { data: conversas } = await admin
    .from("wa_conversas")
    .select("org_id,instancia_id,remote_contact_id,normalized_phone")
    .neq("status", "archived")
    .order("last_message_at", { ascending: false })
    .limit(limite);
  const { data: conectadas } = await admin
    .from("wa_instancias")
    .select("id,org_id")
    .is("deleted_at", null)
    .eq("status", "conectado")
    .order("ordem", { ascending: true });
  const semDigitos = (value: string) => value.replace(/\d{5,}/g, "<num>");
  const formato = (value: string) =>
    !value
      ? "vazio"
      : value.includes("@")
        ? `jid@${value.split("@")[1]}`
        : `digitos_${value.replace(/\D/g, "").length}`;
  const resultados = [];
  for (const conversa of conversas ?? []) {
    const numero = String(conversa.normalized_phone || conversa.remote_contact_id || "").trim();
    const candidatos = [
      conversa.instancia_id,
      ...(conectadas ?? [])
        .filter((row: { org_id: string }) => row.org_id === conversa.org_id)
        .map((row: { id: string }) => row.id),
    ];
    const tentativas = [];
    for (const instanceId of [...new Set(candidatos)]) {
      const instance = await instanciaDaOrgComToken(admin, conversa.org_id, String(instanceId));
      if (!instance) {
        tentativas.push({ chip: "sem_token_ou_arquivado" });
        continue;
      }
      const r = await chamar("/user/avatar", {
        method: "POST",
        apikey: instance.token,
        body: { number: jidCanonicoWhatsapp(numero), preview: true },
      });
      const d = dados(r.payload);
      const url = String(d?.URL ?? d?.url ?? "");
      tentativas.push({
        chip: instance.status,
        http: r.status,
        ms: r.ms,
        url_https: url.startsWith("https://"),
        msg: semDigitos(r.erro || mensagem(r.payload)),
      });
      if (r.status === 200 && url) break;
    }
    resultados.push({
      formato_numero: formato(numero),
      fonte: conversa.normalized_phone ? "normalized_phone" : "remote_contact_id",
      formato_remote: formato(String(conversa.remote_contact_id ?? "")),
      tentativas,
    });
  }
  return { conversas: resultados.length, resultados };
}

/**
 * Prova o caminho de STATUS (envio -> entregue -> lido) em produção SEM enviar nada ao WhatsApp:
 * cria uma conversa de teste por um evento de entrada sintético, registra uma mensagem de saída
 * só no banco (reserva + finalização), aplica recibos sintéticos pelo webhook real — inclusive
 * fora de ordem, ReadSelf e de grupo — lê o status após cada passo e APAGA tudo no fim.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function provarRecibos(admin: any, nomeInstancia: string) {
  const alvo = urlWebhookRecebimento();
  if (!alvo) return { erro: "webhook_indisponivel" };
  const { data: instancia } = await admin
    .from("wa_instancias")
    .select("id,org_id,nome")
    .eq("nome", nomeInstancia)
    .is("deleted_at", null)
    .maybeSingle();
  if (!instancia) return { erro: "instancia_nao_encontrada" };
  const remote = "5500000000002@s.whatsapp.net";
  const { count: existentes } = await admin
    .from("wa_conversas")
    .select("id", { count: "exact", head: true })
    .eq("org_id", instancia.org_id)
    .eq("remote_contact_id", remote);
  if ((existentes ?? 0) > 0) return { erro: "contato_de_teste_ja_existe" };
  const { data: membro } = await admin
    .from("memberships")
    .select("user_id")
    .eq("org_id", instancia.org_id)
    .limit(1)
    .maybeSingle();
  if (!membro?.user_id) return { erro: "sem_membro_para_autoria" };

  const sufixo = Date.now();
  const externalId = `DIAGOUT${sufixo}`;
  const entrar = (corpo: unknown) =>
    fetch(alvo, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    }).then(async (r) => ({ http: r.status, corpo: redigir(await r.text().catch(() => "")) }));
  const recibo = (state: string, chat = remote, ids: string[] = [externalId]) =>
    entrar({
      event: "Receipt",
      state,
      instanceName: instancia.nome,
      data: { Chat: chat, Sender: chat, MessageIDs: ids, Timestamp: new Date().toISOString() },
    });
  const statusAtual = async () => {
    const { data } = await admin
      .from("wa_mensagens")
      .select("status")
      .eq("org_id", instancia.org_id)
      .eq("externo_id", externalId)
      .maybeSingle();
    return data?.status ?? null;
  };

  const passos: Array<Record<string, unknown>> = [];
  let conversaId: string | null = null;
  try {
    await entrar({
      event: "Message",
      instanceName: instancia.nome,
      data: {
        Info: {
          Chat: remote,
          Sender: remote,
          IsFromMe: false,
          ID: `DIAGIN${sufixo}`,
          Type: "text",
          PushName: "Teste Recibos",
          Timestamp: new Date().toISOString(),
        },
        Message: { conversation: "entrada sintetica de diagnostico" },
      },
    });
    const { data: conversa } = await admin
      .from("wa_conversas")
      .select("id")
      .eq("org_id", instancia.org_id)
      .eq("instancia_id", instancia.id)
      .eq("remote_contact_id", remote)
      .maybeSingle();
    conversaId = conversa?.id ?? null;
    if (!conversaId) return { erro: "conversa_nao_criada" };

    const operacao = crypto.randomUUID();
    const { data: reservada } = await admin.rpc("wa_reserve_outbound_message", {
      p_org: instancia.org_id,
      p_conversation: conversaId,
      p_actor: membro.user_id,
      p_operation: operacao,
      p_text: "saida sintetica de diagnostico (nao enviada)",
    });
    const reserva = Array.isArray(reservada) ? reservada[0] : reservada;
    await admin.rpc("wa_finalize_outbound_message", {
      p_org: instancia.org_id,
      p_message: reserva?.message_id,
      p_status: "sent",
      p_external_id: externalId,
      p_occurred_at: new Date().toISOString(),
      p_error: null,
    });
    passos.push({ passo: "enviada", status: await statusAtual() });

    const entregue = await recibo("Delivered");
    passos.push({ passo: "recibo Delivered", http: entregue.http, status: await statusAtual() });
    const lido = await recibo("Read");
    passos.push({ passo: "recibo Read", http: lido.http, status: await statusAtual() });
    const atrasado = await recibo("Delivered");
    passos.push({
      passo: "Delivered fora de ordem",
      http: atrasado.http,
      status: await statusAtual(),
    });
    const lidoRepetido = await recibo("Read");
    passos.push({ passo: "Read repetido", http: lidoRepetido.http, status: await statusAtual() });
    const proprio = await recibo("ReadSelf");
    passos.push({
      passo: "ReadSelf",
      http: proprio.http,
      corpo: proprio.corpo,
      status: await statusAtual(),
    });
    const grupo = await recibo("Read", "120363000000000000@g.us");
    passos.push({ passo: "recibo de grupo", http: grupo.http, corpo: grupo.corpo });
    const desconhecido = await recibo("Delivered", remote, ["DIAGINEXISTENTE"]);
    passos.push({ passo: "id desconhecido", http: desconhecido.http, corpo: desconhecido.corpo });
  } finally {
    if (conversaId) {
      await admin.from("wa_conversas").delete().eq("id", conversaId).eq("org_id", instancia.org_id);
    }
  }
  const contar = async (tabela: string, coluna: string, valor: string) => {
    const { count } = await admin
      .from(tabela)
      .select("id", { count: "exact", head: true })
      .eq(coluna, valor);
    return count ?? 0;
  };
  return {
    configurado: true,
    passos,
    limpeza: {
      conversas_restantes: conversaId ? await contar("wa_conversas", "id", conversaId) : 0,
      mensagens_restantes: await contar("wa_mensagens", "externo_id", externalId),
    },
  };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || request.headers.get("x-cron-secret") !== secret) {
    return json({ error: "Não autorizado." }, 401);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  await inicializarCofreWa(admin);
  if (!waBase() || !waGlobalKey()) {
    return json({ configurado: false }, 503);
  }

  const { data: ativas } = await admin.from("wa_instancias").select("nome").is("deleted_at", null);
  const nomesAtivos = new Set<string>((ativas ?? []).map((row: { nome: string }) => row.nome));

  const started = Date.now();
  const body: Record<string, unknown> = await request
    .clone()
    .json()
    .catch(() => ({}));
  if (body.modo === "recibos_sinteticos") {
    return json(await provarRecibos(admin, String(body.instancia ?? "")));
  }
  if (body.modo === "webhook_sintetico") {
    // Prova o caminho webhook -> wa_ingest_inbound_message NO AMBIENTE REAL com um evento
    // sintético no formato da Evolution GO 0.7.2, para um contato de teste inexistente.
    // Cria 1 conversa + 1 mensagem, repete o mesmo evento (idempotência), APAGA tudo pelo id
    // da conversa criada (cascata) e devolve contagens antes/depois. Não toca em dados reais.
    const alvo = urlWebhookRecebimento();
    const nomeInstancia = String(body.instancia ?? "");
    if (!alvo || !nomeInstancia) return json({ erro: "webhook_ou_instancia_ausente" }, 422);
    const { data: instancia } = await admin
      .from("wa_instancias")
      .select("id,org_id,nome")
      .eq("nome", nomeInstancia)
      .is("deleted_at", null)
      .maybeSingle();
    if (!instancia) return json({ erro: "instancia_nao_encontrada" }, 404);
    const remote = "5500000000001@s.whatsapp.net";
    const contar = async (tabela: string, filtro: Record<string, string>) => {
      let consulta = admin.from(tabela).select("id", { count: "exact", head: true });
      for (const [coluna, valor] of Object.entries(filtro)) consulta = consulta.eq(coluna, valor);
      const { count } = await consulta;
      return count ?? 0;
    };
    const existentes = await contar("wa_conversas", {
      org_id: instancia.org_id,
      instancia_id: instancia.id,
      remote_contact_id: remote,
    });
    if (existentes > 0) return json({ erro: "contato_de_teste_ja_existe" }, 409);
    const externalId = `DIAGTEST${Date.now()}`;
    const evento = {
      event: "Message",
      instanceId: instancia.id,
      instanceName: instancia.nome,
      data: {
        Info: {
          Chat: remote,
          Sender: remote,
          IsFromMe: false,
          IsGroup: false,
          AddressingMode: "lid",
          SenderAlt: "53000000000042@lid",
          ID: externalId,
          Type: "text",
          PushName: "Teste Diagnostico",
          Timestamp: new Date().toISOString(),
        },
        Message: { conversation: "mensagem sintetica de diagnostico" },
      },
    };
    const enviar = async () => {
      const resposta = await fetch(alvo, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(evento),
      });
      const texto = await resposta.text().catch(() => "");
      return { http: resposta.status, corpo: redigir(texto) };
    };
    const primeira = await enviar();
    const { data: conversa } = await admin
      .from("wa_conversas")
      .select("id,unread_count,status,instancia_id")
      .eq("org_id", instancia.org_id)
      .eq("instancia_id", instancia.id)
      .eq("remote_contact_id", remote)
      .maybeSingle();
    const apos1 = {
      conversas: await contar("wa_conversas", {
        org_id: instancia.org_id,
        remote_contact_id: remote,
      }),
      mensagens: await contar("wa_mensagens", { org_id: instancia.org_id, externo_id: externalId }),
    };
    const segunda = await enviar();
    const apos2 = {
      mensagens: await contar("wa_mensagens", { org_id: instancia.org_id, externo_id: externalId }),
    };
    let limpeza: Record<string, number> | null = null;
    if (conversa?.id) {
      await admin
        .from("wa_conversas")
        .delete()
        .eq("id", conversa.id)
        .eq("org_id", instancia.org_id);
      limpeza = {
        conversas_restantes: await contar("wa_conversas", { id: conversa.id }),
        mensagens_restantes: await contar("wa_mensagens", {
          org_id: instancia.org_id,
          externo_id: externalId,
        }),
        eventos_restantes: await contar("wa_conversa_eventos", { conversa_id: conversa.id }),
        eventos_automacao_restantes: await contar("wa_automation_events", {
          conversation_id: conversa.id,
        }),
      };
    }
    return json({
      configurado: true,
      primeira_entrega: primeira,
      conversa_criada: Boolean(conversa),
      vinculada_a_instancia_correta: conversa?.instancia_id === instancia.id,
      nao_lidas_apos_primeira: conversa?.unread_count ?? null,
      apos_primeira: apos1,
      segunda_entrega_identica: segunda,
      mensagens_apos_segunda: apos2.mensagens,
      limpeza,
    });
  }
  if (body.modo === "auditoria_1221") {
    // Prova, no ambiente real e SEM ENVIAR NADA nem chamar IA, as correções de 21/12/2026:
    // descadastro sem IA, mensagem digitada no aparelho (e eco do que enviamos) e rodízio com
    // lista de chips. Usa contatos 55000000000xx inexistentes e apaga tudo ao final.
    const alvo = urlWebhookRecebimento();
    const nomeInstancia = String(body.instancia ?? "");
    const nomeOutro = String(body.outra_instancia ?? "");
    if (!alvo || !nomeInstancia) return json({ erro: "webhook_ou_instancia_ausente" }, 422);
    const { data: instancia } = await admin
      .from("wa_instancias")
      .select("id,org_id,nome,user_id")
      .eq("nome", nomeInstancia)
      .is("deleted_at", null)
      .maybeSingle();
    if (!instancia) return json({ erro: "instancia_nao_encontrada" }, 404);
    const remoteA = "5500000000001@s.whatsapp.net";
    const remoteB = "5500000000002@s.whatsapp.net";
    const { count: jaExiste } = await admin
      .from("wa_conversas")
      .select("id", { count: "exact", head: true })
      .eq("org_id", instancia.org_id)
      .in("remote_contact_id", [remoteA, remoteB]);
    if ((jaExiste ?? 0) > 0) return json({ erro: "contato_de_teste_ja_existe" }, 409);

    const relatorio: Record<string, unknown> = {};
    const dorme = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const entregar = async (remote: string, id: string, texto: string, deMim: boolean) => {
      const resposta = await fetch(alvo, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "Message",
          instanceId: instancia.id,
          instanceName: instancia.nome,
          data: {
            Info: {
              Chat: remote,
              Sender: remote,
              IsFromMe: deMim,
              IsGroup: false,
              ID: id,
              Type: "text",
              PushName: "Teste Auditoria",
              Timestamp: new Date().toISOString(),
            },
            Message: { conversation: texto },
          },
        }),
      });
      await resposta.text().catch(() => "");
      return resposta.status;
    };
    const conversaDe = async (remote: string) =>
      (
        await admin
          .from("wa_conversas")
          .select("id,lead_id,ai_enabled,ai_paused,unread_count")
          .eq("org_id", instancia.org_id)
          .eq("instancia_id", instancia.id)
          .eq("remote_contact_id", remote)
          .maybeSingle()
      ).data;
    const marca = `AUD${Date.now()}`;
    let leadId: string | null = null;
    try {
      // 1) Descadastro sem IA na conversa (lead de teste ligado pelo telefone).
      const { data: lead, error: leadErro } = await admin
        .from("leads")
        .insert({
          org_id: instancia.org_id,
          user_id: instancia.user_id,
          business_name: "Teste Auditoria (apagar)",
          whatsapp: "5500000000001",
          status: "contacted",
        })
        .select("id")
        .maybeSingle();
      leadId = lead?.id ?? null;
      relatorio.lead_de_teste = leadId ? "criado" : `falhou:${leadErro?.code ?? "?"}`;
      relatorio.http_msg_comum = await entregar(
        remoteA,
        `${marca}A1`,
        "quero parar de perder clientes",
        false,
      );
      const antes = await conversaDe(remoteA);
      relatorio.conversa_ligada_ao_lead = antes?.lead_id === leadId;
      const { data: leadAntes } = await admin
        .from("leads")
        .select("whatsapp_opt_out,status")
        .eq("id", leadId ?? "")
        .maybeSingle();
      relatorio.frase_comum_nao_descadastra = leadAntes?.whatsapp_opt_out !== true;
      relatorio.http_msg_saida = await entregar(
        remoteA,
        `${marca}A2`,
        "Não quero mais receber mensagens",
        false,
      );
      await dorme(2500);
      const depois = await conversaDe(remoteA);
      const { data: leadDepois } = await admin
        .from("leads")
        .select("whatsapp_opt_out,status")
        .eq("id", leadId ?? "")
        .maybeSingle();
      const { count: notas } = await admin
        .from("wa_conversa_notas")
        .select("id", { count: "exact", head: true })
        .eq("conversa_id", depois?.id ?? "")
        .like("body", "[Descadastro]%");
      relatorio.descadastro_sem_ia = {
        ia_estava_ligada: depois?.ai_enabled === true,
        lead_descadastrado: leadDepois?.whatsapp_opt_out === true,
        lead_etapa: leadDepois?.status ?? null,
        ia_pausada: depois?.ai_paused === true,
        nota_registrada: (notas ?? 0) === 1,
      };

      // 2) Mensagem digitada no aparelho e eco do que o sistema mesmo enviou.
      relatorio.http_msg_b = await entregar(remoteB, `${marca}B0`, "oi", false);
      const convB = await conversaDe(remoteB);
      if (convB?.id) {
        await admin
          .from("wa_conversas")
          .update({ ai_enabled: true, ai_paused: false })
          .eq("id", convB.id)
          .eq("org_id", instancia.org_id);
        await admin.from("wa_mensagens").insert({
          user_id: instancia.user_id,
          org_id: instancia.org_id,
          instancia_id: instancia.id,
          conversa_id: convB.id,
          numero: "5500000000002",
          remote_contact_id: remoteB,
          direcao: "out",
          tipo: "text",
          texto: "enviada pelo sistema",
          externo_id: `${marca}ECO`,
          status: "sent",
          lida: true,
          criado_em: new Date().toISOString(),
        });
        await entregar(remoteB, `${marca}ECO`, "enviada pelo sistema", true);
        await dorme(3500);
        const aposEco = await conversaDe(remoteB);
        const { count: copias } = await admin
          .from("wa_mensagens")
          .select("id", { count: "exact", head: true })
          .eq("org_id", instancia.org_id)
          .eq("externo_id", `${marca}ECO`);
        relatorio.eco_do_sistema = { ia_continua_ligada: aposEco?.ai_paused === false, copias };
        await entregar(remoteB, `${marca}HUM`, "digitada no celular", true);
        await dorme(12000);
        const aposHumano = await conversaDe(remoteB);
        const { data: humana } = await admin
          .from("wa_mensagens")
          .select("direcao,texto")
          .eq("org_id", instancia.org_id)
          .eq("externo_id", `${marca}HUM`)
          .maybeSingle();
        relatorio.digitada_no_aparelho = {
          entrou_no_historico: humana?.direcao === "out",
          ia_pausada: aposHumano?.ai_paused === true,
        };
      } else {
        relatorio.digitada_no_aparelho = "conversa_b_nao_criada";
      }

      // 3) Rodízio restrito à lista da campanha (só leitura de saúde, nada é enviado).
      if (nomeOutro) {
        const { data: outra } = await admin
          .from("wa_instancias")
          .select("id")
          .eq("org_id", instancia.org_id)
          .eq("nome", nomeOutro)
          .is("deleted_at", null)
          .maybeSingle();
        if (outra) {
          const so = await selecionarChipParaEnvio(
            admin,
            instancia.org_id,
            instancia.id,
            Date.now(),
            [outra.id],
          );
          relatorio.rodizio_com_lista = {
            escolhido_na_lista: so.escolha.chipId === outra.id,
            chips_considerados: so.chips.length,
          };
        }
      }
    } finally {
      const { data: convs } = await admin
        .from("wa_conversas")
        .select("id")
        .eq("org_id", instancia.org_id)
        .in("remote_contact_id", [remoteA, remoteB]);
      const ids = (convs ?? []).map((c: { id: string }) => c.id);
      if (ids.length) {
        await admin.from("wa_conversas").delete().in("id", ids).eq("org_id", instancia.org_id);
      }
      if (leadId)
        await admin.from("leads").delete().eq("id", leadId).eq("org_id", instancia.org_id);
      const { count: sobrasConv } = await admin
        .from("wa_conversas")
        .select("id", { count: "exact", head: true })
        .eq("org_id", instancia.org_id)
        .in("remote_contact_id", [remoteA, remoteB]);
      const { count: sobrasMsg } = await admin
        .from("wa_mensagens")
        .select("id", { count: "exact", head: true })
        .eq("org_id", instancia.org_id)
        .like("externo_id", `${marca}%`);
      const { count: sobrasLead } = await admin
        .from("leads")
        .select("id", { count: "exact", head: true })
        .eq("org_id", instancia.org_id)
        .eq("business_name", "Teste Auditoria (apagar)");
      relatorio.limpeza = {
        conversas_restantes: sobrasConv ?? null,
        mensagens_restantes: sobrasMsg ?? null,
        leads_restantes: sobrasLead ?? null,
      };
    }
    return json({ configurado: true, ...relatorio });
  }
  if (body.modo === "webhooks") {
    // aplicar=false só relata; aplicar=true reaplica o webhook nos chips CONECTADOS sem ele.
    // Nunca desconecta, nunca envia mensagem, nunca cria/exclui instância.
    const resultados = await reconciliarWebhooks(admin, { aplicar: body.aplicar === true });
    return json({ configurado: true, resultados });
  }
  if (body.modo === "rodizio") {
    // Simulação SEM ENVIO: para cada chip ativo, qual chip assumiria um envio preso a ele agora.
    // Pode revalidar a saúde ao vivo (GET /instance/status), que não inicia sessão nem envia nada.
    const { data: chips } = await admin
      .from("wa_instancias")
      .select("id,org_id,funcao,status,ordem")
      .is("deleted_at", null)
      .order("ordem", { ascending: true });
    const curto = (id: string | null) => (id ? id.slice(0, 8) : null);
    const simulacoes = [];
    for (const chip of chips ?? []) {
      const {
        escolha,
        chips: estado,
        revalidados,
      } = await selecionarChipParaEnvio(admin, chip.org_id, chip.id);
      simulacoes.push({
        org: curto(chip.org_id),
        chip_original: curto(chip.id),
        funcao: chip.funcao,
        escolhido: curto(escolha.chipId),
        motivo: escolha.motivo,
        bloqueios:
          escolha.chipId === null
            ? Object.fromEntries(Object.entries(escolha.bloqueios).map(([k, v]) => [curto(k), v]))
            : undefined,
        revalidados: revalidados.map(curto),
        estado: estado.map((c) => ({
          chip: curto(c.id),
          status: c.status,
          funcao: c.funcao,
          provider: c.provider_status,
          saude: c.operational_health,
          envios_hoje: c.enviosHoje,
          sucesso_ha_s: c.last_provider_success_at
            ? Math.round((Date.now() - Date.parse(c.last_provider_success_at)) / 1000)
            : null,
        })),
      });
    }
    return json({ configurado: true, simulacoes });
  }
  if (body.modo === "avatares") {
    const limite = Math.min(Math.max(Number(body.limite) || 8, 1), 20);
    return json({ configurado: true, ...(await sondarAvatares(admin, limite)) });
  }
  const relatorio = await sondarPareamento(nomesAtivos);
  return json({ configurado: true, duracao_ms: Date.now() - started, ...relatorio });
});
