import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  autoMapLeadColumns,
  buildLeadImportRows,
  buildLeadImportTemplateCsv,
  parseLeadsCsv,
} from "../src/lib/leads-import-parser.ts";

test("parseLeadsCsv detects semicolon, comma and tab delimiters with BOM and quotes", () => {
  const semi = "\uFEFFEmpresa;Contato;WhatsApp;E-mail\r\n\"Clínica A; Matriz\";Ana;5511999990000;ANA@TEST.COM\r\n";
  const parsedSemi = parseLeadsCsv(semi);
  assert.equal(parsedSemi.delimiter, ";");
  assert.deepEqual(parsedSemi.headers, ["Empresa", "Contato", "WhatsApp", "E-mail"]);
  assert.deepEqual(parsedSemi.rows, [["Clínica A; Matriz", "Ana", "5511999990000", "ANA@TEST.COM"]]);

  const comma = 'Company,Phone,City,State\n"Acme, Inc.",11988887777,São Paulo,sp\n';
  const parsedComma = parseLeadsCsv(comma);
  assert.equal(parsedComma.delimiter, ",");
  assert.deepEqual(parsedComma.rows, [["Acme, Inc.", "11988887777", "São Paulo", "sp"]]);

  const empty = parseLeadsCsv("   \n  ");
  assert.deepEqual(empty.headers, []);
  assert.deepEqual(empty.rows, []);
});

test("autoMapLeadColumns maps Portuguese and English headers without duplicates", () => {
  const mapping = autoMapLeadColumns([
    "Empresa",
    "Responsável",
    "Telefone",
    "WhatsApp",
    "E-mail",
    "Site",
    "Nicho",
    "Cidade",
    "UF",
    "Endereço",
    "Obs",
    "Coluna Extra",
  ]);
  assert.deepEqual(mapping, {
    0: "business_name",
    1: "owner_name",
    2: "phone",
    3: "whatsapp",
    4: "email",
    5: "website",
    6: "category",
    7: "city",
    8: "state",
    9: "address",
    10: "notes",
    11: "ignore",
  });
});

test("buildLeadImportRows skips rows without business_name and normalizes email/state", () => {
  const mapping = {
    0: "business_name",
    1: "email",
    2: "state",
    3: "whatsapp",
  };
  const { valid, skipped } = buildLeadImportRows(
    [
      ["Padaria Central", "  CONTATO@PADARIA.COM ", "sp ", "5511912345678"],
      ["   ", "semnome@test.com", "rj", "5521912345678"],
    ],
    mapping,
  );
  assert.equal(skipped, 1);
  assert.equal(valid.length, 1);
  assert.equal(valid[0].business_name, "Padaria Central");
  assert.equal(valid[0].email, "contato@padaria.com");
  assert.equal(valid[0].state, "SP");
  assert.equal(valid[0].whatsapp, "5511912345678");
});

test("buildLeadImportTemplateCsv produces a valid CSV round-trip", () => {
  const csv = buildLeadImportTemplateCsv();
  const parsed = parseLeadsCsv(csv);
  assert.equal(parsed.headers[0], "Empresa");
  assert.equal(parsed.rows.length, 1);
  const mapping = autoMapLeadColumns(parsed.headers);
  const { valid, skipped } = buildLeadImportRows(parsed.rows, mapping);
  assert.equal(skipped, 0);
  assert.equal(valid.length, 1);
  assert.equal(valid[0].business_name, "Clínica Exemplo");
});

test("LeadsPremiumView wires Importar button, Bulk Enviar mensagem, and dialogs", () => {
  const view = readFileSync("src/components/leads-premium/LeadsPremiumView.tsx", "utf8");
  const table = readFileSync("src/components/leads-premium/LeadsTable.tsx", "utf8");
  assert.match(view, /onImport=\{\(\) => setImportOpen\(true\)\}/);
  assert.match(view, /onSendMessageSelected=\{\(\) => setBulkMessageOpen\(true\)\}/);
  assert.match(view, /<LeadImportDialog/);
  assert.match(view, /<LeadBulkMessageDialog/);
  assert.match(table, /onClick=\{onSendMessageSelected\}/);
});

test("wa_prepare_campaign migration substitutes all 4 template variables", () => {
  const sql = readFileSync(
    "supabase/migrations/202612100001_wa_prepare_campaign_variables.sql",
    "utf8",
  );
  for (const variable of ["{nome}", "{empresa}", "{cargo}", "{telefone}"]) {
    assert.ok(sql.includes(variable), `missing variable ${variable} in wa_prepare_campaign`);
  }
});

test("PipelinePremiumView enables Lista mode with Mover etapa, Trocar responsavel and Excluir", () => {
  const header = readFileSync("src/components/pipeline-premium/PipelineHeader.tsx", "utf8");
  const listView = readFileSync("src/components/pipeline-premium/PipelineListView.tsx", "utf8");
  const pipelineView = readFileSync(
    "src/components/pipeline-premium/PipelinePremiumView.tsx",
    "utf8",
  );
  assert.match(header, /onClick=\{\(\) => onViewModeChange\("lista"\)\}/);
  assert.match(pipelineView, /viewMode === "lista"/);
  assert.match(pipelineView, /<PipelineListView/);
  assert.match(listView, /Mover etapa/);
  assert.match(listView, /Trocar responsável/);
  assert.match(listView, /Excluir/);
});

test("HelpTip supports hover and click and covers all core modules", () => {
  const helpTip = readFileSync("src/components/ui/help-tip.tsx", "utf8");
  const tutorials = readFileSync("src/lib/help-tutorials.ts", "utf8");
  const importDialog = readFileSync("src/components/leads-premium/LeadImportDialog.tsx", "utf8");
  assert.match(helpTip, /onMouseEnter=/);
  assert.match(helpTip, /onMouseLeave=/);
  assert.match(helpTip, /onClick=/);
  for (const id of [
    "home_visao_geral",
    "leads_central",
    "leads_importar",
    "leads_disparo_lote",
    "listas_gestao",
    "pipeline_visao",
    "pipeline_lista_massa",
    "maps_busca",
    "agentes_orquestrador",
    "propostas_central",
    "contratos_central",
    "campanhas_central",
    "financeiro_central",
  ]) {
    assert.ok(tutorials.includes(`${id}:`), `missing tutorial ${id}`);
  }
  assert.match(importDialog, /Puxar Lista Interna/);
  assert.match(importDialog, /handlePullInternal/);
});
