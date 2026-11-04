import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { FlowLogoMark } from "@/components/home-publica/HomeIcons";
import { ArrowLeft, Eye, EyeOff, Sparkles, Users, Layers, Loader2 } from "lucide-react";
import { posthog } from "@/lib/posthog";
import { lerConfigPublica } from "@/services/config-publica";
import { z } from "zod";
import { validarEmailAutentico } from "@/lib/email-validation";

const authSearchSchema = z.object({
  mode: z.enum(["signin", "signup", "forgot"]).optional(),
  tab: z.string().optional(),
  plano: z.string().optional(),
  ciclo: z.string().optional(),
});

const cadastroSchema = z
  .object({
    nome: z.string().trim().min(2, "Informe seu nome completo."),
    email: z.string().trim().email("Informe um e-mail válido."),
    phone: z.string().trim().min(8, "Informe um telefone/WhatsApp válido."),
    password: z.string().min(8, "A senha deve ter pelo menos 8 caracteres."),
    confirmPassword: z.string(),
  })
  .refine((dados) => validarEmailAutentico(dados.email).valido, {
    message:
      "Endereço de e-mail inválido ou descartável (@teste, @fake, etc.). Utilize um e-mail autêntico.",
    path: ["email"],
  })
  .refine((dados) => dados.password === dados.confirmPassword, {
    message: "As senhas não coincidem.",
    path: ["confirmPassword"],
  });

