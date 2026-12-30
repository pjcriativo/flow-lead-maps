import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  AMOSTRA_MINIMA,
  agrupar,
  estadoDoLead,
  sugestoes,
  NOS,
  REGRAS_PADRAO,
  RITMOS,
  type DiaPlano,
  assinatura,
  erroNasMensagens,
  esperaDoChip,
  estadoDoChip,
  mensagemPara,
  motivoDoFreio,
  motivoFora,
  planejarEnvios,
  regrasDoFluxo,
  ritmoEfetivo,
  tetoDoChipHoje,
} from "../../../src/lib/prospeccao.ts";
import { AGENTES_WA, promptDoTreinamento, treinamentoPadrao } from "../../../src/lib/wa-agentes.ts";
import { podeAtenderReceptivo } from "./receptivo.ts";

const inicio = Date.parse("2027-01-04T08:30:00-03:00");
const fim = Date.parse("2027-01-04T18:30:00-03:00");
const chip = (id: string, dias = 30) => ({ id, enviadosHoje: 0, diasComHistorico: dias });

test("intervalo é aleatório dentro da faixa, nunca fixo, com pausa longa por bloco", () => {
  const r = RITMOS.normal;
  const esperas = Array.from({ length: 30 }, (_, i) => esperaDoChip(r, "2027-01-04:a", i + 1));
  const curtas = esperas.filter((e) => e <= r.intervaloMaxS);
  const longas = esperas.filter((e) => e > r.intervaloMaxS);
  assert.ok(new Set(curtas).size > 10, "intervalos precisam variar");
  assert.ok(curtas.every((e) => e >= r.intervaloMinS));
  assert.ok(longas.length >= 2, "precisa haver pausa longa");
  assert.ok(longas.every((e) => e >= r.pausaMinS && e <= r.pausaMaxS));
  assert.equal(esperaDoChip(r, "2027-01-04:a", 3), esperaDoChip(r, "2027-01-04:a", 3));
});

test("o que não cabe no ritmo seguro sobra; o intervalo nunca é comprimido", () => {
  const plano = planejarEnvios(100, [chip("a"), chip("b")], inicio, fim, RITMOS.conservador, "d");
  assert.equal(plano.envios.length, 60, "conservador: 30 por número");
  assert.equal(plano.sobra, 40);
  for (const id of ["a", "b"]) {
    const horas = plano.envios.filter((e) => e.chipId === id).map((e) => e.em);
    for (let i = 1; i < horas.length; i++) {
      assert.ok(horas[i] - horas[i - 1] >= RITMOS.conservador.intervaloMinS * 1000);
    }
    assert.ok(horas.every((h) => h >= inicio && h <= fim));
  }
});

test("número sem histórico aquece: começa baixo e sobe", () => {
  assert.equal(tetoDoChipHoje(RITMOS.normal, 0), 20);
  assert.equal(tetoDoChipHoje(RITMOS.normal, 2), 30);
  assert.equal(tetoDoChipHoje(RITMOS.normal, 90), 40);
  assert.equal(planejarEnvios(50, [chip("a", 0)], inicio, fim, RITMOS.normal, "d").sobra, 30);
});

test("personalizado não permite intervalo zero, fixo ou teto acima do rodízio", () => {
  const r = ritmoEfetivo("personalizado", { intervaloMinS: 0, intervaloMaxS: 0, tetoChip: 999 });
  assert.equal(r.intervaloMinS, 90);
  assert.ok(r.intervaloMaxS >= r.intervaloMinS + 60);
  assert.equal(r.tetoChip, 40);
});

