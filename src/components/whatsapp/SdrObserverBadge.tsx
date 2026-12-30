import { useEffect, useState } from "react";
import { Bot, Hand, Play } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getActiveOrganizationContext } from "@/lib/active-organization";

interface SdrObserverBadgeProps {
  conversaId: string;
}

export function SdrObserverBadge({ conversaId }: SdrObserverBadgeProps) {
  const [state, setState] = useState<{
    aiEnabled: boolean;
    aiPaused: boolean;
    turns: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    // O servidor pausa a IA quando uma pessoa responde (tela ou aparelho): relê o estado de
    // tempo em tempo para o aviso "humano assumiu" aparecer sem recarregar a página.
    const carregar = async () => {
      try {
        const { data } = await supabase
          .from("wa_conversas")
          .select("ai_enabled,ai_paused,ai_turns_count")
          .eq("id", conversaId)
          .maybeSingle();
        if (!active || !data) {
          if (active) setState(null);
          return;
        }
        const row = data as unknown as {
          ai_enabled?: boolean | null;
          ai_paused?: boolean | null;
          ai_turns_count?: number | null;
        };
        setState({
          aiEnabled: Boolean(row.ai_enabled),
          aiPaused: Boolean(row.ai_paused),
          turns: Number(row.ai_turns_count ?? 0),
        });
      } catch {
        if (active) setState(null);
      }
    };
    void carregar();
    const timer = setInterval(() => void carregar(), 6_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [conversaId]);

  if (!state) return null;
  if (!state.aiEnabled)
    return (
      <div className="mt-1">
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
          <Hand className="h-3 w-3" /> Atendendo: humano (IA não ligada nesta conversa)
        </span>
      </div>
    );

  const alternar = async () => {
    setBusy(true);
    try {
      const org = await getActiveOrganizationContext();
      const assumir = !state.aiPaused;
      // Assumir pausa a IA; devolver chama a função própria, que registra a nota e faz a IA
      // retomar com o histórico (sem responder sozinha a mensagem antiga).
      const { data: ok, error } = assumir
        ? await supabase.rpc(
            "wa_set_conversation_ai_paused" as never,
            { p_org: org.orgId, p_conversa_id: conversaId, p_paused: true } as never,
          )
        : await supabase.rpc(
            "wa_devolver_para_ia" as never,
            { p_org: org.orgId, p_conversa_id: conversaId } as never,
          );
      if (error || !ok) throw error ?? new Error("Não foi possível atualizar o atendimento.");
      setState((prev) => (prev ? { ...prev, aiPaused: assumir } : null));
      toast.success(
        assumir
          ? "Você assumiu a conversa. A IA não responde até você devolver."
          : "Atendimento devolvido à IA. Ela retoma com o histórico desta conversa.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar o atendimento.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
          state.aiPaused
            ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
            : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
        }`}
      >
        <Bot className="h-3 w-3" />
        {state.aiPaused
          ? "Atendendo: humano (a IA não responde nesta conversa)"
          : `Atendendo: IA · ${state.turns} ${state.turns === 1 ? "resposta" : "respostas"}`}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={alternar}
        className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-200 transition hover:border-orange-500/60 hover:text-white disabled:opacity-50"
      >
        {state.aiPaused ? (
          <>
            <Play className="h-2.5 w-2.5 text-emerald-400" /> Devolver para a IA
          </>
        ) : (
          <>
            <Hand className="h-2.5 w-2.5 text-orange-400" /> Assumir Conversa
          </>
        )}
      </button>
    </div>
  );
}
