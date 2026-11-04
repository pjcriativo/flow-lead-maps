export const ANNUAL_DISCOUNT_PERCENT = 50;

export type PlanLimits = {
  canais: string;
  leads: string;
  creditos: string;
  agentes: string;
  propostas: string;
  automacoes: string;
  suporte: string;
};

export type PricingPlan = {
  id?: string;
  name: string;
  monthly: number;
  blurb: string;
  cta: string;
  ctaLink?: string;
  popular?: boolean;
  badge?: string;
  isCustomPrice?: boolean;
  customPriceLabel?: string;
  features: string[];
  limits?: PlanLimits;
};

export const DEFAULT_PRICING_PLANS: PricingPlan[] = [
  {
    name: "Iniciante",
    monthly: 197,
    blurb: "Para autônomos e pequenos negócios que estão começando.",
    cta: "Começar agora →",
    ctaLink: "/auth?mode=signup&plano=iniciante",
    features: [
      "1 canal de prospecção",
      "500 leads/mês",
      "1.000 créditos de IA",
      "1 agente de IA",
      "20 propostas/mês",
      "Automações básicas",
      "Suporte por chat",
    ],
    limits: {
      canais: "1",
      leads: "500",
      creditos: "1.000",
      agentes: "1",
      propostas: "20",
      automacoes: "Básicas",
      suporte: "Chat",
    },
  },
  {
    name: "Agência",
    monthly: 497,
    popular: true,
    badge: "MAIS POPULAR",
    blurb: "Para agências e equipes de marketing digital.",
    cta: "Começar agora →",
    ctaLink: "/auth?mode=signup&plano=agencia",
    features: [
      "3 canais de prospecção",
      "5.000 leads/mês",
      "10.000 créditos de IA",
      "3 agentes de IA",
      "100 propostas/mês",
      "Automações avançadas",
      "Suporte prioritário",
    ],
    limits: {
      canais: "3",
      leads: "5.000",
      creditos: "10.000",
      agentes: "3",
      propostas: "100",
      automacoes: "Avançadas",
      suporte: "Prioritário",
    },
  },
  {
    name: "Expert",
    monthly: 997,
    blurb: "Para operações comerciais avançadas e equipes maiores.",
    cta: "Começar agora →",
    ctaLink: "/auth?mode=signup&plano=expert",
    features: [
      "5 canais de prospecção",
      "15.000 leads/mês",
      "30.000 créditos de IA",
      "8 agentes de IA",
      "300 propostas/mês",
      "Automações ilimitadas",
      "Suporte prioritário",
    ],
    limits: {
      canais: "5",
      leads: "15.000",
      creditos: "30.000",
      agentes: "8",
      propostas: "300",
      automacoes: "Ilimitadas",
      suporte: "Prioritário",
    },
  },
  {
    name: "Enterprise",
    monthly: 0,
    isCustomPrice: true,
    customPriceLabel: "Sob consulta",
    blurb: "Para empresas e operações com alto volume.",
    cta: "Falar com especialista →",
    ctaLink: "https://wa.me/5511999999999?text=Ol%C3%A1!%20Gostaria%20de%20saber%20mais%20sobre%20o%20plano%20Enterprise%20do%20Flow%20Business.",
    features: [
      "Canais de prospecção ilimitados",
      "Leads e créditos personalizados",
      "Agentes de IA personalizados",
      "Propostas em alto volume",
      "Automações sob medida",
      "Integrações e SSO",
      "Suporte dedicado",
    ],
    limits: {
      canais: "Ilimitados",
      leads: "Personalizado",
      creditos: "Personalizado",
      agentes: "Personalizado",
      propostas: "Alto volume",
      automacoes: "Sob medida",
      suporte: "Dedicado",
    },
  },
];

export const COMPARATIVO_RECURSOS = [
  { key: "canais", label: "Canais de prospecção" },
  { key: "leads", label: "Leads/mês" },
  { key: "creditos", label: "Créditos de IA" },
  { key: "agentes", label: "Agentes de IA" },
  { key: "propostas", label: "Propostas/mês" },
  { key: "automacoes", label: "Automações" },
  { key: "suporte", label: "Suporte" },
] as const;

export const FAQS_PRICING = [
  {
    question: "Como funciona o desconto de 50% no plano anual?",
    answer:
      "No plano anual, você aproveita a condição especial de lançamento com 50% de desconto sobre o valor total dos 12 meses. O pagamento é realizado em fatura única anual e você garante o valor promocional com estabilidade e todos os recursos liberados durante o período.",
  },
  {
    question: "Posso mudar de plano depois?",
    answer:
      "Sim! Você pode fazer upgrade ou alterar seu plano a qualquer momento diretamente pelo painel de controle do Flow Business. A diferença dos valores e o ajuste de limites são calculados proporcionalmente de forma automática.",
  },
  {
    question: "É possível personalizar créditos e recursos?",
    answer:
      "Sim. Administradores podem adquirir créditos adicionais de inteligência artificial, pacotes de leads avulsos ou adicionar novos agentes sob demanda pelo painel da plataforma. Caso tenha uma necessidade customizada em larga escala, nosso plano Enterprise oferece soluções sob medida.",
  },
  {
    question: "Qual é o prazo de cancelamento?",
    answer:
      "Você tem total liberdade: não existem multas de rescisão nem fidelidade obrigatória oculta. O cancelamento pode ser efetuado a qualquer instante pelo próprio painel e você continua com acesso total garantido até o término do período já contratado.",
  },
];

export function calcularPrecoAnual(precoMensal: number) {
  if (precoMensal <= 0) {
    return {
      mensalEquivalente: 0,
      totalAnual: 0,
    };
  }

  // Preço mensal equivalente com 50% OFF (ex: 197 * 0.5 = 98.50)
  const mensalEquivalente = (precoMensal * (100 - ANNUAL_DISCOUNT_PERCENT)) / 100;
  // Total cobrado por ano (ex: 98.50 * 12 = 1.182,00)
  const totalAnual = Math.round(mensalEquivalente * 12 * 100) / 100;

  return {
    mensalEquivalente,
    totalAnual,
  };
}

export function formatarPrecoPlano(valor: number) {
  return valor.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
