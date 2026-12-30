// Falhas do teste de 30/12: cada caso reproduz o que aconteceu em produção.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agrupar,
  ehChipDoTeste,
  motivoFora,
  REGRAS_PADRAO,
  respondeuDepois,
  type LinhaRelatorio,
} from "../../../src/lib/prospeccao.ts";
import { SEM_PRECOS as SEM_PRECOS_TELA } from "../../../src/lib/wa-agentes.ts";
import { contextoDeAgenda } from "./wa-agenda.ts";
import { juntarTreinamentoEServico, SEM_PRECOS } from "./wa-prompt.ts";
import { exigeAtendimentoHumano } from "./wa-sdr-direto.ts";

const ler = (caminho: string) => readFileSync(caminho, "utf8").replace(/\r\n/g, "\n");

describe("conversa criada no envio", () => {
  it("usa só status e origem que o banco aceita", () => {
    const worker = ler("supabase/functions/wa-send-worker/index.ts");
    const insercao = worker.slice(worker.indexOf('.from("wa_conversas")\n              .insert('));
    const bloco = insercao.slice(0, insercao.indexOf(".single()"));
    assert.ok(bloco.includes('status: "waiting_contact"'));
    assert.ok(bloco.includes('origin: "whatsapp"'));
  });
});

describe("frases do teste", () => {
  it("preço transfere para o vendedor", () => {
    assert.equal(exigeAtendimentoHumano("E quanto custa esse site com agendamento?"), true);
  });
  it("pedido de reunião abre a agenda", () => {
    const texto = "Podemos marcar uma reunião amanhã, quinta-feira, às 10:00?";
    assert.equal(contextoDeAgenda(texto, []), true);
  });
});

describe("modo de teste", () => {
  const teste = ["5541997844716"];
  it("o número de teste é o cliente e nunca envia", () => {
    assert.equal(ehChipDoTeste("554197844716", teste), true);
    assert.equal(ehChipDoTeste("554197844998", teste), false);
    assert.equal(ehChipDoTeste("554197844716", []), false);
  });
  it("continua exigindo autorização e respeitando descadastro", () => {
    const lead = { whatsapp: "554197844716", whatsapp_opt_out: true };
    assert.equal(motivoFora(lead, REGRAS_PADRAO, teste), "descadastrado");
    assert.equal(motivoFora({ whatsapp: "554197844716" }, REGRAS_PADRAO, teste), "sem_autorizacao");
  });
});

describe("números coerentes", () => {
  it("só conta resposta depois da abordagem", () => {
    assert.equal(respondeuDepois(["2026-12-24T10:00:00Z"], "2026-12-30T16:56:00Z"), false);
    assert.equal(respondeuDepois(["2026-12-30T17:01:00Z"], "2026-12-30T16:56:00Z"), true);
  });
  it("responderam nunca passa de abordados", () => {
    const linha = (abordado: boolean): LinhaRelatorio => ({
      nicho: "a",
      servico: "b",
      cidade: "c",
      vendedor: "d",
      data: "2026-12-30",
      captado: true,
      abordado,
      respondeu: true,
      qualificado: false,
      reuniao: false,
      descadastrou: false,
      horaEnvio: null,
    });
    const [g] = agrupar([linha(true), linha(false), linha(false)], "nicho");
    assert.deepEqual([g.abordados, g.responderam], [1, 1]);
  });
});

describe("prompt sem contradição", () => {
  it("tira o 'sem preços' quando o serviço do dia tem preço", () => {
    assert.equal(SEM_PRECOS, SEM_PRECOS_TELA);
    const campanha = "Preço cadastrado (única fonte de valores): R$ 1.500.";
    const junto = juntarTreinamentoEServico(`Oferta: x\n${SEM_PRECOS}\nNunca: y`, campanha);
    assert.ok(!junto.includes(SEM_PRECOS));
    assert.ok(juntarTreinamentoEServico(SEM_PRECOS, "Sem preço").includes(SEM_PRECOS));
  });
});
