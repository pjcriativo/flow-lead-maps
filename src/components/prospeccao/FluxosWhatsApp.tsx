// Aba Automação do WhatsApp: a entrada é por fluxo, não por cartões soltos. Prospecção ativa roda
// no Canvas; o receptivo é um fluxo à parte, ainda sem execução própria.
import { useState, type ReactNode } from "react";
import { BOTAO, BOTAO_NEUTRO, PAINEL, irPara } from "./base";

export function FluxosWhatsApp({
  onAgentes,
  regrasAntigas,
}: {
  onAgentes: () => void;
  regrasAntigas: ReactNode;
}) {
  const [verAntigas, setVerAntigas] = useState(false);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <section className={PAINEL}>
          <h2 className="text-sm font-bold text-white">Prospecção ativa</h2>
          <p className="mt-1 text-xs text-home-muted">
            Busca, abordagem, qualificação, agendamento, follow-up e recuperação são etapas de um só
            fluxo, desenhado no Canvas.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BOTAO} onClick={() => irPara("canvas")}>
              Abrir o Canvas
            </button>
            <button type="button" className={BOTAO_NEUTRO} onClick={() => irPara("semana")}>
              Minha semana
            </button>
          </div>
        </section>
        <section className={PAINEL}>
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-bold text-white">Atendimento receptivo</h2>
            <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-home-muted">
              Em breve
            </span>
          </div>
          <p className="mt-1 text-xs text-home-muted">
            Boas-vindas, dúvidas, qualificação e agendamento para quem chama primeiro. O fluxo
            receptivo ainda não responde sozinho; você já pode treinar os agentes.
          </p>
          <button type="button" className={`${BOTAO_NEUTRO} mt-3`} onClick={onAgentes}>
            Treinar agentes
          </button>
        </section>
      </div>
      <button type="button" className={BOTAO_NEUTRO} onClick={() => setVerAntigas((v) => !v)}>
        {verAntigas ? "Ocultar regras antigas" : "Ver regras antigas (avançado)"}
      </button>
      {verAntigas && regrasAntigas}
    </div>
  );
}
