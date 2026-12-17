import assert from "node:assert/strict";
import test from "node:test";
import { variantesTelefoneBr } from "./whatsapp-conversation.ts";

test("celular brasileiro com e sem o 9 é o mesmo contato", () => {
  assert.deepEqual(variantesTelefoneBr("55 (41) 99784-4716"), ["5541997844716", "554197844716"]);
  assert.deepEqual(variantesTelefoneBr("554197844716"), ["554197844716", "5541997844716"]);
});

test("fixo e número estrangeiro não ganham nem perdem dígito", () => {
  assert.deepEqual(variantesTelefoneBr("554133334444"), ["554133334444"]);
  assert.deepEqual(variantesTelefoneBr("14155552671"), ["14155552671"]);
});
