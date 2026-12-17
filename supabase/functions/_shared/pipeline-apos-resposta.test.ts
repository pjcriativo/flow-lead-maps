import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo: string) => readFileSync(arquivo, "utf-8");
const migration = ler("supabase/migrations/202612170003_pipeline_apos_resposta.sql");

test("o quadro e a contagem só trazem quem entrou no Pipeline e não está em nutrição", () => {
  const consulta = ler("src/lib/pipeline-query.ts");
  assert.match(consulta, /\.not\("pipeline_em", "is", null\)\.neq\("status", "nurture"\)/);
  assert.match(consulta, /applyPlan\(noPipeline\(leadsQuery\(\)\)/);
  assert.match(migration, /where l\.pipeline_em is not null\s+and l\.status <> 'nurture'/);
});

test("disparo e busca não colocam ninguém no Pipeline; resposta, proposta e pessoa colocam", () => {
  for (const funcao of ["wa-send-worker", "search-leads", "buscar-redes", "automacao-rodar"]) {
    assert.doesNotMatch(ler(`supabase/functions/${funcao}/index.ts`), /pipeline_em/);
  }
  assert.match(migration, /new\.direcao = 'in' and new\.lead_id is not null/);
  assert.match(migration, /after insert on public\.propostas/);
  assert.match(ler("src/lib/leads-api.ts"), /pipeline_em: now,/);
});
