// Peças comuns das telas da prospecção, no mesmo padrão visual do painel (preto, laranja, branco).
import type { ReactNode } from "react";
import type { DashboardSection } from "@/lib/dashboard-navigation";

export const PAINEL = "rounded-2xl border border-white/5 bg-[#101520]/95 p-5 shadow-sm";
export const CAMPO =
  "mt-1 w-full rounded-xl border border-white/10 bg-[#161c28] px-3 py-2 text-xs font-normal text-white focus:border-home-orange/60 focus:outline-none";
export const ROTULO = "block text-xs font-semibold text-white/90";
export const BOTAO =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-home-orange px-4 py-2 text-xs font-bold text-white hover:bg-home-orange/90 disabled:cursor-not-allowed disabled:opacity-50";
export const BOTAO_NEUTRO =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#161c28] px-3 py-2 text-xs font-semibold text-white hover:border-home-orange/50 disabled:cursor-not-allowed disabled:opacity-50";

export function irPara(secao: DashboardSection): void {
  window.dispatchEvent(new CustomEvent("flow-navigate-section", { detail: secao }));
}

export function Pagina({
  titulo,
  descricao,
  acoes,
  children,
}: {
  titulo: string;
  descricao: string;
  acoes?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="w-full space-y-4 px-4 pt-4 pb-12 text-home-foreground sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">{titulo}</h1>
          <p className="mt-1 max-w-2xl text-xs text-home-muted">{descricao}</p>
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </header>
      {children}
    </div>
  );
}

export function mensagemDe(e: unknown): string {
  return e instanceof Error ? e.message : "Algo deu errado. Tente de novo.";
}