export const Route = createFileRoute("/auth")({
  validateSearch: authSearchSchema,
  head: () => ({
    meta: [
      { title: "Entrar ou Criar Conta — Flow Business" },
      {
        name: "description",
        content:
          "Acesse sua conta ou cadastre-se no Flow Business. Mais vendas, prospecção e resultados com IA e automação.",
      },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const initialMode =
    search.mode === "signup" || search.tab === "signup"
      ? "signup"
      : search.mode === "forgot"
        ? "forgot"
        : "signin";

  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(initialMode);
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [cadastroAtivo, setCadastroAtivo] = useState(true);
  const [termosAtivo, setTermosAtivo] = useState(false);
  const [aceitouTermos, setAceitouTermos] = useState(false);

  useEffect(() => {
    if (search.mode === "signup" || search.tab === "signup") {
      setMode("signup");
    } else if (search.mode === "signin") {
      setMode("signin");
    }
  }, [search.mode, search.tab]);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      if (data.user) {
        // Verificar portão de aprovação antes de ir para o dashboard
        const { data: perfil } = await supabase
          .from("profiles")
          .select("is_super_admin, acesso_liberado")
          .eq("id", data.user.id)
          .maybeSingle();

        if (perfil?.is_super_admin === true || perfil?.acesso_liberado === true) {
          navigate({ to: "/dashboard", replace: true });
        } else {
          navigate({ to: "/aguardando-aprovacao", replace: true });
        }
      }
    });

    // Configurações públicas (admin -> Painel de controle)
    lerConfigPublica().then((c) => {
      setCadastroAtivo(c.cadastro_usuario_ativo);
      setTermosAtivo(c.termos_condicoes_ativo);
    });
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setInfo("Enviamos o link de redefinição de senha. Verifique seu e-mail.");
        return;
      }

      if (mode === "signup") {
        if (!cadastroAtivo) {
          setError("Cadastro de novos usuários está temporariamente desativado.");
          return;
        }

        if (termosAtivo && !aceitouTermos) {
          setError("Você precisa aceitar os Termos e Condições para criar uma conta.");
          return;
        }

        const validacao = cadastroSchema.safeParse({
          nome,
          email,
          phone,
          password,
          confirmPassword,
        });

        if (!validacao.success) {
          setError(validacao.error.issues[0]?.message ?? "Revise os dados do cadastro.");
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: validacao.data.email,
          password: validacao.data.password,
          options: {
            data: {
              full_name: validacao.data.nome,
              phone: validacao.data.phone,
            },
            emailRedirectTo: `${window.location.origin}/aguardando-aprovacao`,
          },
        });

        if (error) throw error;
        posthog.capture("user_signed_up", { email });

        if (data.session) {
          navigate({ to: "/aguardando-aprovacao", replace: true });
        } else {
          setInfo(
            "Conta criada com sucesso! Confirme seu e-mail e aguarde a aprovação do administrador.",
          );
        }
        return;
      } else {
        const { data: authData, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) throw error;

        if (authData.user) {
          const { data: perfil } = await supabase
            .from("profiles")
            .select("is_super_admin, acesso_liberado")
            .eq("id", authData.user.id)
            .maybeSingle();

          if (perfil?.is_super_admin === true || perfil?.acesso_liberado === true) {
            navigate({ to: "/dashboard", replace: true });
          } else {
            navigate({ to: "/aguardando-aprovacao", replace: true });
          }
          return;
        }
      }

      navigate({ to: "/dashboard", replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na autenticação");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full bg-[#04060a] text-foreground font-sans antialiased overflow-x-hidden selection:bg-[#ff6200]/30 selection:text-white">
      {/* 🟧 PAINEL ESQUERDO: Apresentação Comercial (~52% no desktop, oculto em mobile) */}
      <div className="relative hidden w-[52%] flex-col justify-between overflow-hidden border-r border-white/[0.08] bg-[#04060a] p-8 sm:p-10 lg:p-12 xl:p-14 lg:flex">
        {/* Glows e Arcos de Luz de Fundo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-[#ff6200]/15 blur-[120px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 -right-32 h-[450px] w-[450px] -translate-y-1/2 rounded-full bg-[#ff6200]/10 blur-[140px]"
        />

        {/* 1. TOPO: Logo Oficial + Badge */}
        <div className="relative z-10">
          <Link to="/" className="inline-flex items-center gap-2.5 group">
            <FlowLogoMark className="h-8 w-8 transition-transform group-hover:scale-105" />
            <span className="font-sans text-xl font-extrabold tracking-tight text-white">
              Flow Business
            </span>
          </Link>

          <div className="mt-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6200]/50 bg-[#ff6200]/10 px-4 py-1.5 text-xs font-bold text-[#ff8c42] shadow-[0_0_15px_rgba(255,98,0,0.15)]">
              <Sparkles className="h-3.5 w-3.5 text-[#ff6200]" />
              <span>Automação comercial com IA</span>
            </div>

            <h1 className="mt-5 text-3xl sm:text-4xl xl:text-5xl font-extrabold tracking-tight text-white leading-[1.16]">
              Mais vendas, prospecção e resultados com IA{" "}
              <span className="text-[#ff6200]">e automação.</span>
            </h1>

            <p className="mt-4 text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
              A plataforma completa para atrair, qualificar e converter mais leads, integrando canais,
              automação e inteligência artificial na sua operação comercial.
            </p>
          </div>
        </div>

        {/* 2. MOCKUP CENTRAL INCLINADO (Perspectiva 3D com Interface Escura e Gráficos Laranja) */}
        <div className="relative z-10 my-4 flex items-center justify-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-[#ff6200]/15 blur-[60px]"
          />
          <img
            src="/auth-mockup-blend.png"
            alt="Painel Flow Business — Visão Geral e Indicadores"
            className="relative z-10 w-full max-w-[510px] object-contain drop-shadow-[0_20px_40px_rgba(0,0,0,0.9)] transition-transform duration-700 hover:scale-[1.02]"
          />
        </div>

        {/* 3. CARDS INFERIORES */}
        <div className="relative z-10">
          <div className="grid grid-cols-2 gap-4 max-w-xl">
            {/* Card 01: Leads gerados */}
            <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#090e18]/85 p-4 shadow-lg backdrop-blur-md transition-colors hover:border-white/20">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ff6200]/15 border border-[#ff6200]/30 text-[#ff6200]">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-extrabold text-white tracking-tight">+50 mil</div>
                <div className="text-xs text-slate-400">Leads gerados por mês</div>
              </div>
            </div>

            {/* Card 02: Canais integrados */}
            <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#090e18]/85 p-4 shadow-lg backdrop-blur-md transition-colors hover:border-white/20">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ff6200]/15 border border-[#ff6200]/30 text-[#ff6200]">
                <Layers className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-extrabold text-white tracking-tight">12+</div>
                <div className="text-xs text-slate-400">Canais integrados</div>
              </div>
            </div>
          </div>

          {/* 4. RODAPÉ ESQUERDO */}
          <div className="mt-8 flex items-center justify-between border-t border-white/[0.06] pt-5 text-xs text-slate-500">
            <p>© 2026 Flow Business. Todos os direitos reservados.</p>
            <Link to="/privacy" className="text-slate-400 hover:text-white transition-colors">
              Privacidade
            </Link>
          </div>
        </div>
      </div>

      {/* 🟦 PAINEL DIREITO: Autenticação (~48% no desktop, 100% no mobile) */}
      <div className="relative flex w-full lg:w-[48%] flex-col justify-between bg-[#070b13] p-6 sm:p-10 lg:p-12 xl:p-14 overflow-y-auto min-h-screen">
        {/* Glow sutil no topo do formulário */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-0 h-72 w-72 rounded-full bg-[#ff6200]/5 blur-[100px]"
        />

        {/* TOPO: Voltar ao site e Logo Mobile */}
        <div className="relative z-10 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white transition-colors group"
          >
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
            <span>Voltar ao site</span>
          </Link>

          <div className="lg:hidden">
            <Link to="/" className="flex items-center gap-2">
              <FlowLogoMark className="h-7 w-7" />
              <span className="font-sans text-sm font-extrabold text-white">Flow Business</span>
            </Link>
          </div>
        </div>

        {/* CAIXA CENTRAL DO FORMULÁRIO */}
        <div className="relative z-10 mx-auto my-auto w-full max-w-sm space-y-6 py-8">
          {/* SELETOR DE ABAS: Entrar | Criar conta */}
          {mode !== "forgot" && cadastroAtivo && (
            <div className="flex rounded-2xl border border-white/10 bg-[#090d16] p-1.5 shadow-inner">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setMode("signin");
                }}
                className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  mode === "signin"
                    ? "bg-[#121824] text-white border border-[#ff6200] shadow-[0_0_15px_rgba(255,98,0,0.3)]"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setMode("signup");
                }}
                className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  mode === "signup"
                    ? "bg-[#121824] text-white border border-[#ff6200] shadow-[0_0_15px_rgba(255,98,0,0.3)]"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Criar conta
              </button>
            </div>
          )}

          {/* CABEÇALHO DO MODO */}
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {mode === "signin"
                ? "Bem-vindo de volta"
                : mode === "signup"
                  ? "Crie sua conta"
                  : "Redefina sua senha"}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              {mode === "signin"
                ? "Entre para acessar seu painel."
                : mode === "signup"
                  ? "Comece a encontrar leads em segundos."
                  : "Informe seu e-mail e enviaremos um link de redefinição."}
            </p>
          </div>

          {/* FORMULÁRIO */}
          <form onSubmit={submit} className="space-y-4">
            {/* CAMPOS DE CADASTRO */}
            {mode === "signup" && (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="nome" className="block text-xs font-bold text-slate-300">
                    Nome completo
                  </label>
                  <input
                    id="nome"
                    type="text"
                    required
                    placeholder="Seu nome completo"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="email" className="block text-xs font-bold text-slate-300">
                    E-mail profissional
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    placeholder="seuemail@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="phone" className="block text-xs font-bold text-slate-300">
                    Telefone / WhatsApp
                  </label>
                  <input
                    id="phone"
                    type="tel"
                    required
                    placeholder="(11) 99999-9999"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="password-signup" className="block text-xs font-bold text-slate-300">
                    Criar senha
                  </label>
                  <div className="relative">
                    <input
                      id="password-signup"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      placeholder="Mínimo de 8 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-white"
                      aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="confirm-password" className="block text-xs font-bold text-slate-300">
                    Confirmar senha
                  </label>
                  <div className="relative">
                    <input
                      id="confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      required
                      minLength={8}
                      placeholder="Repita sua senha"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-white"
                      aria-label={showConfirmPassword ? "Ocultar confirmação" : "Mostrar confirmação"}
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {confirmPassword.length > 0 && password !== confirmPassword && (
                    <p className="text-xs text-red-400">As senhas não coincidem.</p>
                  )}
                </div>
              </>
            )}

            {/* CAMPOS DE LOGIN */}
            {mode === "signin" && (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="email" className="block text-xs font-bold text-slate-300">
                    E-mail
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    placeholder="seuemail@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="password" className="block text-xs font-bold text-slate-300">
                      Senha
                    </label>
                    <button
                      type="button"
                      className="text-xs font-semibold text-[#ff8c42] hover:text-[#ff6200] hover:underline"
                      onClick={() => {
                        setError(null);
                        setInfo(null);
                        setMode("forgot");
                      }}
                    >
                      Esqueceu a senha?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 pr-11 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-400 hover:text-white"
                      aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* MODO RECUPERAÇÃO DE SENHA */}
            {mode === "forgot" && (
              <div className="space-y-1.5">
                <label htmlFor="email" className="block text-xs font-bold text-slate-300">
                  E-mail cadastrado
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  placeholder="seuemail@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#090d16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#ff6200] focus:outline-none focus:ring-1 focus:ring-[#ff6200]/50 transition-colors"
                />
              </div>
            )}

            {/* CHECKBOX DE TERMOS (CADASTRO) */}
            {mode === "signup" && termosAtivo && (
              <label className="flex items-start gap-2.5 text-xs text-slate-400 select-none cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={aceitouTermos}
                  onChange={(e) => setAceitouTermos(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#090d16] text-[#ff6200] focus:ring-[#ff6200]/40"
                />
                <span>
                  Li e concordo com os{" "}
                  <Link to="/terms" target="_blank" className="text-[#ff8c42] underline hover:text-[#ff6200]">
                    Termos de Uso e Condições
                  </Link>
                </span>
              </label>
            )}

            {/* FEEDBACK DE ERRO E INFORMAÇÃO */}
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

            {/* BOTÃO PRINCIPAL */}
            <button
              type="submit"
              disabled={loading}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#ff6200] text-sm font-bold text-white shadow-[0_0_20px_rgba(255,98,0,0.35)] transition-all hover:bg-[#e05600] hover:shadow-[0_0_28px_rgba(255,98,0,0.5)] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Aguarde...</span>
                </>
              ) : mode === "signin" ? (
                "Entrar"
              ) : mode === "signup" ? (
                "Criar conta"
              ) : (
                "Enviar link de redefinição"
              )}
            </button>
          </form>

          {/* ALTERNADOR INFERIOR DE LOGIN / CADASTRO */}
          {(mode !== "signin" || cadastroAtivo) && (
            <div className="text-center pt-2">
              <button
                type="button"
                className="text-xs text-slate-400 hover:text-white transition-colors"
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setConfirmPassword("");
                  setMode(mode === "signin" ? "signup" : "signin");
                }}
              >
                {mode === "signin" ? (
                  <span>
                    Não tem conta? <span className="font-bold text-[#ff8c42] hover:underline">Cadastre-se</span>
                  </span>
                ) : mode === "signup" ? (
                  <span>
                    Já tem conta? <span className="font-bold text-[#ff8c42] hover:underline">Entrar</span>
                  </span>
                ) : (
                  <span>
                    Lembrou da senha? <span className="font-bold text-[#ff8c42] hover:underline">Voltar para entrar</span>
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        {/* RODAPÉ DIREITO: Termos de Serviço */}
        <div className="relative z-10 text-center text-xs text-slate-500 pt-6">
          Ao continuar, você concorda com nossos{" "}
          <Link to="/terms" className="text-[#ff8c42] hover:underline">
            Termos de Serviço
          </Link>
          .
        </div>
      </div>
    </div>
  );
}
