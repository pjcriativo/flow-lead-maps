import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const wa = readFileSync(new URL("./wa.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("buscar o chip carrega o cofre da Evolution antes de qualquer envio", () => {
  const corpo = wa.slice(wa.indexOf("export async function instanciaDaOrgComToken"));
  const funcao = corpo.slice(0, corpo.indexOf("\n}\n"));
  assert.match(funcao, /await inicializarCofreWa\(admin\)/);
});
