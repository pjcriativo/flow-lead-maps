import { Link } from "@tanstack/react-router";
import { Rocket, Building2, Crown, Building, Check, ArrowRight } from "lucide-react";
import {
  type PricingPlan,
  calcularPrecoAnual,
  formatarPrecoPlano,
} from "@/lib/pricing-plans";

interface CardsPlanosSectionProps {
  yearly: boolean;
  planos: PricingPlan[];
  simbolo?: string;
}

const ICONS_MAP: Record<string, typeof Rocket> = {
  iniciante: Rocket,
  agência: Building2,
  agencia: Building2,
  expert: Crown,
  enterprise: Building,
};

export function CardsPlanosSection({
  yearly,
  planos,
  simbolo = "R$",
}: CardsPlanosSectionProps) {
  return (
    <section id="cards-planos" className="mx-auto max-w-7xl px-4 sm:px-6 pb-20">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
        {planos.map((plano) => {
          const nomeLower = plano.name.toLowerCase();
          const IconComponent = ICONS_MAP[nomeLower] || Rocket;
          const isEnterprise = plano.isCustomPrice || plano.monthly === 0;
          const isAgencia = plano.popular || nomeLower.includes("agência") || nomeLower.includes("agencia");
          const anual = calcularPrecoAnual(plano.monthly);

          return (
            <div
              key={plano.name}
              className={`relative flex flex-col justify-between rounded-3xl p-7 transition-all duration-300 ${
                isAgencia
                  ? "border-2 border-[#ff6200] bg-[#0c121e] shadow-[0_0_35px_rgba(255,98,0,0.22)] ring-1 ring-[#ff6200]/50"
                  : "border border-white/[0.08] bg-[#080d16] hover:border-white/20 hover:bg-[#0b111c]"
              }`}
            >
              {/* Badge "MAIS POPULAR" no Card Agência */}
              {isAgencia && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-[#ff7a00] to-[#ff4500] px-3.5 py-1 text-[11px] font-black uppercase tracking-wider text-white shadow-lg">
                  MAIS POPULAR
                </div>
              )}

              {/* Topo do Card: Ícone, Nome e Descrição */}
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#ff6200]/15 border border-[#ff6200]/30 text-[#ff6200]">
                    <IconComponent className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-extrabold uppercase tracking-wide text-white">
                      {plano.name}
                    </h2>
                  </div>
                </div>

                <p className="text-xs text-slate-300 min-h-[34px] leading-relaxed">
                  {plano.blurb}
                </p>

                {/* Bloco de Preço */}
                <div className="mt-5 mb-6 min-h-[92px] border-b border-white/[0.08] pb-5">
                  {isEnterprise ? (
                    <div>
                      <div className="text-2xl font-black text-white">Sob consulta</div>
                      <p className="mt-1.5 text-xs text-slate-400">
                        {plano.customPriceLabel || "Planos personalizados para o seu negócio."}
                      </p>
                    </div>
                  ) : yearly ? (
                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-black text-white tracking-tight">
                          {simbolo} {formatarPrecoPlano(anual.mensalEquivalente)}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">/mês</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="text-slate-400 line-through">
                          {simbolo} {formatarPrecoPlano(plano.monthly)}/mês
                        </span>
                        <span className="font-semibold text-slate-200">
                          {simbolo} {formatarPrecoPlano(anual.totalAnual)}/ano
                        </span>
                        <span className="font-bold text-[#22c55e]">
                          (50% de desconto)
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-black text-white tracking-tight">
                          {simbolo} {formatarPrecoPlano(plano.monthly)}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">/mês</span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-400">Cobrado mensalmente</p>
                    </div>
                  )}
                </div>

                {/* Lista de Features */}
                <ul className="space-y-3 text-xs text-slate-200 mb-8">
                  {plano.features.map((feature, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#ff6200] text-white shadow-[0_0_8px_rgba(255,98,0,0.4)]">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </div>
                      <span className="leading-tight">{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Botão de Ação */}
              <div>
                {isEnterprise ? (
                  <a
                    href="https://wa.me/5511999999999?text=Ol%C3%A1!%20Gostaria%20de%20saber%20mais%20sobre%20o%20plano%20Enterprise%20do%20Flow%20Business."
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/[0.04] text-xs font-bold text-white transition-all hover:bg-white/10 hover:border-[#ff6200]/50"
                  >
                    <span>Falar com especialista</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <Link
                    to="/auth"
                    search={{
                      mode: "signup",
                      plano: plano.name.toLowerCase(),
                      ciclo: yearly ? "anual" : "mensal",
                    }}
                    className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl text-xs font-bold transition-all shadow-md ${
                      isAgencia
                        ? "bg-[#ff6200] text-white hover:bg-[#e05600] shadow-[0_0_20px_rgba(255,98,0,0.4)]"
                        : "bg-[#ff6200] text-white hover:bg-[#e05600]"
                    }`}
                  >
                    <span>Começar agora</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

