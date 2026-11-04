import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");

for (const line of readFileSync("./.env", "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  let v = m[2].trim();
  if (/^['"].*['"]$/.test(v)) v = v.slice(1, -1);
  if (!(m[1] in process.env)) process.env[m[1]] = v;
}

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const PLANOS_OFICIAIS = [
  {
    nome: "Iniciante",
    descricao: "Para autônomos e pequenos negócios que estão começando.",
    preco: 197,
    periodo: "mensal",
    limite_leads: 500,
    limite_sites: 5,
    limite_campanhas: 5,
    limite_whatsapp: 1,
    limite_templates: 5,
    limite_segmentos: 5,
    ativo: true,
    ordem: 1,
    has_instagram_search: true,
    has_linkedin_search: false,
    has_propostas: true,
  },
  {
    nome: "Agência",
    descricao: "Para agências e equipes de marketing digital.",
    preco: 497,
    periodo: "mensal",
    limite_leads: 5000,
    limite_sites: 20,
    limite_campanhas: 20,
    limite_whatsapp: 3,
    limite_templates: 20,
    limite_segmentos: 25,
    ativo: true,
    ordem: 2,
    has_instagram_search: true,
    has_linkedin_search: true,
    has_propostas: true,
  },
  {
    nome: "Expert",
    descricao: "Para operações comerciais avançadas e equipes maiores.",
    preco: 997,
    periodo: "mensal",
    limite_leads: 15000,
    limite_sites: 50,
    limite_campanhas: 50,
    limite_whatsapp: 8,
    limite_templates: 50,
    limite_segmentos: 50,
    ativo: true,
    ordem: 3,
    has_instagram_search: true,
    has_linkedin_search: true,
    has_propostas: true,
  },
  {
    nome: "Enterprise",
    descricao: "Para empresas e operações com alto volume.",
    preco: 0,
    periodo: "mensal",
    limite_leads: null,
    limite_sites: null,
    limite_campanhas: null,
    limite_whatsapp: null,
    limite_templates: null,
    limite_segmentos: null,
    ativo: true,
    ordem: 4,
    has_instagram_search: true,
    has_linkedin_search: true,
    has_propostas: true,
  },
];

async function main() {
  console.log("Iniciando sincronização dos 4 planos oficiais...");

  const { data: existentes } = await admin.from("planos").select("*");
  console.log("Existentes:", existentes?.map((p) => `${p.nome} (ID: ${p.id})`));

  for (const plano of PLANOS_OFICIAIS) {
    const match = existentes?.find(
      (e) => e.nome.toLowerCase() === plano.nome.toLowerCase() ||
             (plano.nome === "Iniciante" && e.nome === "Básico") ||
             (plano.nome === "Agência" && e.nome === "Pro") ||
             (plano.nome === "Expert" && e.nome === "Agência" && !existentes.some(x => x.nome === "Expert"))
    );

    // Se já existe um com o mesmo nome exato
    const exato = existentes?.find((e) => e.nome.toLowerCase() === plano.nome.toLowerCase());

    if (exato) {
      console.log(`Atualizando plano existente exato: ${plano.nome} (${exato.id})`);
      await admin.from("planos").update(plano).eq("id", exato.id);
    } else {
      console.log(`Inserindo novo plano: ${plano.nome}`);
      const { data, error } = await admin.from("planos").insert(plano).select().single();
      if (error) console.error(`Erro inserindo ${plano.nome}:`, error);
      else console.log(`Plano ${plano.nome} inserido com ID ${data.id}`);
    }
  }

  // Desativa legados "Básico" e "Pro" para preservar histórico de orgs mas exibir apenas os 4 oficiais
  await admin.from("planos").update({ ativo: false }).in("nome", ["Básico", "Pro"]);

  // Se o antigo Básico sobrou e agora temos Iniciante, renomeia ou mantém ativo
  const { data: posSync } = await admin.from("planos").select("id, nome, preco, ordem, ativo").eq("ativo", true).order("ordem");
  console.log("Planos ATIVOS no banco pós sync:", posSync);

  // Também grava na tabela site_conteudo o planos_json
  const planosPublicosJson = PLANOS_OFICIAIS.map((p) => ({
    name: p.nome,
    monthly: p.preco,
    blurb: p.descricao,
    cta: p.nome === "Enterprise" ? "Falar com especialista" : "Começar agora",
    popular: p.nome === "Agência",
    features: [
      p.nome === "Iniciante" ? "1 canal de prospecção" :
      p.nome === "Agência" ? "3 canais de prospecção" :
      p.nome === "Expert" ? "5 canais de prospecção" : "Canais de prospecção ilimitados",
      p.nome === "Iniciante" ? "500 leads/mês" :
      p.nome === "Agência" ? "5.000 leads/mês" :
      p.nome === "Expert" ? "15.000 leads/mês" : "Leads e créditos personalizados",
      p.nome === "Iniciante" ? "1.000 créditos de IA" :
      p.nome === "Agência" ? "10.000 créditos de IA" :
      p.nome === "Expert" ? "30.000 créditos de IA" : "Agentes de IA personalizados",
      p.nome === "Iniciante" ? "1 agente de IA" :
      p.nome === "Agência" ? "3 agentes de IA" :
      p.nome === "Expert" ? "8 agentes de IA" : "Propostas em alto volume",
      p.nome === "Iniciante" ? "20 propostas/mês" :
      p.nome === "Agência" ? "100 propostas/mês" :
      p.nome === "Expert" ? "300 propostas/mês" : "Automações sob medida",
      p.nome === "Iniciante" ? "Automações básicas" :
      p.nome === "Agência" ? "Automações avançadas" :
      p.nome === "Expert" ? "Automações ilimitadas" : "Integrações e SSO",
      p.nome === "Iniciante" ? "Suporte por chat" :
      p.nome === "Agência" ? "Suporte prioritário" :
      p.nome === "Expert" ? "Suporte prioritário" : "Suporte dedicado",
    ],
  }));

  const { error: errSite } = await admin
    .from("site_conteudo")
    .update({ planos_json: planosPublicosJson, atualizado_em: new Date().toISOString() })
    .eq("id", true);

  console.log("Atualizado site_conteudo planos_json. Erro:", errSite);
}

main().catch(console.error);
