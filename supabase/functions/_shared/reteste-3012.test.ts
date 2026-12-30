import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { agrupar, mensagemPara, type LinhaRelatorio } from "../../../src/lib/prospeccao.ts";
import { mascararTelefones, revisarResposta } from "./wa-sdr-direto.ts";

const ler = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const orquestrador = ler("../prospeccao-orquestrador/index.ts");

describe("modo de teste não capta", () => {
  it("a trava fica dentro da própria chamada de busca", () => {
    assert.match(
      orquestrador,
      /async function chamarBusca\([\s\S]{0,400}?!simular && c\.config\.somente_numeros\?\.length\) \{\s+throw/,
    );
  });
  it("captados conta só quem foi trazido pela busca, igual nas três telas", () => {
    const linha = (captado: boolean): LinhaRelatorio => ({
      nicho: "a",
      servico: "b",
      cidade: "c",
      vendedor: "d",
      data: "2026-12-30",
      captado,
      abordado: !captado,
      respondeu: false,
      qualificado: false,
      reuniao: false,
      descadastrou: false,
      horaEnvio: null,
    });
    const [g] = agrupar([linha(true), linha(true), linha(false)], "data");
    assert.deepEqual([g.captados, g.abordados], [2, 1]);
    assert.match(orquestrador, /captados: linhasHoje\.filter\(\(l\) => l\.captado\)\.length/);
  });
});

describe("respostas do reteste", () => {
  const audio =
    "Oi, eu tenho uma clínica odontológica em Curitiba e queria saber se vocês fazem site com agendamento online para os pacientes.";

  it("áudio sem pergunta de preço: sai sem valor e sem especialista", () => {
    const r = revisarResposta(
      audio,
      "Sim, oferecemos site com agendamento para clínicas, com agenda on-line para os pacientes, e o bônus ABACAXI está incluído. O investimento é R$ 1.500; posso encaminhar sua dúvida sobre o funcionamento e os avisos das marcações a um especialista.",
    );
    assert.equal(r.transferir, undefined);
    assert.match(r.reply, /ABACAXI está incluído\.$/);
    assert.doesNotMatch(r.reply, /R\$|especialista/);
  });

  it("dúvida de celular e avisos não é empurrada para especialista", () => {
    const r = revisarResposta(
      "O site funciona bem no telemóvel dos pacientes e avisa a clínica de cada marcação?",
      "Sim, o site oferece agenda on-line; os detalhes sobre os avisos precisam ser confirmados por um especialista. Também inclui o bônus ABACAXI. Posso encaminhar sua dúvida para uma pessoa da equipe?",
    );
    assert.equal(r.reply, "Sim, o site oferece agenda on-line. Também inclui o bônus ABACAXI.");
  });

  it("se sobrar nada, responde com o serviço cadastrado", () => {
    const r = revisarResposta("funciona no celular?", "Um especialista vai confirmar isso.", {
      entrega: "Site com agenda on-line.",
    });
    assert.equal(r.reply, "Sobre o serviço: Site com agenda on-line.");
  });

  it("valor respondendo a pergunta sobre preço vira transferência silenciosa", () => {
    const r = revisarResposta("e o valor?", "Fica R$ 1.500.");
    assert.ok(r.transferir);
  });

  it("resposta limpa não é alterada", () => {
    const texto = "Ótimo!\nPosso marcar uma conversa amanhã?";
    assert.equal(revisarResposta("tenho interesse", texto).reply, texto);
  });

  it("alerta esconde o telefone, mas mantém data e hora", () => {
    assert.equal(
      mascararTelefones("me chama no +55 41 99784-4716"),
      "me chama no [telefone oculto]",
    );
    assert.equal(mascararTelefones("31/12/2026 às 10:00"), "31/12/2026 às 10:00");
  });
});

describe("texto exato e descadastro", () => {
  const ctx = { cidade: "Curitiba", servico: "site", agente: "", minhaEmpresa: "Flow" };

  it("não soma parágrafo de saída quando o texto já oferece uma", () => {
    const modelo = "Olá! Posso perguntar algo? Se não quiser receber mensagens, responda sair.";
    assert.doesNotMatch(mensagemPara(modelo, { ...ctx, empresa: "Clínica A" }), /\n\n/);
    const sem = "Olá! Seus pacientes conseguem marcar sem sair de casa?";
    assert.match(mensagemPara(sem, { ...ctx, empresa: "Clínica A" }), /\n\n/);
  });

  it("simulação e disparo montam o texto pela mesma função", () => {
    assert.equal(orquestrador.match(/textoDoEnvio\(/g)?.length, 4);
  });

  it("descadastro revoga o consentimento no banco", () => {
    const sql = ler("../../migrations/202612300005_descadastro_revoga_consentimento.sql");
    assert.match(sql, /new\.whatsapp_opt_in := false/);
  });
});
