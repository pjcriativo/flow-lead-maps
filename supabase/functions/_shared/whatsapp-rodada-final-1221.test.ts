// Rodada final de 21/12/2026: proposta por campanha, transferência silenciosa, devolução para a
// IA e agenda interna (disponibilidade, agendamento, lembretes e descadastro).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  aindaVale,
  contextoDeAgenda,
  escolherHorarios,
  formatarHorario,
  horarioLocal,
  horarioValido,
  listaDeHorarios,
  pedidoDeCancelarReuniao,
  pedidoDeRemarcar,
  quererReuniao,
  textoDoLembrete,
} from "./wa-agenda.ts";
import {
  exigeAtendimentoHumano,
  marcaDaCampanha,
  pedidoDeProposta,
  perguntaDePreco,
} from "./wa-sdr-direto.ts";

const ler = (caminho: string) => readFileSync(caminho, "utf8");
const sdr = ler("supabase/functions/wa-ai-sdr/index.ts");
const migration = ler("supabase/migrations/202612210005_agenda_interna_e_devolucao_ia.sql");

// --- 1) proposta: janela por campanha ---------------------------------------------------------
test("a marca da campanha muda de uma campanha para outra e a nota de aceite carrega a marca", () => {
  assert.notEqual(marcaDaCampanha("a"), marcaDaCampanha("b"));
  assert.equal(marcaDaCampanha(null), "[camp:sem]");
  // O alerta grava a marca e a consulta de "já aceitou" filtra por ela.
  assert.match(
    sdr,
    /\[Alerta ao vendedor\] \$\{resultado\}: \$\{situacao\} \$\{marcaDaCampanha\(conversa\.campanha_id\)\}/,
  );
  assert.match(sdr, /\.like\("body", `%\$\{marcaDaCampanha\(conversa\.campanha_id\)\}%`\)/);
});

test("repetição na mesma conversa só vira nota; conversa de agenda não é engolida como repetição", () => {
  assert.match(
    sdr,
    /jaAceitou && !recusaDireta && pedidoDeProposta\(inboundText\) && !emConversaDeAgenda/,
  );
  assert.match(sdr, /sem nova confirmação nem novo alerta/);
});

// --- 2) transferência silenciosa --------------------------------------------------------------
test("pergunta de preço transfere; pedido de proposta confirma; 'agregar valor' não transfere", () => {
  assert.equal(exigeAtendimentoHumano("Quanto custa o serviço?"), true);
  assert.equal(exigeAtendimentoHumano("qual o valor da mensalidade?"), true);
  assert.equal(exigeAtendimentoHumano("Pode me mandar uma proposta com valores?"), false);
  assert.equal(pedidoDeProposta("Pode me mandar uma proposta com valores?"), true);
  assert.equal(perguntaDePreco("quero agregar valor ao meu negócio"), false);
  assert.equal(perguntaDePreco("bom dia"), false);
});