test("mensagem varia por empresa, tem saída fácil e não aceita link", () => {
  const ctx = { cidade: "Marília", servico: "sites", agente: "Ana", minhaEmpresa: "Studio" };
  const msgs = ["Clínica A", "Clínica B", "Clínica C", "Clínica D"].map((empresa) =>
    mensagemPara(REGRAS_PADRAO.mensagem, { ...ctx, empresa }),
  );
  assert.equal(new Set(msgs).size, msgs.length);
  for (const m of msgs) assert.match(m.split("\n\n")[1], /(não te escrevo|paro por aqui|encerro)/);
  assert.equal(erroNasMensagens(REGRAS_PADRAO), null);
  assert.match(erroNasMensagens({ ...REGRAS_PADRAO, mensagem: "veja www.exemplo.com" })!, /link/);
});

const autorizado = {
  whatsapp: "5514999994716",
  whatsapp_opt_in: true,
  whatsapp_opt_in_at: "2026-12-01T00:00:00Z",
  whatsapp_consent_source: "ficha",
  whatsapp_consent_purpose: "prospeccao",
};

test("contato coletado sem autorização não é abordado; descadastro vence tudo", () => {
  assert.equal(motivoFora({ whatsapp: "14999990000" }, REGRAS_PADRAO, []), "sem_autorizacao");
  assert.equal(motivoFora(autorizado, REGRAS_PADRAO, []), null);
  assert.equal(
    motivoFora({ ...autorizado, whatsapp_opt_out: true }, REGRAS_PADRAO, ["4716"]),
    "descadastrado",
  );
  assert.equal(
    motivoFora({ ...autorizado, last_contacted_at: "2026-12-01" }, REGRAS_PADRAO, []),
    "ja_abordado",
  );
});

test("modo de teste só libera o número informado", () => {
  const teste = ["14 99999-4716"];
  assert.equal(
    motivoFora({ ...autorizado, last_contacted_at: "2026-12-01" }, REGRAS_PADRAO, teste),
    null,
  );
  assert.equal(
    motivoFora({ ...autorizado, whatsapp: "5514988887777" }, REGRAS_PADRAO, teste),
    "fora_do_teste",
  );
});

test("editar um nó muda a regra executada, sempre dentro dos limites", () => {
  assert.equal(regrasDoFluxo({ apenasSemSite: true }).apenasSemSite, true);
  assert.equal(regrasDoFluxo({ followupTentativas: 50 }).followupTentativas, 2);
  assert.equal(regrasDoFluxo({ perguntas: ["a", "b", "c", "d"] }).perguntas.length, 3);
  assert.equal(
    motivoFora({ ...autorizado, website: "x" }, regrasDoFluxo({ apenasSemSite: true }), []),
    "fora_do_filtro",
  );
});

test("a assinatura da simulação muda com a semana, não com a pausa do dia", () => {
  const dia: DiaPlano = {
    diaSemana: 1,
    nicho: "Clínicas",
    cidade: "Marília",
    uf: "SP",
    quantidade: 50,
    servicoId: "s",
    janelaInicio: "08:30",
    janelaFim: "18:30",
    vendedorId: null,
    pausado: false,
  };
  const cfg = {
    ritmo: "normal" as const,
    chips: ["a"],
    agenteId: "g",
    mensagem: "oi",
    somenteNumeros: [],
  };
  const base = assinatura([dia], cfg);
  assert.equal(assinatura([{ ...dia, pausado: true }], cfg), base);
  assert.notEqual(assinatura([{ ...dia, quantidade: 100 }], cfg), base);
  assert.notEqual(assinatura([dia], { ...cfg, mensagem: "outra" }), base);
});

