// Correções da auditoria de 21/12/2026: descadastro sem IA, mensagem digitada no aparelho,
// IA sem resposta inventada, respostas em paralelo e rodízio com lista de números.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { registrarMensagemDoDono, registrarPedidoDeSaida } from "./wa-saida.ts";
import {
  normalizeInboundWhatsappMessage,
  normalizeOwnWhatsappMessage,
} from "./whatsapp-conversation.ts";

const ler = (caminho: string) => readFileSync(caminho, "utf8");

type Chamada = { tabela: string; op: string; dados?: unknown };
function bancoFalso(erroInsert: { code: string } | null = null, jaDescadastrado = false) {
  const chamadas: Chamada[] = [];
  const cadeia = (tabela: string, op: string, dados?: unknown) => {
    chamadas.push({ tabela, op, dados });
    const resultado = { error: op === "insert" ? erroInsert : null };
    const proxy: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok),
    };
    for (const m of ["eq", "is", "in", "like"]) proxy[m] = () => proxy;
    proxy.maybeSingle = () =>
      Promise.resolve({ data: { whatsapp_opt_out: jaDescadastrado }, error: null });
    return proxy;
  };
  return {
    chamadas,
    from: (tabela: string) => ({
      update: (d: unknown) => cadeia(tabela, "update", d),
      insert: (d: unknown) => cadeia(tabela, "insert", d),
      select: () => cadeia(tabela, "select"),
    }),
    rpc: (nome: string, d: unknown) => {
      chamadas.push({ tabela: nome, op: "rpc", dados: d });
      return Promise.resolve({ error: null });
    },
  };
}

test("descadastro por frase vale sem IA: lead sai, vai para perdido e a IA para", async () => {
  for (const texto of ["Não quero mais receber", "parar", "STOP", "me tira da lista"]) {
    const db = bancoFalso();
    const saiu = await registrarPedidoDeSaida(db, {
      orgId: "o",
      conversaId: "c",
      leadId: "l",
      texto,
    });
    assert.equal(saiu, true, texto);
    const lead = db.chamadas.find((c) => c.tabela === "leads" && c.op === "update");
    assert.equal((lead?.dados as { whatsapp_opt_out: boolean }).whatsapp_opt_out, true);
    assert.ok(db.chamadas.some((c) => c.op === "rpc" && c.tabela === "wa_ai_move_lead_kanban"));
    const conversa = db.chamadas.find((c) => c.tabela === "wa_conversas");
    assert.equal((conversa?.dados as { ai_paused: boolean }).ai_paused, true);
    assert.ok(db.chamadas.some((c) => c.tabela === "wa_conversa_notas"));
  }
});

test("descadastro repetido com IA pausada e contato já descadastrado gera nota própria", async () => {
  const db = bancoFalso(null, true);
  const saiu = await registrarPedidoDeSaida(db, {
    orgId: "o",
    conversaId: "c",
    leadId: "l",
    texto: "não quero mais receber",
  });
  assert.equal(saiu, true);
  const nota = db.chamadas.find((c) => c.tabela === "wa_conversa_notas" && c.op === "insert");
  assert.match((nota?.dados as { body: string }).body, /^\[Descadastro\].*já estava descadastrado/);
});

test('"não tenho interesse" é não qualificado, não descadastro: nada é gravado', async () => {
  for (const texto of ["Não tenho interesse", "não tenho interesse, obrigado", "sem interesse"]) {
    const db = bancoFalso();
    const saiu = await registrarPedidoDeSaida(db, {
      orgId: "o",
      conversaId: "c",
      leadId: "l",
      texto,
    });
    assert.equal(saiu, false, texto);
    assert.equal(db.chamadas.length, 0, texto);
  }
});

test("conversa comum não é descadastro e nada é gravado", async () => {
  for (const texto of ["quero parar de perder clientes", "bom dia, qual o valor?", ""]) {
    const db = bancoFalso();
    const saiu = await registrarPedidoDeSaida(db, {
      orgId: "o",
      conversaId: "c",
      leadId: "l",
      texto,
    });
    assert.equal(saiu, false, texto);
    assert.equal(db.chamadas.length, 0);
  }
});

