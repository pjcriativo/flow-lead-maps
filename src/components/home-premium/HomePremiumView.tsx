// Hoje: o que a máquina fez, o que está rodando e o que espera o vendedor. Só números reais da
// conta; sem atividade, a tela mostra zero.
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Loader2, Plus } from "lucide-react";
import { BOTAO, BOTAO_NEUTRO, PAINEL, irPara, mensagemDe } from "@/components/prospeccao/base";
import { carregarPainel, type Painel } from "@/services/prospeccao";
import { DashboardHeader } from "./DashboardHeader";

interface HomePremiumViewProps {
  user: {
    name: string;
    avatarUrl: string;
    initials: string;
    email?: string;
  };
  unreadNotifications: number;
  onNewCampaign: () => void;
  onOpenLeads: () => void;
  onOpenProfile?: () => void;
  isSuperAdmin?: boolean;
}

const SITUACAO: Record<string, string> = {
  buscando: "Buscando no Maps",
  lista_criada: "Lista do dia criada",
  aguardando_autorizacao: "Lista pronta, aguardando autorização de contato",
  disparando: "Abordando no ritmo seguro",
  concluida: "Dia concluído",
  sem_resultado: "A busca não achou contatos novos",
  erro: "Parou com erro; tenta de novo em 10 minutos",
};

export function HomePremiumView({
  user,
  unreadNotifications,
  onNewCampaign,
  onOpenLeads,
  onOpenProfile,
  isSuperAdmin,
}: HomePremiumViewProps) {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(() => {
    carregarPainel()
      .then((p) => {
        setPainel(p);
        setErro(null);
      })
      .catch((e) => setErro(mensagemDe(e)));
  }, []);
  useEffect(() => {
    carregar();
    const t = window.setInterval(carregar, 60_000);
    return () => window.clearInterval(t);
  }, [carregar]);

  const n = painel?.numeros;
  const situacao = !painel?.config?.ativa
    ? "A prospecção ainda não foi ativada."
    : painel.config.pausada
      ? `Prospecção pausada. ${painel.config.motivo ?? ""}`
      : painel.execucao
        ? `${SITUACAO[painel.execucao.status] ?? painel.execucao.status}: ${painel.execucao.nicho} em ${painel.execucao.cidade}.`
        : "Ativa. Sem execução hoje ainda: a máquina começa no horário da janela do dia.";

  return (
    <div className="min-h-svh bg-home-background text-home-foreground">
      <DashboardHeader
        user={user}
        unreadNotifications={unreadNotifications}
        onOpenProfile={onOpenProfile}
        isSuperAdmin={isSuperAdmin}
      />
      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-7">
        <section className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-[28px]">Hoje</h1>
            <p className="mt-1 text-[13px] text-home-muted">
              Olá, {user.name.trim().split(" ")[0]}. {painel ? situacao : ""}
            </p>
            {painel?.config?.modoTeste.length ? (
              <p className="mt-1 text-xs text-home-orange">
                Modo de teste: só final {painel.config.modoTeste.join(", ")} recebe mensagem.
              </p>
            ) : null}
            {painel?.execucao?.erro && (
              <p className="mt-1 text-xs text-home-orange">{painel.execucao.erro}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BOTAO} onClick={() => irPara("semana")}>
              Montar minha semana
            </button>
            <button type="button" className={BOTAO_NEUTRO} onClick={() => irPara("canvas")}>
              Canvas
            </button>
            <button type="button" className={BOTAO_NEUTRO} onClick={onNewCampaign}>
              <Plus className="size-4" /> Nova campanha
            </button>
          </div>
        </section>

        {erro && (
          <section className={PAINEL}>
            <p className="text-xs text-home-orange">{erro}</p>
            <button type="button" className={`${BOTAO_NEUTRO} mt-2`} onClick={carregar}>
              Tentar de novo
            </button>
          </section>
        )}
        {!painel && !erro && <Loader2 className="h-5 w-5 animate-spin text-home-orange" />}

        {n && (
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            {(
              [
                ["Captados", n.captados],
                ["Aguardando autorização", n.aguardandoAutorizacao],
                ["Na fila", n.naFila],
                ["Abordados", n.abordados],
                ["Responderam", n.responderam],
                ["Qualificados", n.qualificados],
                ["Reuniões marcadas", n.reunioes],
              ] as const
            ).map(([rotulo, valor]) => (
              <article key={rotulo} className={PAINEL}>
                <p className="text-2xl font-extrabold text-white">{valor}</p>
                <p className="mt-1 text-[11px] text-home-muted">{rotulo}</p>
              </article>
            ))}
          </section>
        )}

        {painel && (
          <section className="grid gap-4 lg:grid-cols-2">
            <article className={PAINEL}>
              <h2 className="text-sm font-bold text-white">Esperando o vendedor</h2>
              {painel.aguardandoVendedor.length === 0 ? (
                <p className="mt-2 text-xs text-home-muted">Nenhuma conversa esperando você.</p>
              ) : (
                <ul className="mt-2 divide-y divide-white/5">
                  {painel.aguardandoVendedor.map((c) => (
                    <li key={c.id}>
                      <a
                        href={`/dashboard?secao=whatsapp&conversa=${c.id}`}
                        className="flex items-center justify-between gap-3 py-2 text-xs text-white hover:text-home-orange"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">
                            {c.contact_name ?? "Contato"}
                          </span>
                          <span className="block truncate text-[11px] text-home-muted">
                            {c.last_message_preview}
                          </span>
                        </span>
                        <ArrowRight className="size-3.5 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              {n && n.aguardandoAutorizacao > 0 && (
                <div className="mt-3 border-t border-white/5 pt-3">
                  <p className="text-xs text-home-muted">
                    {n.aguardandoAutorizacao} contatos captados hoje esperam autorização registrada
                    na ficha antes de receber mensagem.
                  </p>
                  <button type="button" className={`${BOTAO_NEUTRO} mt-2`} onClick={onOpenLeads}>
                    Abrir leads
                  </button>
                </div>
              )}
            </article>
            <article className={PAINEL}>
              <h2 className="text-sm font-bold text-white">O que a máquina fez</h2>
              {painel.registros.length === 0 ? (
                <p className="mt-2 text-xs text-home-muted">Nenhuma ação registrada ainda.</p>
              ) : (
                <ul className="mt-2 divide-y divide-white/5">
                  {painel.registros.map((r, i) => (
                    <li key={`${r.created_at}-${i}`} className="flex justify-between gap-3 py-2">
                      <span className="text-xs text-white">
                        {r.no}: {r.resultado}
                        {r.erro ? ` (${r.erro})` : ""}
                      </span>
                      <span className="shrink-0 text-[10px] text-home-muted">
                        {new Date(r.created_at).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        )}
      </main>
    </div>
  );
}
