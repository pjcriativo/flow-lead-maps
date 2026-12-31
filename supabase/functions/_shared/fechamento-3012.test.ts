import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alertasVigentes,
  conversaArquivada,
  emLotes,
  papelDoNumero,
  resumoDoRodizio,
  STATUS_ENVIADO,
  type NumeroDoRodizio,
} from "../../../src/lib/wa-visao.ts";

const numero = (p: Partial<NumeroDoRodizio>): NumeroDoRodizio => ({
  final: "4998",
  funcao: "disparo",
  conectado: true,
  naProspeccao: true,
  clienteDeTeste: false,
  ...p,
});

test("rodízio: o resumo diz quais finais entram em cada âmbito", () => {
  const numeros = [
    numero({}),
    numero({ final: "4716", naProspeccao: false, clienteDeTeste: true }),
  ];
  assert.equal(
    resumoDoRodizio(numeros),
    "Prospecção automática: 1 (final 4998). Campanhas manuais: 2 (final 4998, 4716).",
  );
  assert.match(papelDoNumero(numeros[1]), /cliente do modo de teste.*campanhas manuais/);
});

test("rodízio: número desconectado ou só de conversa não aparece disparando", () => {
  assert.match(papelDoNumero(numero({ conectado: false })), /não envia/);
  assert.match(papelDoNumero(numero({ funcao: "conversa" })), /Só conversa/);
  assert.match(resumoDoRodizio([numero({ conectado: false })]), /nenhum.*nenhum/);
});

test("aviso de falta de chip saudável sai quando a saúde volta, os outros ficam", () => {
  const alertas = [{ tipo: "sem_chip" }, { tipo: "rotacao" }];
  const saudavel = {
    funcao: "disparo",
    provider_status: "connected",
    operational_health: "healthy",
  };
  assert.deepEqual(alertasVigentes(alertas, [saudavel]), [{ tipo: "rotacao" }]);
  assert.deepEqual(alertasVigentes(alertas, [{ ...saudavel, operational_health: "x" }]), alertas);
});

test("conversa arquivada ou de número removido é histórico", () => {
  assert.equal(conversaArquivada({ status: "archived" }), true);
  assert.equal(conversaArquivada({ status: "in_progress", instancia: { arquivada: true } }), true);
  assert.equal(conversaArquivada({ status: "in_progress", instancia: null }), false);
});

test("falha e fila não contam como enviada; exclusão em massa vai em lotes", () => {
  assert.ok(!STATUS_ENVIADO.includes("failed") && !STATUS_ENVIADO.includes("queued"));
  assert.deepEqual(
    emLotes(
      Array.from({ length: 250 }, (_, i) => i),
      100,
    ).map((l) => l.length),
    [100, 100, 50],
  );
});
