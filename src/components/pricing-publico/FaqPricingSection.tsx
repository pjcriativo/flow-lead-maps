import { useState } from "react";
import { Plus, Minus } from "lucide-react";
import { FAQS_PRICING } from "@/lib/pricing-plans";

export function FaqPricingSection() {
  const [aberto, setAberto] = useState<number | null>(null);

  const toggle = (idx: number) => {
    setAberto((prev) => (prev === idx ? null : idx));
  };

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 pb-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Lado Esquerdo: Cabeçalho */}
        <div className="lg:col-span-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6200]/40 bg-[#ff6200]/10 px-3.5 py-1 text-[11px] font-bold tracking-wider uppercase text-[#ff8c42] mb-3">
            DÚVIDAS FREQUENTES
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight">
            Perguntas <span className="text-[#ff6200]">frequentes.</span>
          </h2>
          <p className="mt-3 text-sm text-slate-300 leading-relaxed">
            Tire suas dúvidas sobre os planos do Flow Business.
          </p>
        </div>

        {/* Lado Direito: Acordeões */}
        <div className="lg:col-span-8 space-y-3">
          {FAQS_PRICING.map((faq, idx) => {
            const isOpened = aberto === idx;
            return (
              <div
                key={idx}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#080d16] transition-colors hover:border-white/20"
              >
                <button
                  type="button"
                  onClick={() => toggle(idx)}
                  className="flex w-full items-center justify-between p-5 text-left text-sm sm:text-base font-semibold text-white focus:outline-none"
                >
                  <span className="pr-4">{faq.question}</span>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-slate-400 group-hover:text-white">
                    {isOpened ? (
                      <Minus className="h-4 w-4 text-[#ff6200]" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                  </div>
                </button>
                {isOpened && (
                  <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-slate-300 leading-relaxed border-t border-white/[0.04]">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

