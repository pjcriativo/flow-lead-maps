import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const fonte = readFileSync("supabase/functions/wa-ai-sdr/index.ts", "utf8");

test("wa-ai-sdr não autoriza a partir de token cuja assinatura ninguém conferiu", () => {
  assert.doesNotMatch(fonte, /atob\(/);
  assert.doesNotMatch(fonte, /role\s*===\s*"service_role"/);
  assert.match(fonte, /authHeader === `Bearer \$\{serviceRole\}`/);
});
