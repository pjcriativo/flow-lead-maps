import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { NavbarPublica } from "@/components/home-publica/NavbarPublica";
import { FooterPublico } from "@/components/home-publica/FooterPublico";
import { EstiloSitePublico } from "@/components/EstiloSitePublico";
import { HeroPricing } from "@/components/pricing-publico/HeroPricing";
import { CardsPlanosSection } from "@/components/pricing-publico/CardsPlanosSection";
import { ComparativoPlanosSection } from "@/components/pricing-publico/ComparativoPlanosSection";
import { FaixaInformativaSection } from "@/components/pricing-publico/FaixaInformativaSection";
import { FaqPricingSection } from "@/components/pricing-publico/FaqPricingSection";
import { CtaPricingSection } from "@/components/pricing-publico/CtaPricingSection";
import { supabase } from "@/integrations/supabase/client";
import { lerConfigPublica } from "@/services/config-publica";
import {
  ANNUAL_DISCOUNT_PERCENT,
  DEFAULT_PRICING_PLANS,
  type PricingPlan,
} from "@/lib/pricing-plans";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Planos e Preços — Flow Business" },
      {
        name: "description",
        content:
          "Escolha o plano ideal para o seu crescimento. Toda a força da prospecção, marketing e vendas com IA em um só lugar. Aproveite 50% OFF no plano anual.",
      },
      { property: "og:title", content: "Planos e Preços — Flow Business" },
      {
        property: "og:description",
        content: `Planos Iniciante, Agência, Expert e Enterprise. Economize ${ANNUAL_DISCOUNT_PERCENT}% na cobrança anual de lançamento.`,
      },
      { property: "og:url", content: "https://business.flowgenius.com.br/pricing" },
    ],
    links: [{ rel: "canonical", href: "https://business.flowgenius.com.br/pricing" }],
  }),
  component: PricingPage,
});

function ehListaDePlanosValida(v: unknown): v is PricingPlan[] {
  return (
    Array.isArray(v) &&
    v.length >= 3 &&
    v.every(
      (p) =>
        p &&
        typeof p === "object" &&
        typeof (p as PricingPlan).name === "string" &&
        typeof (p as PricingPlan).monthly === "number" &&
        Array.isArray((p as PricingPlan).features),
    )
  );
}

function PricingPage() {
  // Inicialmente anual está selecionado como no print de referência
  const [yearly, setYearly] = useState(true);
  const [planos, setPlanos] = useState<PricingPlan[]>(DEFAULT_PRICING_PLANS);
  const [simbolo, setSimbolo] = useState("R$");

  useEffect(() => {
    // 1. Tenta carregar os planos ativos cadastrados no Supabase
    supabase
      .from("planos")
      .select("*")
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .then(({ data: dbPlanos, error }) => {
        if (!error && dbPlanos && dbPlanos.length >= 3) {
          // Mapeia os planos do banco combinando com os benefícios do catálogo oficial
          const mapeados: PricingPlan[] = dbPlanos.map((p) => {
            const template =
              DEFAULT_PRICING_PLANS.find(
                (d) => d.name.toLowerCase() === p.nome.toLowerCase(),
              ) || DEFAULT_PRICING_PLANS[0];

            return {
              id: p.id,
              name: p.nome,
              monthly: Number(p.preco) || 0,
              blurb: p.descricao || template.blurb,
              cta: p.preco === 0 ? "Falar com especialista →" : "Começar agora →",
              popular: template.popular,
              badge: template.badge,
              isCustomPrice: p.preco === 0 || template.isCustomPrice,
              customPriceLabel: template.customPriceLabel,
              features: template.features,
              limits: template.limits,
            };
          });

          // Se tem os 4 oficiais ou pelo menos 3, utiliza
          if (mapeados.length > 0) {
            setPlanos(mapeados);
            return;
          }
        }

        // 2. Fallback para site_conteudo.planos_json se existir
        supabase
          .from("site_conteudo")
          .select("planos_json")
          .eq("id", true)
          .maybeSingle()
          .then(({ data }) => {
            if (ehListaDePlanosValida(data?.planos_json)) {
              setPlanos(data.planos_json);
            }
          });
      });

    // 3. Lê o símbolo da moeda configurado no Super Admin
    lerConfigPublica().then((c) => {
      if (c.simbolo_moeda?.trim()) {
        setSimbolo(c.simbolo_moeda.trim());
      }
    });
  }, []);

  return (
    <div className="min-h-screen bg-[#04060a] text-foreground selection:bg-[#ff6200]/30 selection:text-white font-sans antialiased overflow-x-hidden">
      <EstiloSitePublico />

      {/* Header Comercial Padronizado */}
      <NavbarPublica />

      <main>
        {/* 1. Hero com Headline, Badge e Seletor Mensal | Anual */}
        <HeroPricing yearly={yearly} onToggleYearly={setYearly} />

        {/* 2. Grid com os 4 Cards Horizontais */}
        <CardsPlanosSection
          yearly={yearly}
          planos={planos}
          simbolo={simbolo}
        />

        {/* 3. Tabela Comparativa Compacta */}
        <ComparativoPlanosSection />

        {/* 4. Faixa Informativa Dupla */}
        <FaixaInformativaSection />

        {/* 5. Dúvidas Frequentes (FAQ) */}
        <FaqPricingSection />

        {/* 6. CTA Final Centralizado */}
        <CtaPricingSection />
      </main>

      {/* Footer Comercial Padronizado */}
      <FooterPublico />
    </div>
  );
}
