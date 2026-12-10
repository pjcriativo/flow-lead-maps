export type LeadImportField =
  | "business_name"
  | "owner_name"
  | "phone"
  | "whatsapp"
  | "email"
  | "website"
  | "category"
  | "city"
  | "state"
  | "address"
  | "notes";

export type ParsedCsvResult = {
  headers: string[];
  rows: string[][];
  delimiter: "," | ";" | "\t";
};

export type LeadColumnMapping = Record<number, LeadImportField | "ignore">;

export type LeadImportRowInput = {
  business_name: string;
  owner_name?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  website?: string | null;
  category?: string | null;
  city?: string | null;
  state?: string | null;
  address?: string | null;
  notes?: string | null;
};

const HEADER_ALIASES: Record<LeadImportField, RegExp[]> = {
  business_name: [
    /^empresa$/i,
    /^nome(\s+da)?\s*(empresa|neg[oó]cio|fantasia)?$/i,
    /^raz[aã]o\s*social$/i,
    /^business[_\s-]*name$/i,
    /^company$/i,
    /^lead$/i,
  ],
  owner_name: [
    /^contato$/i,
    /^respons[aá]vel$/i,
    /^dono$/i,
    /^propriet[aá]rio$/i,
    /^owner[_\s-]*name$/i,
    /^contact[_\s-]*name$/i,
  ],
  phone: [/^telefone$/i, /^tel$/i, /^fone$/i, /^phone$/i, /^celular$/i],
  whatsapp: [/^whatsapp$/i, /^wpp$/i, /^zap$/i, /^wa$/i],
  email: [/^e-?mail$/i, /^correio$/i],
  website: [/^site$/i, /^website$/i, /^url$/i, /^dom[ií]nio$/i],
  category: [/^categoria$/i, /^nicho$/i, /^segmento$/i, /^category$/i],
  city: [/^cidade$/i, /^munic[ií]pio$/i, /^city$/i],
  state: [/^uf$/i, /^estado$/i, /^state$/i],
  address: [/^endere[cç]o$/i, /^logradouro$/i, /^address$/i],
  notes: [/^notas?$/i, /^observa[cç][oõ]es$/i, /^obs$/i, /^notes$/i],
};

function detectDelimiter(sampleLine: string): "," | ";" | "\t" {
  const counts: Array<["," | ";" | "\t", number]> = [
    [";", (sampleLine.match(/;/g) ?? []).length],
    [",", (sampleLine.match(/,/g) ?? []).length],
    ["\t", (sampleLine.match(/\t/g) ?? []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/**
 * Faz o parse de um texto CSV/TSV (suporta delimitadores `,`, `;` e `\t`, aspas duplas e BOM UTF-8).
 */
export function parseLeadsCsv(rawText: string): ParsedCsvResult {
  const text = rawText.replace(/^\uFEFF/, "").trim();
  if (!text) return { headers: [], rows: [], delimiter: "," };

  const firstNewline = text.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (char === "\r" && next === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) records.push(row);
      row = [];
      field = "";
      i++;
    } else if (char === "\n" || char === "\r") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) records.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== "")) records.push(row);

  if (records.length === 0) return { headers: [], rows: [], delimiter };
  const [headers, ...rows] = records;
  return { headers, rows, delimiter };
}

/**
 * Mapeia automaticamente colunas do CSV para os campos oficiais de `leads`.
 */
export function autoMapLeadColumns(headers: string[]): LeadColumnMapping {
  const mapping: LeadColumnMapping = {};
  const used = new Set<LeadImportField>();

  headers.forEach((header, index) => {
    const clean = header.trim();
    let matched: LeadImportField | "ignore" = "ignore";
    for (const [field, patterns] of Object.entries(HEADER_ALIASES) as Array<
      [LeadImportField, RegExp[]]
    >) {
      if (used.has(field)) continue;
      if (patterns.some((pattern) => pattern.test(clean))) {
        matched = field;
        used.add(field);
        break;
      }
    }
    mapping[index] = matched;
  });

  return mapping;
}

/**
 * Converte linhas do CSV usando o mapeamento escolhido em registros prontos para inserção.
 */
export function buildLeadImportRows(
  rows: string[][],
  mapping: LeadColumnMapping,
): { valid: LeadImportRowInput[]; skipped: number } {
  const valid: LeadImportRowInput[] = [];
  let skipped = 0;

  for (const row of rows) {
    const item: Partial<LeadImportRowInput> = {};
    for (const [colIndexStr, target] of Object.entries(mapping)) {
      if (target === "ignore") continue;
      const value = (row[Number(colIndexStr)] ?? "").trim();
      if (!value) continue;
      item[target] = value;
    }

    const businessName = (item.business_name ?? "").trim();
    if (!businessName) {
      skipped++;
      continue;
    }

    valid.push({
      business_name: businessName,
      owner_name: item.owner_name?.trim() || null,
      phone: item.phone?.trim() || null,
      whatsapp: item.whatsapp?.trim() || null,
      email: item.email?.trim().toLowerCase() || null,
      website: item.website?.trim() || null,
      category: item.category?.trim() || null,
      city: item.city?.trim() || null,
      state: item.state?.trim().toUpperCase().slice(0, 2) || null,
      address: item.address?.trim() || null,
      notes: item.notes?.trim() || null,
    });
  }

  return { valid, skipped };
}

/**
 * Gera um CSV modelo para download pelo usuário.
 */
export function buildLeadImportTemplateCsv(): string {
  const headers = [
    "Empresa",
    "Contato",
    "Telefone",
    "WhatsApp",
    "E-mail",
    "Site",
    "Categoria",
    "Cidade",
    "UF",
    "Endereço",
    "Notas",
  ];
  const example = [
    "Clínica Exemplo",
    "Dra. Ana Silva",
    "(11) 3333-4444",
    "5511999998888",
    "contato@clinicaexemplo.com.br",
    "https://clinicaexemplo.com.br",
    "Odontologia",
    "São Paulo",
    "SP",
    "Av. Paulista, 1000",
    "Lead importado da planilha",
  ];
  return [headers, example]
    .map((line) => line.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","))
    .join("\n");
}