test("sem lead vinculado a IA ainda é pausada", async () => {
  const db = bancoFalso();
  await registrarPedidoDeSaida(db, { orgId: "o", conversaId: "c", leadId: null, texto: "sair" });
  assert.ok(!db.chamadas.some((c) => c.tabela === "leads"));
  assert.ok(db.chamadas.some((c) => c.tabela === "wa_conversas"));
});

const evento = (fromMe: boolean) => ({
  event: "Message",
  instance: "chip",
  data: {
    Info: {
      Chat: "5549988887777@s.whatsapp.net",
      ID: "ABC123",
      IsFromMe: fromMe,
      Timestamp: 1_766_300_000,
    },
    Message: { conversation: "Oi, aqui é o vendedor" },
  },
});

test("mensagem do dono e a do contato nunca se confundem", () => {
  assert.equal(normalizeInboundWhatsappMessage(evento(true)), null);
  assert.equal(normalizeOwnWhatsappMessage(evento(false)), null);
  const propria = normalizeOwnWhatsappMessage(evento(true));
  assert.equal(propria?.externalId, "ABC123");
  assert.equal(propria?.phone, "5549988887777");
  assert.equal(propria?.text, "Oi, aqui é o vendedor");
  assert.equal(normalizeInboundWhatsappMessage(evento(false))?.externalId, "ABC123");
});

test("mensagem digitada no aparelho entra no histórico e pausa a IA", async () => {
  const db = bancoFalso();
  await registrarMensagemDoDono(db, {
    orgId: "o",
    instanciaId: "i",
    userId: "u",
    conversaId: "c",
    remoteId: "5549988887777@s.whatsapp.net",
    phone: "5549988887777",
    externalId: "ABC123",
    text: "Oi",
    type: "text",
    occurredAt: "2026-12-21T12:00:00.000Z",
  });
  const msg = db.chamadas.find((c) => c.tabela === "wa_mensagens");
  assert.equal((msg?.dados as { direcao: string }).direcao, "out");
  const conversa = db.chamadas.find((c) => c.tabela === "wa_conversas");
  assert.equal((conversa?.dados as { ai_paused: boolean }).ai_paused, true);
});

test("a mesma mensagem repetida não derruba o processamento", async () => {
  const db = bancoFalso({ code: "23505" });
  await registrarMensagemDoDono(db, {
    orgId: "o",
    instanciaId: "i",
    userId: null,
    conversaId: "c",
    remoteId: "x@s.whatsapp.net",
    phone: null,
    externalId: "ABC",
    text: null,
    type: "text",
    occurredAt: "2026-12-21T12:00:00.000Z",
  });
  assert.ok(db.chamadas.some((c) => c.tabela === "wa_conversas"));
});