test("o freio dispara em erro repetido, pedidos para parar, queda de entrega e sem número", () => {
  const ok = {
    tentativasHoje: 20,
    errosHoje: 0,
    aceitosMaduros: 20,
    entreguesMaduros: 18,
    descadastrosHoje: 0,
    recusasHoje: 0,
    campanhaAutoPausada: null,
    chipsSaudaveis: 2,
  };
  assert.equal(motivoDoFreio(ok), null);
  assert.ok(motivoDoFreio({ ...ok, errosHoje: 6 }));
  assert.ok(motivoDoFreio({ ...ok, descadastrosHoje: 3 }));
  assert.ok(motivoDoFreio({ ...ok, entreguesMaduros: 5 }));
  assert.ok(motivoDoFreio({ ...ok, chipsSaudaveis: 0 }));
  assert.equal(
    estadoDoChip({
      naRotacao: true,
      conectado: true,
      saudavel: true,
      errosHoje: 0,
      descadastrosHoje: 0,
      diasComHistorico: 0,
      enviadosHoje: 0,
      ritmo: RITMOS.normal,
    }),
    "aquecendo",
  );
});

const ler = (p: string) => readFileSync(p, "utf8");

test("orquestrador: fonte paga só com a trava, sem conceder autorização, com travas de ativação", () => {
  const o = ler("supabase/functions/prospeccao-orquestrador/index.ts");
  // a única menção à fonte paga é a lista condicionada à autorização gravada e fora da simulação
  assert.equal(o.match(/["']apify["']/g)?.length, 1);
  assert.match(o, /!simular && c\.config\.fonte_paga \? \["apify"/);
  assert.doesNotMatch(o, /searchApify|buscar-redes/);
  assert.doesNotMatch(o, /whatsapp_opt_in:\s*true|wa_grant/);
  assert.match(o, /simulacao_assinatura !== assinaturaAtual/);
  assert.match(o, /\["painel", "leads", "relatorio"\]\.includes\(acao\)/);
  assert.doesNotMatch(o, /enviarTexto/, "quem envia é o worker, com as travas dele");
  const busca = ler("supabase/functions/search-leads/index.ts");
  assert.match(busca, /interno && body\.fonte !== "osm" && body\.fonte !== "geoapify"/);
  assert.match(busca, /!cfg\?\.fonte_paga/);
});

test("um único envio por dia e conta, e todos os nós têm definição", () => {
  assert.match(
    ler("supabase/migrations/202612300002_maquina_prospeccao.sql"),
    /unique \(org_id, data\)/,
  );
  assert.equal(new Set(NOS.map((n) => n.tipo)).size, 15);
});

test("etapa retirada do Canvas e filtros novos valem na execução", () => {
  const r = regrasDoFluxo({ exigirSite: true, exigirInstagram: true, agendarAtivo: false });
  assert.equal(r.agendarAtivo, false);
  assert.equal(r.qualificarAtivo, true);
  assert.equal(r.aoInteresse, "ia");
  const lead = {
    whatsapp: "5514999990000",
    whatsapp_opt_in: true,
    whatsapp_opt_in_at: "2027-01-01",
    whatsapp_consent_source: "teste",
    whatsapp_consent_purpose: "teste",
  };
  assert.equal(motivoFora(lead, r, []), "fora_do_filtro");
  assert.equal(motivoFora({ ...lead, website: "x", instagram_url: "y" }, r, []), null);
  // ramos escritos a partir das regras
  const decisao = NOS.find((n) => n.tipo === "decisao")!.ramos!(r);
  assert.equal(decisao[0].entao, "Avisar");
});

test("descanso libera quem foi abordado só depois do período", () => {
  const antigo = {
    whatsapp: "5514999990000",
    last_contacted_at: new Date(Date.now() - 100 * 86400_000).toISOString(),
  };
  assert.equal(motivoFora(antigo, regrasDoFluxo({}), []), "ja_abordado");
  assert.equal(motivoFora(antigo, regrasDoFluxo({ descansoDias: 90 }), []), "sem_autorizacao");
});

test("cada lead tem um estado único, na ordem do que mais pesa", () => {
  const base = {
    optOut: false,
    statusPipeline: "new",
    jaContatadoAntes: false,
    enviado: false,
    retomadas: 0,
    respostas: 0,
    respostasDaIa: 0,
    humanoNaConversa: false,
    reuniaoFutura: false,
    motivoFora: "sem_autorizacao" as const,
  };
  assert.equal(estadoDoLead(base).estado, "captado");
  assert.equal(estadoDoLead({ ...base, motivoFora: null }).estado, "pronto");
  assert.equal(estadoDoLead({ ...base, enviado: true, retomadas: 1 }).estado, "sem_resposta");
  assert.equal(
    estadoDoLead({ ...base, enviado: true, respostas: 1, respostasDaIa: 1 }).estado,
    "em_qualificacao",
  );
  assert.equal(estadoDoLead({ ...base, humanoNaConversa: true }).comando, "vendedor");
  assert.equal(
    estadoDoLead({ ...base, reuniaoFutura: true, optOut: true }).estado,
    "descadastrado",
  );
});

test("sugestão só aparece com amostra suficiente", () => {
  const linha = (nicho: string, respondeu: boolean) => ({
    nicho,
    servico: "s",
    cidade: "c",
    vendedor: "v",
    data: "2027-01-04",
    captado: true,
    abordado: true,
    respondeu,
    qualificado: false,
    reuniao: false,
    descadastrou: false,
    horaEnvio: 9,
  });
  assert.deepEqual(sugestoes([linha("dentista", true)]), { nichos: [], melhorHora: null });
  const muitas = Array.from({ length: AMOSTRA_MINIMA }, (_, i) => linha("dentista", i < 5));
  assert.equal(sugestoes(muitas).nichos[0].taxaResposta, 25);
  assert.equal(sugestoes(muitas).melhorHora, 9);
  assert.equal(agrupar(muitas, "nicho")[0].responderam, 5);
});

test("receptivo só assume conversa nova, começada pela pessoa e dentro do modo de teste", () => {
  const nova = {
    ai_enabled: false,
    ai_paused: false,
    ai_turns_count: 0,
    campanha_id: null,
    last_outbound_at: null,
    atendimento_humano_desde: null,
    normalized_phone: "5514999994716",
  };
  assert.equal(podeAtenderReceptivo(nova, [], []), true);
  assert.equal(podeAtenderReceptivo(nova, ["14999994716"], []), true);
  assert.equal(podeAtenderReceptivo(nova, ["14999990000"], []), false);
  assert.equal(podeAtenderReceptivo(nova, [], ["14999994716"]), false);
  assert.equal(podeAtenderReceptivo({ ...nova, last_outbound_at: "2027-01-01" }, [], []), false);
  assert.equal(podeAtenderReceptivo({ ...nova, campanha_id: "x" }, [], []), false);
  assert.equal(podeAtenderReceptivo({ ...nova, ai_paused: true }, [], []), false);
});

test("o roteiro salvo entra no treinamento que o agente usa", () => {
  const agente = AGENTES_WA[1];
  const campos = { ...treinamentoPadrao(agente), roteiro: "Perguntar pela agenda primeiro." };
  assert.match(promptDoTreinamento(agente, campos), /Perguntar pela agenda primeiro\./);
  assert.doesNotMatch(promptDoTreinamento(agente, treinamentoPadrao(agente)), /Roteiro da empresa/);
});

test("fonte paga: desligada por padrão, só administrador liga e a simulação nunca usa", () => {
  const sql = readFileSync("supabase/migrations/202612300003_prospeccao_completa.sql", "utf8");
  assert.match(sql, /fonte_paga boolean not null default false/);
  assert.match(sql, /receptivo_ativo boolean not null default false/);
  const orq = readFileSync("supabase/functions/prospeccao-orquestrador/index.ts", "utf8");
  assert.match(orq, /!auth\.isSuperAdmin/);
  assert.match(orq, /!simular && c\.config\.fonte_paga/);
  const busca = readFileSync("supabase/functions/search-leads/index.ts", "utf8");
  assert.match(busca, /gasto \+ maximo > Number\(cfg\.teto_usd_mes\)/);
});
