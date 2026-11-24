import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { FlowLogoMark } from "@/components/home-publica/HomeIcons";
import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [{ title: "Redefinir senha — Flow Business" }],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // "checando" até o Supabase processar o link; "invalido" se o link expirou/já foi usado.
  const [linkEstado, setLinkEstado] = useState<"checando" | "ok" | "invalido">("checando");

  useEffect(() => {
    // O Supabase devolve falhas do link no fragmento (#error_code=otp_expired...).
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    if (hash.get("error") || query.get("error")) {
      setLinkEstado("invalido");
      return;
    }

    // Acessar o client aqui já inicia a leitura do link (tokens no fragmento ou ?code=).
    const { data: sub } = supabase.auth.onAuthStateChange((evento, sessao) => {
      if (evento === "PASSWORD_RECOVERY" || (evento === "SIGNED_IN" && sessao)) {
        setLinkEstado("ok");
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setLinkEstado("ok");
    });
    // Sem sessão de recuperação após alguns segundos, o link não serve mais.
    const prazo = window.setTimeout(() => {
      setLinkEstado((atual) => (atual === "checando" ? "invalido" : atual));
    }, 6000);
    return () => {
      sub.subscription.unsubscribe();
      window.clearTimeout(prazo);
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (linkEstado === "invalido") {
      setError("Este link expirou ou já foi usado. Peça um novo link de recuperação.");
      return;
    }
    setLoading(true);

    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setInfo("Senha atualizada com sucesso! Redirecionando para o painel...");
      setTimeout(() => navigate({ to: "/dashboard", replace: true }), 1200);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar a senha");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#04060a] px-4 font-sans antialiased text-white relative overflow-hidden">
      {/* Glow de fundo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ff6200]/15 blur-[120px]"
      />

      <div className="w-full max-w-md space-y-6 rounded-3xl border border-white/[0.08] bg-[#070b13] p-8 sm:p-10 shadow-2xl backdrop-blur-md">
        {/* Topo com Logo e voltar */}
        <div className="flex items-center justify-between">
          <Link
            to="/auth"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar ao login
          </Link>
          <FlowLogoMark className="h-7 w-7" />
        </div>

        <div className="text-center space-y-1.5 pt-2">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Defina uma nova senha
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Digite sua nova credencial de acesso abaixo.
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="password"
              className="block text-xs font-bold text-slate-300 uppercase tracking-wider"
            >
              Nova senha
            </label>
            <div className="relative">
              <input
                id="password"
                type={show ? "text" : "password"}
                required
                minLength={8}
                placeholder="Mínimo de 8 caracteres"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-white"
                aria-label={show ? "Ocultar senha" : "Mostrar senha"}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {linkEstado === "invalido" && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/40 p-3 text-xs text-amber-200">
              Este link de recuperação expirou ou já foi usado.{" "}
              <Link to="/auth" className="font-bold underline">
                Volte ao login e use “Esqueci minha senha”
              </Link>{" "}
              para receber um novo.
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-xs text-red-300">
              {error}
            </div>
          )}
          {info && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/40 p-3 text-xs text-emerald-300">
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || linkEstado === "invalido"}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#ff6200] text-sm font-bold text-white shadow-[0_0_20px_rgba(255,98,0,0.35)] transition-all hover:bg-[#e05600] disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Atualizando...</span>
              </>
            ) : (
              "Atualizar senha"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
