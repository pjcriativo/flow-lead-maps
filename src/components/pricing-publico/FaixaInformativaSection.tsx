import { Tag, SlidersHorizontal } from "lucide-react";

export function FaixaInformativaSection() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 pb-20">
      <div className="grid grid-cols-1 md:grid-cols-2 rounded-3xl border border-white/[0.08] bg-[#080d16] p-6 sm:p-8 gap-6 md:gap-8 items-center shadow-xl divide-y md:divide-y-0 md:divide-x divide-white/[0.08]">
        {/* Bloco 1: 50% OFF */}
        <div className="flex items-start gap-4 pt-4 md:pt-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#ff6200]/15 border border-[#ff6200]/30 text-[#ff6200]">
            <Tag className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              50% OFF no plano anual
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-slate-300 leading-relaxed">
              Aproveite o desconto de lançamento e economize 50% nos planos anuais.
            </p>
          </div>
        </div>

        {/* Bloco 2: Créditos e recursos configuráveis */}
        <div className="flex items-start gap-4 pt-6 md:pt-0 md:pl-8">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#ff6200]/15 border border-[#ff6200]/30 text-[#ff6200]">
            <SlidersHorizontal className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              Créditos e recursos configuráveis
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-slate-300 leading-relaxed">
              Ajuste créditos, leads, agentes e automações pelo painel de administração, conforme a sua necessidade.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

