import { Tag } from "lucide-react";
import { ANNUAL_DISCOUNT_PERCENT } from "@/lib/pricing-plans";

interface HeroPricingProps {
  yearly: boolean;
  onToggleYearly: (yearly: boolean) => void;
}

export function HeroPricing({ yearly, onToggleYearly }: HeroPricingProps) {
  return (
    <section className="relative pt-16 sm:pt-20 pb-12 sm:pb-16 text-center">
      {/* Glow suave no topo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 -top-20 -z-10 h-80 w-[600px] -translate-x-1/2 rounded-full bg-[#ff6200]/10 blur-[120px]"
      />

      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        {/* Badge */}
        <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6200]/40 bg-[#ff6200]/10 px-4 py-1 text-xs font-bold tracking-wider uppercase text-[#ff8c42] shadow-[0_0_15px_rgba(255,98,0,0.15)] mb-6">
          PLANOS E PREÇOS
        </div>

        {/* Título Principal */}
        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.15]">
          Escolha o plano ideal <br />
          para o seu <span className="text-[#ff6200]">crescimento.</span>
        </h1>

        {/* Subtítulo */}
        <p className="mx-auto mt-5 max-w-2xl text-base sm:text-lg text-slate-300 leading-relaxed">
          Toda a força da prospecção, marketing e vendas com IA em um só lugar.
          <br className="hidden sm:block" /> Planos flexíveis, mais leads, mais conversões e mais clientes.
        </p>

        {/* Alternância de Período (Mensal | Anual) + Tag de Desconto */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          <div className="inline-flex items-center rounded-full border border-white/10 bg-[#0a0f19] p-1 shadow-inner">
            <button
              type="button"
              onClick={() => onToggleYearly(false)}
              className={`rounded-full px-6 py-2 text-sm font-semibold transition-all duration-200 ${
                !yearly
                  ? "bg-[#ff6200] text-white shadow-[0_0_15px_rgba(255,98,0,0.35)]"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Mensal
            </button>
            <button
              type="button"
              onClick={() => onToggleYearly(true)}
              className={`rounded-full px-6 py-2 text-sm font-semibold transition-all duration-200 ${
                yearly
                  ? "bg-[#ff6200] text-white shadow-[0_0_15px_rgba(255,98,0,0.35)]"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Anual
            </button>
          </div>

          {/* Pill 50% OFF */}
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#ff6200]/50 bg-[#ff6200]/15 px-3.5 py-1.5 text-xs font-bold text-[#ff8c42] shadow-[0_0_15px_rgba(255,98,0,0.2)]">
            <Tag className="h-3.5 w-3.5" />
            <span>{ANNUAL_DISCOUNT_PERCENT}% OFF no lançamento</span>
          </div>
        </div>
      </div>
    </section>
  );
}