test("o webhook liga as duas correções e só considera eco o que já está gravado", () => {
  const webhook = ler("supabase/functions/wa-webhook/index.ts");
  assert.match(webhook, /normalizeOwnWhatsappMessage\(body\)/);
  assert.match(webhook, /registrarMensagemDoDono\(/);
  assert.match(webhook, /\.eq\("externo_id", propria\.externalId\)/);
  assert.match(webhook, /registrarPedidoDeSaida\(/);
  assert.match(webhook, /if \(!iaAtiva && convAi && inbound\.text\)/);
});

test("a IA não inventa resposta, espera mensagens seguidas e registra falha de envio", () => {
  const sdr = ler("supabase/functions/wa-ai-sdr/index.ts");
  assert.match(sdr, /if \(ia\.provedor === "frase_padrao"\)/);
  assert.match(sdr, /action: "ia_indisponivel"/);
  assert.match(sdr, /mensagem_mais_nova_chegou/);
  assert.match(sdr, /ESPERA_MENSAGENS_MS/);
  assert.match(sdr, /Não consegui enviar a resposta/);
  // A frase que prometia um especialista não pode mais ser enviada ao cliente.
  assert.doesNotMatch(sdr, /Já direcionei seu contato/);
});

test("o rodízio só escolhe chips da lista permitida da campanha", () => {
  const wa = ler("supabase/functions/_shared/wa.ts");
  const worker = ler("supabase/functions/wa-send-worker/index.ts");
  assert.match(wa, /permitidos\.length === 0 \|\| permitidos\.includes\(row\.id\)/);
  assert.match(worker, /allowedIds,\s*\)/);
});

test("o worker procura a conversa existente só no chip que envia (não a muda de chip)", () => {
  const worker = ler("supabase/functions/wa-send-worker/index.ts");
  assert.match(
    worker,
    /\.from\("wa_conversas"\)\s*\.select\("id"\)\s*\.eq\("org_id", delivery\.org_id\)\s*\.eq\("instancia_id", escolha\.chipId\)/,
  );
});

test("pedido de proposta repetido não gera nova confirmação nem novo alerta", () => {
  const fonte = ler("supabase/functions/wa-ai-sdr/index.ts");
  const bloco = fonte.slice(
    fonte.indexOf("if (jaAceitou && !recusaDireta"),
    fonte.indexOf("// Transferência silenciosa"),
  );
  assert.match(bloco, /jaAceitou && !recusaDireta && pedidoDeProposta\(inboundText\)/);
  assert.match(bloco, /proposta_repetida_sem_resposta/);
  assert.doesNotMatch(bloco, /enviarTextoInstancia|avisarVendedor/);
});

test("o aviso interno ao vendedor que volta como mensagem não vira descadastro nem recusa", async () => {
  const { ehAvisoInterno, pedidoDeSaida, recusaDeInteresse } = await import("./wa-recusa.ts");
  const aviso =
    '*[Alerta do vendedor]* 🚫 *Contato disse não* • *Resposta:* "não quero mais receber" • *Resumo:* não tenho interesse';
  assert.equal(ehAvisoInterno(aviso), true);
  assert.equal(pedidoDeSaida(aviso), false);
  assert.equal(recusaDeInteresse(aviso), false);
  const db = bancoFalso();
  assert.equal(
    await registrarPedidoDeSaida(db, { orgId: "o", conversaId: "c", leadId: "l", texto: aviso }),
    false,
  );
  assert.equal(db.chamadas.length, 0);
  assert.equal(pedidoDeSaida("não quero mais receber"), true);
});

test("visão do usuário comum: nota de custo some; admin interno vê tudo", async () => {
  const { filtrarNotasPorVisao, caminhosDeMidia } = await import("./wa-visao.ts");
  const notas = [{ body: "[Custo IA] resposta US$ 0,0001" }, { body: "[Alerta ao vendedor] ok" }];
  assert.equal(filtrarNotasPorVisao(notas, false).length, 1);
  assert.equal(filtrarNotasPorVisao(notas, true).length, 2);
  assert.deepEqual(
    caminhosDeMidia([{ media_url: "o/c/in-1.jpg" }, { media_url: "https://x/y.jpg" }, { media_url: null }]),
    ["o/c/in-1.jpg"],
  );
});

test("mídia recebida é guardada no bucket e ligada à mensagem; sem arquivo, diz o motivo", async () => {
  const { guardarMidiaRecebida } = await import("./wa-midia-recebida.ts");
  const enviados: Array<{ caminho: string; tipo: string }> = [];
  const atualizacoes: unknown[] = [];
  const admin = {
    storage: {
      from: () => ({
        upload: (caminho: string, _b: unknown, opts: { contentType: string }) => {
          enviados.push({ caminho, tipo: opts.contentType });
          return Promise.resolve({ error: null });
        },
      }),
    },
    from: () => ({
      update: (d: unknown) => {
        atualizacoes.push(d);
        const p: Record<string, unknown> = {
          then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok),
        };
        p.eq = () => p;
        return p;
      },
    }),
  };
  const evento = { data: { Message: { imageMessage: { mimetype: "image/jpeg" }, base64: "QUJD" } } };
  const ok = await guardarMidiaRecebida(admin, {
    orgId: "o", conversaId: "c", mensagemId: "m", tipo: "image", evento,
  });
  assert.equal(ok.guardada, true);
  assert.deepEqual(enviados, [{ caminho: "o/c/in-m.jpg", tipo: "image/jpeg" }]);
  assert.deepEqual(atualizacoes, [{ media_url: "o/c/in-m.jpg" }]);
  const sem = await guardarMidiaRecebida(admin, {
    orgId: "o", conversaId: "c", mensagemId: "m", tipo: "audio", evento: {},
  });
  assert.equal(sem.guardada, false);
});