test("a transferência não escreve ao cliente: pausa a IA, avisa o vendedor e deixa nota", () => {
  const bloco = sdr.slice(
    sdr.indexOf("const transferirEmSilencio"),
    sdr.indexOf("// Reunião já marcada"),
  );
  assert.match(bloco, /ai_paused: true/);
  assert.match(bloco, /avisarVendedor\("transferiu"/);
  assert.match(bloco, /sem avisar o cliente/);
  assert.doesNotMatch(bloco, /enviarTextoInstancia\(resolved/);
  // O alerta ao vendedor segue sem número do lead e com link interno.
  assert.match(sdr, /Abrir no sistema:\* \$\{URL_APP\}\/dashboard\?secao=whatsapp&conversa=/);
  const alerta = sdr.slice(
    sdr.indexOf("const alertText"),
    sdr.indexOf("const envio = await enviarTextoInstancia"),
  );
  assert.ok(alerta.length > 200);
  assert.doesNotMatch(
    alerta,
    /normalized_phone|remote_contact_id|sellerPhone|lead\??\.whatsapp|numero/i,
  );
});

test("devolução para a IA: função própria, nota, histórico e selo de quem atende", () => {
  assert.match(migration, /create or replace function public\.wa_devolver_para_ia/);
  assert.match(migration, /devolveu o atendimento ao agente de IA/);
  assert.match(migration, /ai_paused = false/);
  assert.match(migration, /whatsapp_opt_out/); // descadastrado nunca volta para a IA
  assert.match(sdr, /devolveu o atendimento a você/);
  assert.match(sdr, /não repita pergunta que a pessoa já respondeu/);
  const selo = ler("src/components/whatsapp/SdrObserverBadge.tsx");
  assert.match(selo, /Atendendo: humano/);
  assert.match(selo, /Atendendo: IA/);
  assert.match(selo, /wa_devolver_para_ia/);
  assert.match(selo, /Devolver para a IA/);
});

// --- 3) agenda ---------------------------------------------------------------------------------
test("detecta pedido de reunião, cancelamento e remarcação", () => {
  assert.equal(quererReuniao("Quero marcar uma reunião amanhã"), true);
  assert.equal(quererReuniao("quais horários disponíveis?"), true);
  assert.equal(quererReuniao("bom dia, tudo bem?"), false);
  assert.equal(pedidoDeCancelarReuniao("Preciso cancelar a reunião"), true);
  assert.equal(pedidoDeCancelarReuniao("pode remarcar?"), false);
  assert.equal(pedidoDeRemarcar("pode remarcar para outro dia?"), true);
  assert.equal(
    contextoDeAgenda("pode ser terça às 10h", [
      {
        role: "assistant",
        content: "Tenho terça às 10:00 ou quarta às 15:00 para a reunião. Qual prefere?",
      },
    ]),
    true,
  );
  assert.equal(
    contextoDeAgenda("quanto tempo dura?", [{ role: "assistant", content: "Olá!" }]),
    false,
  );
});

test("só vale o horário escolhido que está exatamente na lista de livres reais", () => {
  const livres = [
    { inicio: "2026-12-22T13:00:00.000Z", fim: "2026-12-22T13:30:00.000Z" }, // 10:00 em Brasília
    { inicio: "2026-12-22T17:00:00.000Z", fim: "2026-12-22T17:30:00.000Z" }, // 14:00
    { inicio: "2026-12-23T13:00:00.000Z", fim: "2026-12-23T13:30:00.000Z" },
  ];
  assert.equal(horarioLocal(livres[0].inicio), "2026-12-22 10:00");
  assert.equal(horarioValido("2026-12-22 14:00", livres), livres[1]);
  assert.equal(horarioValido("2026-12-22 11:00", livres), null); // inventado
  assert.equal(horarioValido(null, livres), null);
  assert.equal(horarioValido("não sei", livres), null);
  assert.equal(listaDeHorarios(livres), "2026-12-22: 10:00 14:00\n2026-12-23: 10:00");
  // oferece horários de dias diferentes
  const dois = escolherHorarios(livres, 2);
  assert.equal(new Set(dois.map((h) => h.inicio.slice(0, 10))).size, 2);
  assert.match(formatarHorario(livres[0].inicio), /10:00/);
});

test("a escolha vira compromisso por função do banco; erro nunca vira confirmação falsa", () => {
  assert.match(sdr, /agenda_horarios_livres/);
  assert.match(sdr, /horarioValido\(decision\.horario_escolhido, livres\)/);
  assert.match(sdr, /rpc\("agenda_agendar"|"agenda_agendar"/);
  assert.match(sdr, /rpc\("agenda_cancelar"|"agenda_cancelar"/);
  assert.match(sdr, /"agenda_remarcar"/);
  assert.match(sdr, /Nunca confirmar o que não foi gravado/);
  assert.match(sdr, /Nunca invente link de reunião/);
  assert.doesNotMatch(sdr, /calendar\.google|calendar\/v3|meet\.google|hangoutsMeet/);
});

test("banco: conflito impedido, lembretes únicos e reunião move o Pipeline", () => {
  assert.match(migration, /exclude using gist/);
  assert.match(migration, /where \(status = 'agendado'\)/);
  assert.match(migration, /unique \(compromisso_id, tipo\)/);
  assert.match(migration, /on conflict \(compromisso_id, tipo\) do update/); // remarcar não duplica
  assert.match(migration, /wa_ai_move_lead_kanban\(p_org, p_lead_id, 'meeting'/);
  for (const tipo of ["d1", "h2", "m10", "m10_vendedor"])
    assert.ok(migration.includes(`'${tipo}'`));
  assert.match(migration, /interval '24 hours'/);
  assert.match(migration, /interval '2 hours'/);
  assert.match(migration, /interval '10 minutes'/);
  // cancelamento e descadastro param os lembretes e registram na conversa e no compromisso
  assert.match(migration, /motivo = 'reunião cancelada'/);
  assert.match(migration, /agenda_parar_lembretes_lead/);
  assert.match(migration, /agenda__historico/);
  // nenhuma escrita direta pelo navegador
  assert.doesNotMatch(migration, /for (insert|update|delete) to authenticated/);
});

test("descadastro para os lembretes nos dois caminhos (SDR e webhook)", () => {
  assert.match(sdr, /agenda_parar_lembretes_lead/);
  assert.match(ler("supabase/functions/_shared/wa-saida.ts"), /agenda_parar_lembretes_lead/);
});

test("textos dos lembretes: cliente (1 dia, 2 h confirmando, 10 min) e vendedor com Meet e convite", () => {
  const d = {
    quando: "2026-12-22T13:00:00.000Z",
    titulo: "Reunião",
    linkConversa: "https://x/c/1",
  };
  assert.match(textoDoLembrete("d1", d), /amanhã/);
  assert.match(textoDoLembrete("h2", d), /2 horas.*confirma/s);
  assert.match(textoDoLembrete("m10", d), /10 minutos.*tudo certo/s);
  const vendedor = textoDoLembrete("m10_vendedor", { ...d, empresa: "Acme" });
  assert.match(vendedor, /Google Meet/);
  assert.match(vendedor, /convite ao cliente pela conversa do sistema/);
  assert.match(vendedor, /https:\/\/x\/c\/1/);
  assert.doesNotMatch(vendedor, /\d{10,}/); // sem telefone
});

test("lembrete atrasado demais não sai", () => {
  const venc = "2026-12-22T12:00:00.000Z";
  const t = new Date(venc).getTime();
  assert.equal(aindaVale("m10", venc, t + 2 * 60_000), true);
  assert.equal(aindaVale("m10", venc, t + 30 * 60_000), false);
  assert.equal(aindaVale("d1", venc, t + 2 * 3600_000), true);
  assert.equal(aindaVale("d1", venc, t + 5 * 3600_000), false);
});

test("o cron dos lembretes só existe em ops, com a autorização do dono registrada, e o worker exige segredo", () => {
  const worker = ler("supabase/functions/agenda-lembretes/index.ts");
  assert.match(worker, /Não autorizado/);
  assert.match(worker, /\.eq\("status", "pendente"\)/);
  assert.match(worker, /whatsapp_opt_out/);
  assert.equal(/cron\.schedule/.test(migration), false);
  assert.match(
    ler("supabase/ops/agenda_lembretes_cron.sql"),
    /APLICADO EM PRODUÇÃO em 21\/12\/2026 com autorização do dono/,
  );
});
