import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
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

test("orquestrador: sem fonte paga, sem conceder autorização, com travas de ativação", () => {
  const o = ler("supabase/functions/prospeccao-orquestrador/index.ts");
  assert.doesNotMatch(o, /["']apify["']|searchApify|buscar-redes/);
  assert.doesNotMatch(o, /whatsapp_opt_in:\s*true|wa_grant/);
  assert.match(o, /simulacao_assinatura !== assinaturaAtual/);
  assert.match(o, /acao === "painel" \? "view_dashboard" : "manage_campaigns"/);
  assert.doesNotMatch(o, /enviarTexto/, "quem envia é o worker, com as travas dele");
  const busca = ler("supabase/functions/search-leads/index.ts");
  assert.match(busca, /interno && body\.fonte !== "osm" && body\.fonte !== "geoapify"/);
});

test("um único envio por dia e conta, e todos os nós têm definição", () => {
  assert.match(
    ler("supabase/migrations/202612300002_maquina_prospeccao.sql"),
    /unique \(org_id, data\)/,
  );
  assert.equal(new Set(NOS.map((n) => n.tipo)).size, 15);
});
