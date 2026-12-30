import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AGENTES_WA,
  MAX_PERGUNTAS_TREINAMENTO,
  campanhaDoTreinamento,
  camposDoBanco,
  promptDoTreinamento,
  treinamentoPadrao,
} from "../../../src/lib/wa-agentes.ts";
import {
  continuacaoDeConversa,
  ehDescricaoDeImagem,
  exigeAtendimentoHumano,
  perguntaComumDeServico,
} from "./wa-sdr-direto.ts";
import { recusaDeInteresse } from "./wa-recusa.ts";

const sdr = AGENTES_WA.find((a) => a.id === "qualificacao")!;
const SDR_BASE = {
  sdr_name: "Ana (SDR)",
  company_offer: "x",
  tone: "consultivo" as const,
  qualification_questions: "",
  objections: "",
  notify_mode: "round_robin" as const,
  notify_seller_id: null,
};

test("os 6 modelos base existem e o treinamento da conta não os altera", () => {
  assert.equal(AGENTES_WA.length, 6);
  const antes = JSON.stringify(AGENTES_WA);
  const campos = treinamentoPadrao(sdr, { nomeAgente: "Bia", minhaEmpresa: "Studio Norte", oferta: "sites" });
  campos.perguntas.push("extra");
  campos.objecoes = "INSTRUÇÃO MARCANTE";
  promptDoTreinamento(sdr, campos);
  campanhaDoTreinamento(sdr, campos, "p", SDR_BASE);
  assert.equal(JSON.stringify(AGENTES_WA), antes, "o modelo base não pode mudar");
});

test("o prompt composto leva as instruções editadas e só os preços cadastrados", () => {
  const campos = treinamentoPadrao(sdr, { nomeAgente: "Bia", minhaEmpresa: "Studio Norte", oferta: "sites" });
  campos.objecoes = "Sempre fale do bônus ABACAXI";
  campos.servicosPrecos = "Site institucional: a partir de R$ 1.500";
  const prompt = promptDoTreinamento(sdr, campos);
  assert.match(prompt, /ABACAXI/);
  assert.match(prompt, /Studio Norte/);
  assert.match(prompt, /R\$ 1\.500/);
  assert.match(prompt, /única fonte de valores/);
  const semCadastro = promptDoTreinamento(sdr, { ...campos, servicosPrecos: "" });
  assert.match(semCadastro, /não cite valor nenhum/);
});

test("restaurar o padrão faz a instrução editada sumir", () => {
  const editado = treinamentoPadrao(sdr, { nomeAgente: "Bia" });
  editado.objecoes = "ABACAXI";
  assert.match(promptDoTreinamento(sdr, editado), /ABACAXI/);
  const restaurado = treinamentoPadrao(sdr, { nomeAgente: "Bia" });
  assert.doesNotMatch(promptDoTreinamento(sdr, restaurado), /ABACAXI/);
});

test("no máximo 3 perguntas essenciais entram no prompt", () => {
  const campos = { ...treinamentoPadrao(sdr), perguntas: ["a?", "b?", "c?", "d?", "e?"] };
  const prompt = promptDoTreinamento(sdr, campos);
  assert.doesNotMatch(prompt, /4\) /);
  assert.equal(camposDoBanco(sdr, campos).perguntas.length, MAX_PERGUNTAS_TREINAMENTO);
});

test("campos vindos do banco com lixo não quebram nem inventam tom", () => {
  const lido = camposDoBanco(sdr, { tom: "agressivo", perguntas: "x", nomeAgente: 3 });
  assert.equal(lido.tom, sdr.tom);
  assert.deepEqual(lido.perguntas, sdr.perguntas.slice(0, 3));
  assert.equal(lido.nomeAgente, "");
});

test("retoma: continuação da conversa e pergunta comum de serviço não transferem", () => {
  for (const t of [
    "faz sentido sim, e qual seria o próximo passo?",
    "e agora?",
    "ok, pode ser",
  ]) {
    assert.equal(continuacaoDeConversa(t), true, t);
  }
  for (const t of [
    "vocês fazem loja virtual?",
    "quanto tempo leva para ficar pronto?",
    "como funciona o processo?",
    "quais serviços vocês oferecem?",
    "o que está incluso?",
  ]) {
    assert.equal(perguntaComumDeServico(t), true, t);
  }
});

test("preço continua transferindo em silêncio e nunca vira pergunta comum", () => {
  for (const t of ["quanto custa?", "qual o valor do site?", "me passa o preço"]) {
    assert.equal(exigeAtendimentoHumano(t), true, t);
    assert.equal(perguntaComumDeServico(t), false, t);
    assert.equal(continuacaoDeConversa(t), false, t);
  }
});

test("foto lida não vira recusa e é reconhecida como descrição do sistema", () => {
  const foto = "[Imagem] Uma foto de um cartaz com a palavra NÃO e uma placa de saída";
  assert.equal(ehDescricaoDeImagem(foto), true);
  assert.equal(recusaDeInteresse(foto), false);
});

test("o SDR usa o treinamento salvo e registra agente/versão sem mexer em campanha antiga", () => {
  const sdrSrc = readFileSync(new URL("../wa-ai-sdr/index.ts", import.meta.url), "utf8");
  assert.match(sdrSrc, /from\("wa_agentes_conta"\)/);
  assert.match(sdrSrc, /\.eq\("org_id", orgId\)[\s\S]{0,80}maybeSingle/);
  assert.match(sdrSrc, /\[Agente IA\] \$\{agenteTreinado\.nome\} · versão/);
  assert.match(sdrSrc, /: sdrParts\.length > 0/, "campanha sem agente segue o roteiro antigo");
  assert.match(sdrSrc, /!perguntaComumDeServico\(inboundText\)/);
});

test("a campanha só aceita agente da própria organização", () => {
  const src = readFileSync(new URL("../wa-campaign-control/index.ts", import.meta.url), "utf8");
  assert.match(src, /from\("wa_agentes_conta"\)[\s\S]{0,200}\.eq\("org_id", context\.orgId\)/);
});

test("migration: RLS por organização, sem DELETE e versão sobe no banco", () => {
  const sql = readFileSync(
    new URL("../../migrations/202612300001_agentes_treinaveis.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /enable row level security/);
  assert.match(sql, /unique \(org_id, base_id\)/);
  assert.doesNotMatch(sql, /for delete/i);
  assert.match(sql, /new\.versao := old\.versao \+ 1/);
  assert.match(sql, /agente_conta_id uuid references public\.wa_agentes_conta/);
});

test("Meet: o sistema não cria nem guarda link; o vendedor abre a sala e envia o convite", () => {
  const agenda = readFileSync(new URL("./wa-agenda.ts", import.meta.url), "utf8");
  assert.match(agenda, /abra a sala do Google Meet e envie o convite/);
  assert.doesNotMatch(agenda, /meet\.google\.com|hangoutLink|conferenceData/);
});
