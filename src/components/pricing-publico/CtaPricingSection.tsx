import { ArrowRight, MessageSquare } from "lucide-react";

export function CtaPricingSection() {
  const scrollToPlans = () => {
    const el = document.getElementById("cards-planos");
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <section className="relative mx-auto max-w-7xl px-4 sm:px-6 pb-24 text-center overflow-hidden">
      {/* Glow e iluminação de fundo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 bottom-0 -z-10 h-72 w-[800px] -translate-x-1/2 rounded-full bg-[#ff6200]/10 blur-[140px]"
      />

      <div className="mx-auto max-w-3xl">
        <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight leading-tight">
          Pronto para <span className="text-[#ff6200]">acelerar suas vendas?</span>
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base sm:text-lg text-slate-300">
          Escolha o plano ideal e comece agora com a força da IA do Flow Business.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            type="button"
            onClick={scrollToPlans}
            className="flex h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#ff6200] px-7 text-sm font-bold text-white shadow-[0_0_20px_rgba(255,98,0,0.35)] transition-all hover:bg-[#e05600] hover:shadow-[0_0_30px_rgba(255,98,0,0.5)]"
          >
            <span>Ver planos</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          <a
            href="https://wa.me/5511999999999?text=Ol%C3%A1!%20Gostaria%20de%20falar%20com%20um%20especialista%20sobre%20os%20planos%20do%20Flow%20Business."
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/[0.04] px-7 text-sm font-bold text-white transition-all hover:bg-white/10 hover:border-[#ff6200]/50"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Falar com especialista</span>
          </a>
        </div>
      </div>
    </section>
  );
}

