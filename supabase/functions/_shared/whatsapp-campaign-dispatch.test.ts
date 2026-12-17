import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { mensagemDaEdge } from "../../../src/lib/edge-error.ts";

const migrations = new URL("../../migrations/", import.meta.url);

test("a preparação da fila enxerga o pgcrypto depois da última redefinição", () => {
  let precisaDeExtensions = false;
  for (const file of readdirSync(migrations).sort()) {
    const sql = readFileSync(new URL(file, migrations), "utf8");
    if (/create or replace function public\.wa_prepare_campaign\(/i.test(sql)) {
      precisaDeExtensions = /[^.\w]digest\(/.test(sql);
    }
    if (
      /alter function public\.wa_prepare_campaign\([^)]*\)\s*set search_path = public, extensions/i.test(
        sql,
      )
    ) {
      precisaDeExtensions = false;
    }
  }
  assert.equal(precisaDeExtensions, false);
});

test("o motivo devolvido pela Edge chega à tela no lugar do erro genérico", async () => {
  const falha = (body: string) => ({
    message: "Edge Function returned a non-2xx status code",
    context: new Response(body, { status: 409 }),
  });
  assert.equal(
    await mensagemDaEdge(falha('{"error":"Nenhum número conectado."}'), "padrão"),
    "Nenhum número conectado.",
  );
  assert.equal(await mensagemDaEdge(falha("<html>"), "padrão"), "padrão");
  assert.equal(await mensagemDaEdge(new Error("rede"), "padrão"), "padrão");
});
