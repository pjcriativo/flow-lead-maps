// Tela CONFIGURAÇÕES do painel Super Admin — layout unificado (preto profundo, grafite e laranja)
// sem coluna duplicada "Navegue até". Preserva integralmente todas as 12 seções, o pool Apify
// (rodízio automático, saldos reais, auditoria), cofre AES-256-GCM, controles globais e diagnóstico
// técnico do Instagram.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Settings2,
  ImageIcon,
  Mail,
  KeyRound,
  Target,
  ShieldCheck,
  FileCode2,
  Wrench,
  Puzzle,
  Languages,
  Share2,
  Loader2,
  Save,
  ChevronRight,
  AlertTriangle,
  UserCog,
  Eye,
  EyeOff,
  Lock,
  Link2,
  BookOpen,
  Layers,
  Database,
  Play,
  Pencil,
  Trash2,
  Power,
  ZapOff,
  Clock,
  CheckCircle2,
  XCircle,
  ExternalLink,
  X,
  Plus,
  RefreshCw,
} from "lucide-react";
import { SecaoAgenteWhatsapp } from "./AdminAgenteWhatsapp";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { z } from "zod";
import { adminAcao } from "@/services/admin";
import { atualizarPerfilUsuario, lerPerfilCompleto, uploadAvatarUsuario } from "@/services/perfil";
import { IA_CENTRAL_HABILITADA } from "@/services/ia-catalogo";

/* ─────────────────────────────── modelo ─────────────────────────────── */

type Config = {
  // Controle básico
  nome_plataforma: string | null;
  moeda: string | null;
  simbolo_moeda: string | null;
  fuso_horario: string | null;
  cor_base: string | null;
  cor_secundaria: string | null;
  modelo_openai: string | null;
  modelo_ia: string | null;
  max_leads_busca: number | null;
  fonte_leads_padrao: string | null;
  // Limites e operação
  teto_rodada_usd: number | null;
  teto_mes_usd: number | null;
  teto_redes_rodada_usd: number | null;
  teto_redes_mes_usd: number | null;
  dias_validade_site: number | null;
  intervalo_disparo_min_seg: number | null;
  intervalo_disparo_max_seg: number | null;
  // Logotipo e Favicon
  logo_url: string | null;
  favicon_url: string | null;
  // E-mail
  remetente_nome_padrao: string | null;
  remetente_email_padrao: string | null;
  // SEO / LGPD / CSS
  seo_titulo: string | null;
  seo_descricao: string | null;
  gdpr_texto: string | null;
  css_personalizado: string | null;
  // Painel de controle
  cadastro_usuario_ativo: boolean;
  termos_condicoes_ativo: boolean;
  modo_manutencao_ativo: boolean;
  instagram_oauth_ativo: boolean;
};

type MetaOAuthStatus = {
  prerequisitesConfigured: boolean;
  missingSecrets: string[];
};

const instagramDiagnosticsSchema = z.object({
  services: z.object({
    oauthEnabled: z.boolean(),
    oauthConfigured: z.boolean(),
    webhookConfigured: z.boolean(),
  }),
  accounts: z.array(
    z.object({
      id: z.string().uuid(),
      workspaceId: z.string().uuid(),
      workspaceName: z.string(),
      internalName: z.string(),
      username: z.string().nullable(),
      provider: z.string(),
      status: z.string(),
      metaUserId: z.string().nullable(),
      externalAccountId: z.string().nullable(),
      accountType: z.string().nullable(),
      permissions: z.array(z.string()),
      connectedAt: z.string().nullable(),
      lastWebhookAt: z.string().nullable(),
      tokenExpiresAt: z.string().nullable(),
      errorCode: z.string().nullable(),
      updatedAt: z.string().nullable(),
    }),
  ),
});

type InstagramDiagnostics = z.infer<typeof instagramDiagnosticsSchema>;

const VAZIA: Config = {
  nome_plataforma: null,
  moeda: null,
  simbolo_moeda: null,
  fuso_horario: null,
  cor_base: null,
  cor_secundaria: null,
  modelo_openai: null,
  modelo_ia: null,
  max_leads_busca: null,
  fonte_leads_padrao: null,
  teto_rodada_usd: null,
  teto_mes_usd: null,
  teto_redes_rodada_usd: null,
  teto_redes_mes_usd: null,
  dias_validade_site: null,
  intervalo_disparo_min_seg: null,
  intervalo_disparo_max_seg: null,
  logo_url: null,
  favicon_url: null,
  remetente_nome_padrao: null,
  remetente_email_padrao: null,
  seo_titulo: null,
  seo_descricao: null,
  gdpr_texto: null,
  css_personalizado: null,
  cadastro_usuario_ativo: true,
  termos_condicoes_ativo: false,
  modo_manutencao_ativo: false,
  instagram_oauth_ativo: false,
};

export type SecaoConfig =
  | "basicas"
  | "logo"
  | "email"
  | "chaves"
  | "seo"
  | "lgpd"
  | "css"
  | "manutencao"
  | "plugins"
  | "idioma"
  | "sociais"
  | "agente-wa";

const ROTULO_SECAO: Record<SecaoConfig, string> = {
  basicas: "Configurações básicas",
  logo: "Logotipo e Favicon",
  email: "E-mail e Notificação",
  chaves: "Chaves e Integrações",
  "agente-wa": "Agente do WhatsApp",
  seo: "SEO",
  lgpd: "Política de LGPD",
  css: "CSS personalizado",
  manutencao: "Manutenção",
  plugins: "Plugins",
  idioma: "Linguagem",
  sociais: "Credenciais sociais",
};

const FUSOS = [
  "America/Sao_Paulo",
  "America/Fortaleza",
  "America/Recife",
  "America/Bahia",
  "America/Manaus",
  "America/Cuiaba",
  "America/Rio_Branco",
  "UTC",
];

function formatUsd(value: number): string {
  return `US$ ${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/* ──────────────────────────── componentes base (dark/grafite/laranja) ──────────────────────────── */

const INPUT_CLS =
  "h-10 w-full rounded-lg border border-[#232732] bg-[#0B0C0E] px-3.5 text-sm text-white transition-all placeholder:text-slate-500 hover:border-[#F97316]/40 focus:border-[#F97316] focus:outline-none focus:ring-1 focus:ring-[#F97316]";

function Campo({
  rotulo,
  fonte,
  valor,
  onChange,
  placeholder,
  type = "text",
  obrigatorio,
}: {
  rotulo: string;
  fonte?: string;
  valor: string;
  onChange: (v: string) => void;
  placeholder: string;
  type?: string;
  obrigatorio?: boolean;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-slate-200">
        {rotulo}
        {obrigatorio && <span className="ml-0.5 text-[#F97316]">*</span>}
      </label>
      <input
        type={type}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={INPUT_CLS}
      />
      {fonte && <p className="mt-1.5 text-[11px] leading-snug text-slate-400">{fonte}</p>}
    </div>
  );
}

function CampoCor({
  rotulo,
  fonte,
  valor,
  onChange,
}: {
  rotulo: string;
  fonte?: string;
  valor: string;
  onChange: (v: string) => void;
}) {
  const hex = /^#?[0-9a-fA-F]{6}$/.test(valor)
    ? valor.startsWith("#")
      ? valor
      : `#${valor}`
    : "#000000";
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-slate-200">{rotulo}</label>
      <div className="flex h-10 items-stretch overflow-hidden rounded-lg border border-[#232732] bg-[#0B0C0E] transition-all focus-within:border-[#F97316] focus-within:ring-1 focus-within:ring-[#F97316] hover:border-[#F97316]/40">
        <input
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          placeholder="ex.: 2563EB"
          className="min-w-0 flex-1 bg-transparent px-3.5 text-sm text-white outline-none placeholder:text-slate-500"
        />
        <label className="relative w-14 shrink-0 cursor-pointer border-l border-[#232732]" style={{ backgroundColor: hex }}>
          <input
            type="color"
            value={hex}
            onChange={(e) => onChange(e.target.value.replace("#", ""))}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label={`Escolher ${rotulo}`}
          />
        </label>
      </div>
      {fonte && <p className="mt-1.5 text-[11px] leading-snug text-slate-400">{fonte}</p>}
    </div>
  );
}

function CampoSelect({
  rotulo,
  fonte,
  valor,
  onChange,
  children,
  obrigatorio,
}: {
  rotulo: string;
  fonte?: string;
  valor: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
  obrigatorio?: boolean;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-slate-200">
        {rotulo}
        {obrigatorio && <span className="ml-0.5 text-[#F97316]">*</span>}
      </label>
      <select
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT_CLS} cursor-pointer`}
      >
        {children}
      </select>
      {fonte && <p className="mt-1.5 text-[11px] leading-snug text-slate-400">{fonte}</p>}
    </div>
  );
}

function CampoArea({
  rotulo,
  fonte,
  valor,
  onChange,
  placeholder,
  linhas = 6,
  mono,
}: {
  rotulo: string;
  fonte?: string;
  valor: string;
  onChange: (v: string) => void;
  placeholder: string;
  linhas?: number;
  mono?: boolean;
}) {
  return (
    <div className="sm:col-span-2">
      <label className="mb-1.5 block text-xs font-medium text-slate-200">{rotulo}</label>
      <textarea
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={linhas}
        className={`w-full rounded-lg border border-[#232732] bg-[#0B0C0E] px-3.5 py-2.5 text-sm text-white transition-all placeholder:text-slate-500 hover:border-[#F97316]/40 focus:border-[#F97316] focus:outline-none focus:ring-1 focus:ring-[#F97316] ${mono ? "font-mono text-xs" : ""}`}
      />
      {fonte && <p className="mt-1.5 text-[11px] leading-snug text-slate-400">{fonte}</p>}
    </div>
  );
}

/** Campo de CHAVE escrita-apenas (cofre): mostra o status mascarado e aceita um valor novo. */
function CampoChaveCofre({
  rotulo,
  fonte,
  status,
  valor,
  onChange,
}: {
  rotulo: string;
  fonte?: string;
  status: { configurada: boolean; ultimos4: string | null } | null;
  valor: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-slate-200">{rotulo}</label>
      <input
        type="password"
        autoComplete="off"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          status?.configurada
            ? `••••••••••••${status.ultimos4 ?? ""} — cole outra para trocar`
            : "cole a chave para configurar"
        }
        className={`${INPUT_CLS} font-mono placeholder:font-sans`}
      />
      <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
        {status?.configurada ? (
          <span className="text-emerald-400">Configurada ✓</span>
        ) : (
          <span className="text-slate-500">Não configurada ✗</span>
        )}
        {fonte ? ` · ${fonte}` : ""}
      </p>
    </div>
  );
}

function CardSecao({
  titulo,
  Icon,
  descricao,
  children,
}: {
  titulo: string;
  Icon: typeof Settings2;
  descricao?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-lg">
      <div className="flex items-center gap-3 border-b border-[#1E222A] px-6 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
          <Icon className="h-4.5 w-4.5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-white leading-tight">{titulo}</h3>
          {descricao && <p className="text-xs text-slate-400">{descricao}</p>}
        </div>
      </div>
      <div className="grid gap-5 p-6 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function CardEmBreve({
  titulo,
  Icon,
  motivo,
}: {
  titulo: string;
  Icon: typeof Settings2;
  motivo: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[#262B36] bg-[#12141A]/70 p-8 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#232732] bg-[#161820] text-slate-400">
        <Icon className="h-5 w-5" />
      </span>
      <div className="mt-3 flex items-center justify-center gap-2">
        <h3 className="text-lg font-bold text-slate-200">{titulo}</h3>
        <span className="rounded-full border border-[#F97316]/40 bg-[#F97316]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#F97316]">
          Em breve
        </span>
      </div>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">{motivo}</p>
    </div>
  );
}

function Toggle({
  rotulo,
  checked,
  onChange,
  disabled,
  motivo,
}: {
  rotulo: string;
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  motivo?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border border-[#1E222A] bg-[#0E1015] px-4 py-3 ${disabled ? "opacity-50" : ""}`}
      title={motivo}
    >
      <div className="min-w-0">
        <span className="block text-sm font-medium text-slate-200">{rotulo}</span>
        {motivo && <span className="block text-[11px] text-slate-400 truncate">{motivo}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? "bg-[#F97316]" : "bg-[#232732]"
        } ${disabled ? "cursor-not-allowed" : "cursor-pointer hover:opacity-90"}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
            checked ? "translate-x-[22px]" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

/* ─────────────── Pool de chaves Apify (rodízio por esgotamento) ─────────────── */

type ChavePoolApify = {
  id: string;
  apelido: string;
  ultimos4: string;
  ordem: number;
  status: "ativa" | "esgotada" | "invalida" | "desativada";
  esgotada_em: string | null;
  ultimo_uso: string | null;
  credito_estimado: number | null;
  gasto_acumulado: number;
  testada_em: string | null;
  teste_ok: boolean | null;
  teste_detalhe: string | null;
  conta_apify_id?: string | null;
  conta_apify_username?: string | null;
  conta_compartilhada_com?: string | null;
  creditos_plano_usd?: number | null;
  uso_mensal_usd?: number | null;
  saldo_creditos_usd?: number | null;
  limite_duro_usd?: number | null;
  saldo_limite_usd?: number | null;
  saldo_sincronizado_em?: string | null;
  saude_live?: "ok" | "invalida" | "erro" | null;
};

type AuditoriaPool = { apelido: string; acao: string; alterado_em: string };

type UltimaBusca = {
  chave_apelido: string;
  fonte: string;
  estrategia: string;
  custo_usd: number;
  criado_em: string;
  status: string;
};

type ChaveInfo = {
  nome: string;
  configurada: boolean;
  ultimos4: string | null;
  atualizado_em: string | null;
  atualizado_por: string | null;
};

type AuditoriaItem = { nome: string; alterado_em: string; email: string };

function ApifyLogoIcon() {
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#232732] bg-[#161820] shadow-inner">
      <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
        <path d="M5 10.5L16 4L14.2 19.5L5 10.5Z" fill="#F97316" />
        <path d="M16 4L27 11.2L22.5 24.5L14.2 19.5L16 4Z" fill="#00B4D8" />
        <path d="M5 10.5L14.2 19.5L22.5 24.5L11.5 27.5L5 10.5Z" fill="#22C55E" />
      </svg>
    </div>
  );
}

function resolveEstadoBadge(c: ChavePoolApify): { rotulo: string; cls: string } {
  if (c.status === "esgotada") {
    return {
      rotulo: "Esgotada",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    };
  }
  if (c.status === "desativada") {
    return {
      rotulo: "Desativada",
      cls: "border-slate-600/50 bg-slate-800/70 text-slate-300",
    };
  }
  if (c.status === "invalida" || c.saude_live === "invalida" || c.saude_live === "erro") {
    return {
      rotulo: "Erro de conexão",
      cls: "border-red-500/40 bg-red-500/15 text-red-400",
    };
  }
  if (!c.testada_em) {
    return {
      rotulo: "Aguardando sincronização",
      cls: "border-sky-500/40 bg-sky-500/15 text-sky-300",
    };
  }
  return {
    rotulo: "Ativa",
    cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-400",
  };
}

function SecaoPoolApify({
  onPoolAuditoria,
}: {
  onPoolAuditoria: (items: AuditoriaPool[]) => void;
}) {
  const [chaves, setChaves] = useState<ChavePoolApify[] | null>(null);
  const [contasAtivas, setContasAtivas] = useState(0);
  const [contasSaudeDesconhecida, setContasSaudeDesconhecida] = useState(0);
  const [erroCarregar, setErroCarregar] = useState<string | null>(null);
  const [ultimaBusca, setUltimaBusca] = useState<UltimaBusca | null>(null);
  const [apelido, setApelido] = useState("");
  const [valor, setValor] = useState("");
  const [mostrarToken, setMostrarToken] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [resultadoLinha, setResultadoLinha] = useState<Record<string, string>>({});
  const [editandoChave, setEditandoChave] = useState<ChavePoolApify | null>(null);
  const [editApelido, setEditApelido] = useState("");
  const [editToken, setEditToken] = useState("");
  const carregarRequestIdRef = useRef(0);

  // validação do token AO COLAR — e-mail/espaço não é token; o da Apify começa com apify_api_
  const valorLimpo = valor.trim();
  const avisoToken = !valorLimpo
    ? null
    : valorLimpo.includes("@") || /\s/.test(valorLimpo)
      ? "Isso parece um e-mail/texto, não um token. O token da Apify começa com “apify_api_”."
      : !valorLimpo.startsWith("apify_api_")
        ? "Não parece um token da Apify (eles começam com “apify_api_”). Confira antes de salvar."
        : null;
  const tokenBloqueado = !!valorLimpo && (valorLimpo.includes("@") || /\s/.test(valorLimpo));

  const carregar = useCallback(async () => {
    const requestId = ++carregarRequestIdRef.current;
    setErroCarregar(null);
    try {
      const r = await adminAcao("apify_pool_listar");
      if (requestId !== carregarRequestIdRef.current) return;
      if (!r.ok) throw new Error(r.detalhe || r.reason || "Falha ao ler o pool.");
      const lista = (r.chaves as ChavePoolApify[]) ?? [];
      setChaves(lista);
      setContasAtivas(Number(r.contas_ativas ?? r.ativas ?? 0));
      setContasSaudeDesconhecida(Number(r.contas_saude_desconhecida ?? 0));
      setUltimaBusca((r.ultima_busca as UltimaBusca | null) ?? null);
      onPoolAuditoria((r.auditoria as AuditoriaPool[]) ?? []);
    } catch (error) {
      if (requestId !== carregarRequestIdRef.current) return;
      setErroCarregar(error instanceof Error ? error.message : String(error));
    }
  }, [onPoolAuditoria]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const acao = async (nome: string, payload: Record<string, unknown>, okMsg?: string) => {
    setOcupado(nome + JSON.stringify(payload));
    try {
      const r = await adminAcao(nome as Parameters<typeof adminAcao>[0], payload);
      if (r.ok) {
        if (okMsg) toast.success(okMsg);
        void carregar();
      } else {
        toast.error(`Falha: ${r.reason}`);
      }
      return r;
    } finally {
      setOcupado(null);
    }
  };

  const gerarApelidoPadrao = () => {
    const existentes = new Set((chaves ?? []).map((c) => c.apelido.toLowerCase()));
    let n = (chaves?.length ?? 0) + 1;
    while (existentes.has(`chave-${n}`)) n++;
    return `chave-${n}`;
  };

  const adicionar = async () => {
    if (valorLimpo.length < 20 || tokenBloqueado) {
      toast.error("Cole um token válido da Apify (começa com apify_api_).");
      return;
    }
    const apelidoFinal = apelido.trim() || gerarApelidoPadrao();
    setOcupado("add");
    try {
      const r = await adminAcao("apify_chave_add", { apelido: apelidoFinal, valor: valorLimpo });
      if (!r.ok) {
        toast.error(
          r.reason === "apelido_duplicado"
            ? "Já existe uma chave com esse apelido."
            : r.reason === "formato_invalido"
              ? "Isso não é um token da Apify — cole o token (apify_api_…), não o e-mail."
              : `Falha: ${r.reason}`,
        );
        return;
      }
      const teste = r.teste as
        | { situacao?: string; restante?: number; max?: number; uso?: number; motivo?: string }
        | undefined;
      if (teste?.situacao === "ok") {
        toast.success(
          `Chave adicionada ✓ — ${formatUsd(Number(teste.uso ?? 0))} usados de ${formatUsd(Number(teste.max ?? 0))}; disponível: ${formatUsd(Number(teste.restante ?? 0))}.`,
        );
      } else if (teste?.situacao === "invalida") {
        toast.error(`Chave adicionada, mas o teste FALHOU: ${teste.motivo ?? "token inválido"}.`);
      } else {
        toast.warning(
          `Chave adicionada; teste inconclusivo: ${teste?.motivo ?? "sem resposta da Apify"}.`,
        );
      }
      setApelido("");
      setValor("");
      void carregar();
    } finally {
      setOcupado(null);
    }
  };

  const testar = async (c: ChavePoolApify) => {
    setOcupado("testar" + c.id);
    try {
      const r = await adminAcao("apify_chave_testar", { id: c.id });
      if (!r.ok) {
        setResultadoLinha((t) => ({ ...t, [c.id]: `✗ Falha: ${r.reason}` }));
        toast.error(`Falha ao testar "${c.apelido}": ${r.reason}`);
      } else if (r.situacao === "ok") {
        const uso = Number(r.uso);
        const limite = Number(r.max);
        const restante = Number(r.restante);
        if (![uso, limite, restante].every(Number.isFinite)) {
          setResultadoLinha((t) => ({
            ...t,
            [c.id]: "✗ A Apify respondeu sem os valores financeiros esperados.",
          }));
          return;
        }
        setResultadoLinha((t) => ({
          ...t,
          [c.id]: `✓ Conexão OK — ${formatUsd(uso)} usados de ${formatUsd(limite)}; disponível até o bloqueio: ${formatUsd(restante)}`,
        }));
        toast.success(`Chave "${c.apelido}" validada com sucesso.`);
      } else {
        const motivo = String(r.motivo ?? r.situacao);
        setResultadoLinha((t) => ({ ...t, [c.id]: `✗ ${motivo}` }));
        toast.error(`Chave "${c.apelido}": ${motivo}`);
      }
      void carregar();
    } finally {
      setOcupado(null);
    }
  };

  const simular = async (c: ChavePoolApify) => {
    if (
      !confirm(
        `TESTE OPERACIONAL — Simular esgotamento da chave "${c.apelido}"?\n\nEla sai do rodízio como "esgotada" (sem gastar crédito) e o sistema mostra qual chave assume. Você pode reativá-la a qualquer momento.`,
      )
    ) {
      return;
    }
    setOcupado("simular" + c.id);
    try {
      const r = await adminAcao("apify_simular_esgotamento", { id: c.id });
      if (!r.ok) {
        toast.error(`Falha: ${r.reason}`);
        return;
      }
      const proxima = r.proxima as string | null;
      setResultadoLinha((t) => ({
        ...t,
        [c.id]: proxima
          ? `Simulação: "${c.apelido}" saiu do rodízio — quem assume agora é "${proxima}". Reative quando quiser.`
          : `Simulação: "${c.apelido}" saiu do rodízio — NÃO SOBROU chave ativa (as buscas parariam). Reative!`,
      }));
      toast.success(
        proxima
          ? `Rodízio funcionando: "${proxima}" assumiria agora.`
          : "Nenhuma chave ativa restante — reative uma!",
      );
      void carregar();
    } finally {
      setOcupado(null);
    }
  };

  const remover = async (c: ChavePoolApify) => {
    if (
      !confirm(
        `Remover a chave "${c.apelido}" (••••••••${c.ultimos4}) do pool?\n\nEsta ação remove a credencial do rodízio imediatamente e não pode ser desfeita.`,
      )
    ) {
      return;
    }
    await acao("apify_chave_remove", { id: c.id }, "Chave removida do pool.");
  };

  const salvarEdicao = async () => {
    if (!editandoChave) return;
    const novoApelido = editApelido.trim();
    const novoToken = editToken.trim();
    if (!novoApelido) {
      toast.error("Informe uma identificação para a chave.");
      return;
    }
    if (!novoToken || novoToken.length < 20 || !novoToken.startsWith("apify_api_")) {
      toast.error("Para substituir a chave no cofre, cole o novo token (apify_api_...).");
      return;
    }
    if (
      novoApelido.toLowerCase() === editandoChave.apelido.toLowerCase() &&
      !confirm(
        `Substituir o token da chave "${editandoChave.apelido}"?\n\nA nova chave será validada antes de substituir a anterior.`,
      )
    ) {
      return;
    }
    setOcupado("editar" + editandoChave.id);
    try {
      // Se o apelido for igual, adicionamos com sufixo temporário? Não — respeitamos unicidade de apelido:
      // se o apelido mudou, adiciona a nova primeiro e só remove a antiga se der ok!
      if (novoApelido.toLowerCase() !== editandoChave.apelido.toLowerCase()) {
        const addRes = await adminAcao("apify_chave_add", {
          apelido: novoApelido,
          valor: novoToken,
        });
        if (!addRes.ok) {
          toast.error(
            addRes.reason === "apelido_duplicado"
              ? "Já existe outra chave com essa identificação."
              : `Falha ao salvar nova chave: ${addRes.reason}`,
          );
          return;
        }
        await adminAcao("apify_chave_remove", { id: editandoChave.id });
      } else {
        // Mesmo apelido: remove a antiga e adiciona a nova
        const remRes = await adminAcao("apify_chave_remove", { id: editandoChave.id });
        if (!remRes.ok) {
          toast.error(`Falha ao substituir chave: ${remRes.reason}`);
          return;
        }
        const addRes = await adminAcao("apify_chave_add", {
          apelido: novoApelido,
          valor: novoToken,
        });
        if (!addRes.ok) {
          toast.error(`Chave antiga removida, mas falhou ao adicionar a nova: ${addRes.reason}`);
          void carregar();
          return;
        }
      }
      toast.success(`Chave "${novoApelido}" atualizada com sucesso.`);
      setEditandoChave(null);
      setEditApelido("");
      setEditToken("");
      void carregar();
    } finally {
      setOcupado(null);
    }
  };

  // Indicadores superiores reais (sem duplicar contas compartilhadas)
  const indicadores = useMemo(() => {
    const lista = chaves ?? [];
    const chavesAtivasCount = lista.filter((c) => c.status === "ativa").length;
    const contasContadas = new Set<string>();
    let usoCicloTotal = 0;
    let creditosDisponiveisTotal = 0;

    for (const c of lista) {
      // Evita somar duas vezes quando duas chaves apontam para a mesma conta Apify
      if (c.conta_compartilhada_com) continue;
      const chaveConta = c.conta_apify_id || c.conta_apify_username || c.id;
      if (contasContadas.has(chaveConta)) continue;
      contasContadas.add(chaveConta);

      const uso =
        typeof c.uso_mensal_usd === "number"
          ? c.uso_mensal_usd
          : Number(c.gasto_acumulado ?? 0);
      usoCicloTotal += Number.isFinite(uso) ? uso : 0;

      if (c.status === "ativa") {
        const saldo =
          typeof c.saldo_limite_usd === "number"
            ? c.saldo_limite_usd
            : typeof c.saldo_creditos_usd === "number"
              ? c.saldo_creditos_usd
              : typeof c.credito_estimado === "number"
                ? c.credito_estimado
                : 0;
        creditosDisponiveisTotal += Number.isFinite(saldo) ? Math.max(0, saldo) : 0;
      }
    }

    return {
      chavesAtivasCount,
      usoCicloTotal,
      creditosDisponiveisTotal,
    };
  }, [chaves]);

  const nuncaTestadas = (chaves ?? []).filter((c) => !c.testada_em).length;

  return (
    <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl">
      {/* Cabeçalho + 3 Indicadores Superiores */}
      <div className="flex flex-col gap-5 border-b border-[#1E222A] p-6 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-start gap-3.5 max-w-xl">
          <ApifyLogoIcon />
          <div>
            <h2 className="text-lg font-bold text-white leading-tight">Pool de chaves Apify</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Gerencie múltiplas chaves da API Apify para distribuir buscas, acompanhar créditos e
              manter a operação funcionando com rodízio automático por esgotamento.
            </p>
          </div>
        </div>

        {/* 3 Cards Compactos Reais */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:shrink-0">
          {/* 01 - Chaves ativas */}
          <div className="flex items-center gap-3 rounded-xl border border-[#232732] bg-[#161820] px-4 py-3 min-w-[160px]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Link2 className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-lg font-bold text-white leading-none tabular-nums">
                {chaves === null ? "…" : indicadores.chavesAtivasCount}
              </p>
              <p className="mt-1 text-[11px] font-medium text-slate-400">Chaves ativas</p>
            </div>
          </div>

          {/* 02 - Uso no ciclo */}
          <div className="flex items-center gap-3 rounded-xl border border-[#232732] bg-[#161820] px-4 py-3 min-w-[165px]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-purple-500/15 text-purple-400">
              <Layers className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-lg font-bold text-white leading-none tabular-nums">
                {chaves === null ? "…" : formatUsd(indicadores.usoCicloTotal)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-slate-400">Uso no ciclo</p>
            </div>
          </div>

          {/* 03 - Créditos disponíveis */}
          <div className="flex items-center gap-3 rounded-xl border border-[#232732] bg-[#161820] px-4 py-3 min-w-[175px]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
              <Database className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-lg font-bold text-white leading-none tabular-nums">
                {chaves === null ? "…" : formatUsd(indicadores.creditosDisponiveisTotal)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-slate-400">Créditos disponíveis</p>
            </div>
          </div>
        </div>
      </div>

      {/* Linha de Adicionar Nova Chave */}
      <div className="border-b border-[#1E222A] bg-[#0E1015]/60 px-6 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="lg:w-56 shrink-0">
            <input
              value={apelido}
              onChange={(e) => setApelido(e.target.value)}
              placeholder="Identificação (opcional)"
              aria-label="Identificação ou apelido da chave Apify"
              className={INPUT_CLS}
            />
          </div>
          <div className="relative flex-1">
            <input
              type={mostrarToken ? "text" : "password"}
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="Cole aqui a chave da API (apify_api_...)"
              aria-label="Token da API Apify"
              autoComplete="off"
              className={`h-10 w-full rounded-lg border bg-[#0B0C0E] pl-3.5 pr-10 font-mono text-sm text-white transition-all placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:ring-1 ${
                avisoToken
                  ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/30"
                  : "border-[#232732] hover:border-[#F97316]/40 focus:border-[#F97316] focus:ring-[#F97316]"
              }`}
            />
            <button
              type="button"
              onClick={() => setMostrarToken((v) => !v)}
              aria-label={mostrarToken ? "Ocultar token" : "Mostrar token"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              {mostrarToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button
            type="button"
            onClick={adicionar}
            disabled={!!ocupado || valorLimpo.length < 20 || tokenBloqueado}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#F97316] px-5 text-xs font-bold text-black shadow-lg shadow-[#F97316]/20 transition-all hover:bg-[#FB923C] disabled:opacity-50"
          >
            {ocupado === "add" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Adicionar e testar
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <p className={avisoToken ? "font-medium text-red-400" : "text-slate-400"}>
            {avisoToken ?? (
              <>
                Obtenha seu token em{" "}
                <a
                  href="https://console.apify.com/settings/integrations"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#F97316] underline underline-offset-2 hover:opacity-80"
                >
                  console.apify.com → Settings → Integrations
                </a>
                . Gravado cifrado (AES-256-GCM).
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() =>
              acao(
                "apify_chave_importar_secret",
                { apelido: "principal" },
                "Chave do cofre importada para o pool.",
              )
            }
            disabled={!!ocupado}
            className="text-slate-400 underline underline-offset-2 hover:text-white disabled:opacity-50"
            title="Copia a chave única atual (cofre/secret APIFY_API_TOKEN) para o pool — o valor nunca sai do servidor."
          >
            Importar chave do cofre (APIFY_API_TOKEN)
          </button>
        </div>
      </div>

      {/* Alertas operacionais reais */}
      <div className="space-y-2.5 px-6 pt-4 empty:hidden">
        {ultimaBusca && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#232732] bg-[#161820] px-4 py-2.5 text-xs text-slate-300">
            <span className="font-semibold text-white">Última busca no pool:</span>
            <span className="rounded-full border border-[#F97316]/40 bg-[#F97316]/10 px-2 py-0.5 text-[11px] font-semibold text-[#F97316]">
              {ultimaBusca.chave_apelido}
            </span>
            <span>
              {ultimaBusca.fonte === "ia_site"
                ? "Site por IA"
                : ultimaBusca.fonte === "google_maps"
                  ? "Google Maps"
                  : ultimaBusca.fonte}
            </span>
            <span className="text-slate-500">·</span>
            <span>{formatDataHora(ultimaBusca.criado_em)}</span>
            <span className="text-slate-500">·</span>
            <span className="font-mono text-emerald-400">
              US$ {Number(ultimaBusca.custo_usd ?? 0).toFixed(4)}
            </span>
            <span className="text-slate-500">·</span>
            <span className="uppercase text-[10px] tracking-wider text-slate-400">
              {ultimaBusca.status}
            </span>
          </div>
        )}

        {chaves !== null &&
          chaves.length > 0 &&
          contasSaudeDesconhecida === 0 &&
          contasAtivas <= 1 && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                {contasAtivas === 0
                  ? "Nenhuma conta Apify ativa — as buscas estão paradas até cadastrar ou reativar uma chave."
                  : "Resta apenas 1 conta Apify com saldo independente — adicione outra conta para o rodízio não interromper buscas."}
              </span>
            </div>
          )}

        {chaves !== null && contasSaudeDesconhecida > 0 && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Não foi possível confirmar a saúde de {contasSaudeDesconhecida} chave(s). Elas não são
              consideradas reserva confirmada até a Apify responder.
            </span>
          </div>
        )}

        {nuncaTestadas > 0 && (
          <div className="flex items-center gap-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-sky-400" />
            <span>
              {nuncaTestadas === 1
                ? "1 chave ainda não foi testada — clique em Testar para validar e sincronizar o saldo."
                : `${nuncaTestadas} chaves ainda não foram testadas — clique em Testar em cada uma para sincronizar o saldo.`}
            </span>
          </div>
        )}

        {erroCarregar && (
          <div className="flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            <XCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>Não foi possível carregar o pool: {erroCarregar}</span>
          </div>
        )}
      </div>

      {/* Tabela Compacta de Chaves Apify */}
      <div className="p-6 pt-4">
        {chaves === null && !erroCarregar ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" /> Carregando chaves do pool…
          </div>
        ) : chaves !== null && chaves.length === 0 && !erroCarregar ? (
          <div className="rounded-xl border border-dashed border-[#262B36] bg-[#0E1015] p-6 text-center text-xs text-slate-400">
            Pool vazio — o sistema utiliza a chave única do cofre (APIFY_API_TOKEN), sem rodízio.
            Cadastre 2 ou mais chaves acima para ativar a rotação automática por esgotamento.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#1E222A] bg-[#0E1015]">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E222A] bg-[#14161C] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-3">Identificação</th>
                  <th className="px-4 py-3">Chave mascarada</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Última sincronização</th>
                  <th className="px-4 py-3">Uso no ciclo</th>
                  <th className="px-4 py-3">Créditos / saldo</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E222A]">
                {chaves?.map((c, i) => {
                  const badge = resolveEstadoBadge(c);
                  const uso =
                    typeof c.uso_mensal_usd === "number"
                      ? c.uso_mensal_usd
                      : Number(c.gasto_acumulado ?? 0);
                  const saldo =
                    typeof c.saldo_limite_usd === "number"
                      ? c.saldo_limite_usd
                      : typeof c.saldo_creditos_usd === "number"
                        ? c.saldo_creditos_usd
                        : typeof c.credito_estimado === "number"
                          ? c.credito_estimado
                          : null;
                  const syncData = c.saldo_sincronizado_em || c.testada_em;

                  return (
                    <tr
                      key={c.id}
                      className="transition-colors hover:bg-[#161820]/70"
                    >
                      {/* 1. Identificação + Ordem */}
                      <td className="px-4 py-3 align-middle">
                        <div className="flex items-center gap-2.5">
                          <div className="flex flex-col gap-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                acao("apify_chave_ordem", { id: c.id, direcao: "subir" })
                              }
                              disabled={i === 0 || !!ocupado}
                              className="rounded border border-[#232732] px-1 text-[9px] leading-3.5 text-slate-400 hover:border-[#F97316]/40 hover:text-white disabled:opacity-25"
                              title="Subir na ordem do rodízio"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                acao("apify_chave_ordem", { id: c.id, direcao: "descer" })
                              }
                              disabled={i === (chaves?.length ?? 0) - 1 || !!ocupado}
                              className="rounded border border-[#232732] px-1 text-[9px] leading-3.5 text-slate-400 hover:border-[#F97316]/40 hover:text-white disabled:opacity-25"
                              title="Descer na ordem do rodízio"
                            >
                              ▼
                            </button>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-slate-500">
                                #{i + 1}
                              </span>
                              <span className="font-semibold text-white truncate max-w-[140px]">
                                {c.apelido}
                              </span>
                            </div>
                            {c.conta_apify_username && (
                              <p className="text-[10px] text-slate-400 truncate">
                                @{c.conta_apify_username}
                              </p>
                            )}
                            {c.conta_compartilhada_com && (
                              <p className="text-[10px] text-amber-400/90">
                                Mesma conta de “{c.conta_compartilhada_com}”
                              </p>
                            )}
                            {resultadoLinha[c.id] && (
                              <p className="mt-1 text-[10px] text-[#F97316] font-medium">
                                {resultadoLinha[c.id]}
                              </p>
                            )}
                            {c.teste_ok === false && c.teste_detalhe && !resultadoLinha[c.id] && (
                              <p className="mt-1 text-[10px] text-red-400">
                                {c.teste_detalhe}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. Chave mascarada */}
                      <td className="px-4 py-3 align-middle font-mono text-xs text-slate-200 whitespace-nowrap">
                        apify_api_•••••••{c.ultimos4}
                      </td>

                      {/* 3. Status */}
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          {badge.rotulo}
                        </span>
                      </td>

                      {/* 4. Última sincronização */}
                      <td className="px-4 py-3 align-middle text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-slate-500" />
                          {formatDataHora(syncData)}
                        </span>
                      </td>

                      {/* 5. Uso no ciclo */}
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <span className="font-semibold text-white tabular-nums">
                          {formatUsd(uso)}
                        </span>
                        {typeof c.limite_duro_usd === "number" && (
                          <span className="block text-[10px] text-slate-400">
                            teto {formatUsd(c.limite_duro_usd)}
                          </span>
                        )}
                      </td>

                      {/* 6. Créditos/saldo */}
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <span className="font-semibold text-emerald-400 tabular-nums">
                          {saldo !== null ? formatUsd(saldo) : "—"}
                        </span>
                      </td>

                      {/* 7. Ações */}
                      <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => testar(c)}
                            disabled={!!ocupado}
                            title="Testar conexão e sincronizar saldo (chamada grátis)"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#232732] bg-[#14161C] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#F97316]/50 hover:text-white disabled:opacity-50"
                          >
                            {ocupado === "testar" + c.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Play className="h-3 w-3 text-slate-400" />
                            )}
                            Testar
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditandoChave(c);
                              setEditApelido(c.apelido);
                              setEditToken("");
                            }}
                            disabled={!!ocupado}
                            title="Editar identificação ou substituir chave"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#232732] bg-[#14161C] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#F97316]/50 hover:text-white disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3 text-slate-400" />
                            Editar
                          </button>

                          {c.status === "ativa" ? (
                            <>
                              <button
                                type="button"
                                onClick={() => simular(c)}
                                disabled={!!ocupado}
                                title="Teste operacional: simula esgotamento sem gastar crédito para validar rodízio"
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
                              >
                                {ocupado === "simular" + c.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <ZapOff className="h-3 w-3" />
                                )}
                                Simular esgotamento
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  acao(
                                    "apify_chave_status",
                                    { id: c.id, status: "desativada" },
                                    `Chave "${c.apelido}" desativada.`,
                                  )
                                }
                                disabled={!!ocupado}
                                title="Desativar participação no rodízio"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#232732] bg-[#14161C] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-[#1E222A] disabled:opacity-50"
                              >
                                <Power className="h-3 w-3 text-slate-400" />
                                Desativar
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                acao(
                                  "apify_chave_status",
                                  { id: c.id, status: "ativa" },
                                  `Chave "${c.apelido}" reativada.`,
                                )
                              }
                              disabled={!!ocupado}
                              title="Reativar participação no rodízio"
                              className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-2.5 py-1.5 text-[11px] font-bold text-black transition-colors hover:bg-[#FB923C] disabled:opacity-50"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Reativar
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => remover(c)}
                            disabled={!!ocupado}
                            title="Remover chave do pool"
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-400 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            Remover
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de Edição / Substituição Segura de Chave */}
      {editandoChave && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-editar-apify-titulo"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#232732] bg-[#12141A] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E222A] pb-3">
              <h3 id="modal-editar-apify-titulo" className="text-base font-bold text-white">
                Editar chave Apify
              </h3>
              <button
                type="button"
                onClick={() => setEditandoChave(null)}
                aria-label="Fechar modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-[#1E222A] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-200">
                  Identificação / apelido
                </label>
                <input
                  value={editApelido}
                  onChange={(e) => setEditApelido(e.target.value)}
                  className={INPUT_CLS}
                  placeholder="ex.: conta principal"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-200">
                  Novo token da API Apify
                </label>
                <input
                  type="password"
                  autoComplete="off"
                  value={editToken}
                  onChange={(e) => setEditToken(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                  placeholder="apify_api_... (obrigatório para regravar no cofre)"
                />
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Por segurança, chaves salvas no cofre AES-256-GCM não são descriptografadas no
                  navegador. Cole o token atualizado para substituir.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditandoChave(null)}
                className="rounded-lg border border-[#232732] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-[#1E222A]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={salvarEdicao}
                disabled={!!ocupado || !editApelido.trim() || !editToken.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-bold text-black hover:bg-[#FB923C] disabled:opacity-50"
              >
                {ocupado === "editar" + editandoChave.id && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Salvar e testar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────── Outras chaves e integrações ─────────────────────── */

function iconeIntegracao(nome: string) {
  const upper = nome.toUpperCase();
  if (upper.includes("OPENAI") || upper.includes("ANTHROPIC") || upper.includes("GEMINI")) return Bot;
  if (upper.includes("RESEND") || upper.includes("MAIL")) return Mail;
  if (upper.includes("META") || upper.includes("INSTAGRAM")) return Share2;
  return KeyRound;
}

function SecaoChaves({
  aoMudar,
  onCofreAuditoria,
  onIrParaIaProvedores,
  onIrParaSociais,
}: {
  aoMudar: () => void;
  onCofreAuditoria: (items: AuditoriaItem[]) => void;
  onIrParaIaProvedores?: () => void;
  onIrParaSociais: () => void;
}) {
  const [chaves, setChaves] = useState<ChaveInfo[] | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [valor, setValor] = useState("");
  const [novoNome, setNovoNome] = useState("");
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(() => {
    adminAcao("chaves_listar").then((r) =>
      setChaves(r.ok ? ((r.chaves as ChaveInfo[]) ?? []) : []),
    );
    adminAcao("chaves_auditoria_listar").then((r) =>
      onCofreAuditoria(r.ok ? ((r.auditoria as AuditoriaItem[]) ?? []) : []),
    );
  }, [onCofreAuditoria]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const salvar = async (nome: string) => {
    if (!valor.trim()) return;
    setSalvando(true);
    try {
      const r = await adminAcao("chave_salvar", { nome, valor: valor.trim() });
      if (r.ok) {
        toast.success(`Chave ${nome} salva no cofre.`);
        setEditando(null);
        setValor("");
        setNovoNome("");
        carregar();
        aoMudar();
      } else {
        toast.error(`Falha ao salvar: ${r.reason}`);
      }
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E222A] px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
            <KeyRound className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-white leading-tight">
              Outras chaves e integrações
            </h2>
            <p className="text-xs text-slate-400">
              Cofre cifrado (AES-256-GCM) escrita-apenas: credenciais nunca retornam ao navegador.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onIrParaSociais}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232732] bg-[#161820] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-[#F97316]/40 hover:text-white"
          >
            <Share2 className="h-3.5 w-3.5 text-[#F97316]" />
            Diagnóstico do Instagram
          </button>
          {onIrParaIaProvedores && (
            <button
              type="button"
              onClick={onIrParaIaProvedores}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232732] bg-[#161820] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-[#F97316]/40 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#F97316]" />
              IA: Provedores & Modelos
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-[#1E222A] px-6">
        {chaves === null && (
          <p className="py-8 text-center text-sm text-slate-400">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin text-[#F97316]" /> Carregando
            integrações…
          </p>
        )}
        {chaves?.map((c) => {
          const Icone = iconeIntegracao(c.nome);
          const ehProvedorIa =
            IA_CENTRAL_HABILITADA &&
            (c.nome.includes("OPENAI") || c.nome.includes("ANTHROPIC"));
          return (
            <div key={c.nome} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#232732] bg-[#161820] text-slate-300">
                    <Icone className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-sm font-semibold text-white">{c.nome}</p>
                      {c.configurada ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" /> Configurada
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-slate-600/40 bg-slate-800/60 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                          Não configurada
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {c.configurada ? (
                        <>
                          ••••••••{c.ultimos4}
                          {c.atualizado_por && ` · por ${c.atualizado_por}`}
                          {c.atualizado_em &&
                            ` em ${new Date(c.atualizado_em).toLocaleDateString("pt-BR")}`}
                        </>
                      ) : (
                        "Nenhuma credencial gravada no cofre"
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {ehProvedorIa && onIrParaIaProvedores && (
                    <button
                      type="button"
                      onClick={onIrParaIaProvedores}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#232732] bg-[#161820] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-[#F97316]/40 hover:text-white"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Provedores & Modelos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditando(editando === c.nome ? null : c.nome);
                      setValor("");
                    }}
                    className="rounded-lg border border-[#232732] bg-[#161820] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#F97316]/50 hover:text-white"
                  >
                    {c.configurada ? "Trocar" : "Configurar"}
                  </button>
                </div>
              </div>

              {editando === c.nome && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="password"
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                    placeholder="Cole o novo valor da credencial"
                    autoComplete="off"
                    className={`${INPUT_CLS} flex-1 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => salvar(c.nome)}
                    disabled={salvando || !valor.trim()}
                    className="h-10 rounded-lg bg-[#F97316] px-5 text-xs font-bold text-black shadow-md transition-all hover:bg-[#FB923C] disabled:opacity-50"
                  >
                    {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Salvar"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Adicionar nova chave customizada */}
      <div className="border-t border-[#1E222A] bg-[#0E1015]/50 p-6">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={novoNome}
            onChange={(e) => setNovoNome(e.target.value)}
            placeholder="NOME_DA_NOVA_CHAVE"
            className={`${INPUT_CLS} flex-1 font-mono text-xs uppercase`}
          />
          <button
            type="button"
            onClick={() => setEditando(novoNome.trim() ? novoNome.trim().toUpperCase() : null)}
            disabled={!novoNome.trim()}
            className="h-10 rounded-lg border border-[#232732] bg-[#161820] px-4 text-xs font-medium text-slate-200 transition-colors hover:border-[#F97316]/50 hover:text-white disabled:opacity-50"
          >
            + Nova chave
          </button>
        </div>
        {editando && !chaves?.some((c) => c.nome === editando) && (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="password"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder={`Valor de ${editando}`}
              autoComplete="off"
              className={`${INPUT_CLS} flex-1 font-mono`}
            />
            <button
              type="button"
              onClick={() => salvar(editando)}
              disabled={salvando || !valor.trim()}
              className="h-10 rounded-lg bg-[#F97316] px-5 text-xs font-bold text-black hover:bg-[#FB923C] disabled:opacity-50"
            >
              Salvar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────── Auditoria de alterações ─────────────────────── */

type AuditoriaUnificada = {
  operacao: string;
  chave: string;
  usuario: string;
  dataIso: string;
  resultado: "sucesso" | "aviso";
};

function AuditoriaAlteracoes({
  poolAuditoria,
  cofreAuditoria,
}: {
  poolAuditoria: AuditoriaPool[];
  cofreAuditoria: AuditoriaItem[];
}) {
  const [periodo, setPeriodo] = useState<"7d" | "30d" | "hoje" | "todos">("7d");

  const registros = useMemo(() => {
    const lista: AuditoriaUnificada[] = [
      ...poolAuditoria.map((a) => ({
        operacao: a.acao.replace(/_/g, " "),
        chave: a.apelido,
        usuario: "sistema / admin",
        dataIso: a.alterado_em,
        resultado: a.acao.includes("esgot") || a.acao.includes("invalid")
          ? ("aviso" as const)
          : ("sucesso" as const),
      })),
      ...cofreAuditoria.map((a) => ({
        operacao: "Chave alterada no cofre",
        chave: a.nome,
        usuario: a.email || "admin",
        dataIso: a.alterado_em,
        resultado: "sucesso" as const,
      })),
    ].sort((a, b) => new Date(b.dataIso).getTime() - new Date(a.dataIso).getTime());

    const agora = Date.now();
    return lista.filter((item) => {
      if (periodo === "todos") return true;
      const t = new Date(item.dataIso).getTime();
      if (Number.isNaN(t)) return true;
      const diffHoras = (agora - t) / (1000 * 60 * 60);
      if (periodo === "hoje") return diffHoras <= 24;
      if (periodo === "7d") return diffHoras <= 24 * 7;
      if (periodo === "30d") return diffHoras <= 24 * 30;
      return true;
    });
  }, [poolAuditoria, cofreAuditoria, periodo]);

  return (
    <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E222A] px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
            <Clock className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-white leading-tight">
              Auditoria de alterações
            </h2>
            <p className="text-xs text-slate-400">
              Histórico das últimas alterações nas chaves e integrações.
            </p>
          </div>
        </div>

        <select
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value as typeof periodo)}
          aria-label="Filtrar período da auditoria"
          className="h-9 rounded-lg border border-[#232732] bg-[#161820] px-3 text-xs text-slate-200 focus:border-[#F97316] focus:outline-none"
        >
          <option value="7d">Últimos 7 dias</option>
          <option value="30d">Últimos 30 dias</option>
          <option value="hoje">Hoje</option>
          <option value="todos">Todo o histórico</option>
        </select>
      </div>

      <div className="divide-y divide-[#1E222A] px-6">
        {registros.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            Nenhuma alteração registrada no período selecionado.
          </p>
        ) : (
          registros.slice(0, 20).map((item, idx) => (
            <div
              key={`${item.chave}-${item.dataIso}-${idx}`}
              className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    item.resultado === "aviso" ? "bg-amber-400" : "bg-emerald-400"
                  }`}
                />
                <span className="font-semibold text-white capitalize">{item.operacao}</span>
              </div>
              <span className="font-mono text-slate-300 truncate">{item.chave}</span>
              <span className="text-slate-400 truncate">por {item.usuario}</span>
              <span className="text-slate-400 whitespace-nowrap tabular-nums">
                {formatDataHora(item.dataIso)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ────────────────────────── Meu Perfil (super admin) ────────────────────── */

export function AdminProfile({
  onProfileUpdated,
}: {
  onProfileUpdated?: (perfil: { fullName: string; avatarUrl: string }) => void;
}) {
  const [emailAdmin, setEmailAdmin] = useState("");
  const [nome, setNome] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [salvandoSenha, setSalvandoSenha] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  useEffect(() => {
    let ativo = true;
    lerPerfilCompleto()
      .then((perfil) => {
        if (!ativo) return;
        setEmailAdmin(perfil.email);
        setNome(perfil.full_name);
        setAvatarUrl(perfil.avatar_url);
      })
      .catch((e: unknown) => {
        if (ativo) toast.error(e instanceof Error ? e.message : "Falha ao carregar o perfil.");
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  const handleSalvarNome = async () => {
    if (!nome.trim()) {
      toast.error("Digite um nome.");
      return;
    }
    setSalvandoNome(true);
    try {
      const nomeLimpo = nome.trim();
      await atualizarPerfilUsuario({ full_name: nomeLimpo });
      onProfileUpdated?.({ fullName: nomeLimpo, avatarUrl });
      toast.success("Nome atualizado com sucesso!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar o nome.");
    } finally {
      setSalvandoNome(false);
    }
  };

  const handleUploadFoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Por favor, selecione uma imagem válida.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 2MB.");
      return;
    }

    setUploadingAvatar(true);
    try {
      const publicUrl = await uploadAvatarUsuario(file);
      setAvatarUrl(publicUrl);
      onProfileUpdated?.({ fullName: nome.trim(), avatarUrl: publicUrl });
      toast.success("Foto de perfil atualizada!");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao fazer upload da imagem");
    } finally {
      setUploadingAvatar(false);
      if (e.target) e.target.value = "";
    }
  };

  const handleSalvarSenha = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novaSenha) {
      toast.error("Digite a nova senha.");
      return;
    }
    if (novaSenha.length < 8) {
      toast.error("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (novaSenha !== confirmar) {
      toast.error("As senhas não coincidem.");
      return;
    }
    setSalvandoSenha(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: novaSenha });
      if (error) throw error;
      toast.success("Senha alterada com sucesso!");
      setNovaSenha("");
      setConfirmar("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao alterar a senha.");
    } finally {
      setSalvandoSenha(false);
    }
  };

  if (carregando) {
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" /> Carregando…
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#20242E] bg-[#12141A] p-6 shadow-xl">
        <div className="flex items-center gap-4">
          <div className="group relative h-16 w-16 overflow-hidden rounded-xl bg-[#F97316]/15 text-2xl font-bold text-[#F97316] ring-1 ring-[#F97316]/30">
            {avatarUrl ? (
              <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center">
                {(nome || emailAdmin).charAt(0).toUpperCase()}
              </span>
            )}
            <label
              aria-label="Alterar foto do perfil"
              className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
            >
              {uploadingAvatar ? (
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              ) : (
                <ImageIcon className="h-5 w-5 text-white" />
              )}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleUploadFoto}
                disabled={uploadingAvatar}
              />
            </label>
          </div>
          <div>
            <p className="text-lg font-bold text-white">{nome || "Super Admin"}</p>
            <p className="text-sm text-slate-400">{emailAdmin}</p>
            <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#F97316]/40 bg-[#F97316]/10 px-2 py-0.5 text-[11px] font-semibold text-[#F97316]">
              <ShieldCheck className="h-3 w-3" /> Super Admin
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl">
        <div className="flex items-center gap-3 border-b border-[#1E222A] px-6 py-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
            <UserCog className="h-4.5 w-4.5" />
          </span>
          <div>
            <h3 className="text-base font-bold text-white leading-tight">Informações pessoais</h3>
            <p className="text-xs text-slate-400">Nome exibido no painel</p>
          </div>
        </div>
        <div className="grid gap-4 p-6 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-200">E-mail</label>
            <input
              disabled
              value={emailAdmin}
              className="h-10 w-full cursor-not-allowed rounded-lg border border-[#232732] bg-[#0B0C0E]/60 px-3.5 text-sm text-slate-400"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-200">
              Nome de exibição
            </label>
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Seu nome"
              className={INPUT_CLS}
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={handleSalvarNome}
              disabled={salvandoNome || !nome.trim()}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-5 text-xs font-bold text-black shadow-md transition-all hover:bg-[#FB923C] disabled:opacity-50"
            >
              {salvandoNome ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Salvar nome
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#20242E] bg-[#12141A] shadow-xl">
        <div className="flex items-center gap-3 border-b border-[#1E222A] px-6 py-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F97316]/30 bg-[#F97316]/10 text-[#F97316]">
            <Lock className="h-4.5 w-4.5" />
          </span>
          <div>
            <h3 className="text-base font-bold text-white leading-tight">Alterar senha</h3>
            <p className="text-xs text-slate-400">Mínimo de 8 caracteres</p>
          </div>
        </div>
        <form onSubmit={handleSalvarSenha} className="grid gap-5 p-6 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-200">Nova senha</label>
            <div className="relative">
              <input
                type={mostrar ? "text" : "password"}
                value={novaSenha}
                onChange={(e) => setNovaSenha(e.target.value)}
                autoComplete="new-password"
                placeholder="••••••••"
                className={`${INPUT_CLS} pr-10`}
              />
              <button
                type="button"
                onClick={() => setMostrar((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {mostrar ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-200">
              Confirmar senha
            </label>
            <input
              type={mostrar ? "text" : "password"}
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
              autoComplete="new-password"
              placeholder="••••••••"
              className={`h-10 w-full rounded-lg border bg-[#0B0C0E] px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 ${
                confirmar && confirmar !== novaSenha
                  ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/30"
                  : "border-[#232732] hover:border-[#F97316]/40 focus:border-[#F97316] focus:ring-[#F97316]"
              }`}
            />
            {confirmar && confirmar !== novaSenha && (
              <p className="mt-1 text-[11px] font-medium text-red-400">As senhas não coincidem.</p>
            )}
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={salvandoSenha || !novaSenha || novaSenha !== confirmar}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-5 text-xs font-bold text-black shadow-md transition-all hover:bg-[#FB923C] disabled:opacity-50"
            >
              {salvandoSenha ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Lock className="h-4 w-4" />
              )}
              Alterar senha
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ────────────────────────────── página ────────────────────────────── */

export function AdminConfiguracoes({
  secaoAtiva,
  onMudarSecao,
  onIrParaIaProvedores,
}: {
  secaoAtiva?: SecaoConfig;
  onMudarSecao?: (secao: SecaoConfig) => void;
  onIrParaIaProvedores?: () => void;
}) {
  const [secaoInterna, setSecaoInterna] = useState<SecaoConfig>(secaoAtiva ?? "basicas");
  const secao = secaoAtiva ?? secaoInterna;
  const mudarSecao = (s: SecaoConfig) => {
    setSecaoInterna(s);
    onMudarSecao?.(s);
  };

  useEffect(() => {
    if (secaoAtiva) setSecaoInterna(secaoAtiva);
  }, [secaoAtiva]);

  const [cfg, setCfg] = useState<Config>(VAZIA);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [docsAberto, setDocsAberto] = useState(false);
  const [metaOAuthStatus, setMetaOAuthStatus] = useState<MetaOAuthStatus>({
    prerequisitesConfigured: false,
    missingSecrets: [],
  });
  const [instagramDiagnostics, setInstagramDiagnostics] = useState<InstagramDiagnostics | null>(
    null,
  );

  // chaves inline do Controle básico (cofre — escrita-apenas)
  const [statusChaves, setStatusChaves] = useState<Record<string, ChaveInfo>>({});
  const [chaveOpenAi, setChaveOpenAi] = useState("");
  const [chaveApify, setChaveApify] = useState("");
  const [chaveAnthropic, setChaveAnthropic] = useState("");

  // Auditorias combinadas para a seção Chaves e Integrações
  const [poolAuditoria, setPoolAuditoria] = useState<AuditoriaPool[]>([]);
  const [cofreAuditoria, setCofreAuditoria] = useState<AuditoriaItem[]>([]);

  const carregarChaves = useCallback(() => {
    adminAcao("chaves_listar").then((r) => {
      if (!r.ok) return;
      const mapa: Record<string, ChaveInfo> = {};
      for (const c of (r.chaves as ChaveInfo[]) ?? []) mapa[c.nome] = c;
      setStatusChaves(mapa);
    });
  }, []);

  useEffect(() => {
    adminAcao("config_ler")
      .then((r) => {
        if (r.ok) {
          setCfg({ ...VAZIA, ...(r.config as Partial<Config>) });
          const status = r.metaOAuth as Partial<MetaOAuthStatus> | undefined;
          setMetaOAuthStatus({
            prerequisitesConfigured: status?.prerequisitesConfigured === true,
            missingSecrets: Array.isArray(status?.missingSecrets)
              ? status.missingSecrets.filter((name): name is string => typeof name === "string")
              : [],
          });
        } else {
          setErro(String(r.reason ?? "falha ao carregar"));
        }
      })
      .catch((e) => setErro(e instanceof Error ? e.message : "erro"))
      .finally(() => setCarregando(false));

    adminAcao("instagram_integracoes_listar")
      .then((r) => {
        const parsed = instagramDiagnosticsSchema.safeParse(r);
        if (r.ok && parsed.success) setInstagramDiagnostics(parsed.data);
      })
      .catch(() => setInstagramDiagnostics(null));

    carregarChaves();
  }, [carregarChaves]);

  const campo = (k: keyof Config) =>
    typeof cfg[k] === "string" ? (cfg[k] as string) : cfg[k] == null ? "" : String(cfg[k]);
  const set = (k: keyof Config) => (v: string) => setCfg((c) => ({ ...c, [k]: v }));
  const setBool = (k: keyof Config) => (v: boolean) => setCfg((c) => ({ ...c, [k]: v }));

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      const r = await adminAcao("config_salvar", cfg as unknown as Record<string, unknown>);
      if (!r.ok) {
        setErro(String(r.detalhe ?? r.reason ?? "falha ao salvar"));
        toast.error(
          r.reason === "instagram_oauth_prerequisites_missing"
            ? "Configure todos os secrets do OAuth Meta antes de ativar a integração."
            : "Falha ao salvar as configurações.",
        );
        return;
      }
      const pendentes: [string, string, (v: string) => void][] = [
        ["OPENAI_API_KEY", chaveOpenAi, setChaveOpenAi],
        ["APIFY_API_TOKEN", chaveApify, setChaveApify],
        ["ANTHROPIC_API_KEY", chaveAnthropic, setChaveAnthropic],
      ];
      for (const [nome, valor, limpar] of pendentes) {
        if (valor.trim()) {
          const rc = await adminAcao("chave_salvar", { nome, valor: valor.trim() });
          if (rc.ok) limpar("");
          else toast.error(`Falha ao salvar a chave ${nome}.`);
        }
      }
      carregarChaves();
      toast.success("Alterações salvas.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "erro");
    } finally {
      setSalvando(false);
    }
  };

  if (carregando) {
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" /> Carregando configurações…
      </p>
    );
  }

  const BotaoSalvar = (
    <button
      type="button"
      onClick={salvar}
      disabled={salvando}
      className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#F97316] px-5 text-xs font-bold text-black shadow-lg shadow-[#F97316]/20 transition-all hover:bg-[#FB923C] disabled:opacity-50"
    >
      {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
      Salvar alterações
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-400">
        <span>Painel</span>
        <ChevronRight className="h-3.5 w-3.5 text-slate-600" />
        <span>Configurações</span>
        <ChevronRight className="h-3.5 w-3.5 text-slate-600" />
        <span className="font-semibold text-white">{ROTULO_SECAO[secao]}</span>
      </nav>

      {erro && (
        <p className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {erro}
        </p>
      )}

      {/* Conteúdo principal (sem coluna duplicada "Navegue até") */}
      <div className="space-y-5">
        {secao === "basicas" && (
          <>
            <CardSecao
              titulo="Controle básico"
              Icon={Settings2}
              descricao="Identidade, moeda, fuso, cores e IA — cada campo diz onde é usado."
            >
              <Campo
                rotulo="Título do site"
                obrigatorio
                fonte='Marca exibida no logo e nas telas — padrão: "Flow Business"'
                valor={campo("nome_plataforma")}
                onChange={set("nome_plataforma")}
                placeholder="Flow Business"
              />
              <CampoSelect
                rotulo="Moeda"
                obrigatorio
                fonte="Moeda de referência dos planos"
                valor={campo("moeda")}
                onChange={set("moeda")}
              >
                <option value="">BRL (padrão)</option>
                <option value="BRL">BRL — Real</option>
                <option value="USD">USD — Dólar</option>
                <option value="EUR">EUR — Euro</option>
              </CampoSelect>
              <Campo
                rotulo="Símbolo da moeda"
                obrigatorio
                fonte="Exibido nos preços de /pricing (página pública de planos)"
                valor={campo("simbolo_moeda")}
                onChange={set("simbolo_moeda")}
                placeholder="R$"
              />
              <CampoSelect
                rotulo="Fuso horário"
                fonte="Exibição de datas do painel (formatData/formatDataHora)"
                valor={campo("fuso_horario")}
                onChange={set("fuso_horario")}
              >
                <option value="">fuso do navegador (padrão)</option>
                {FUSOS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </CampoSelect>
              <CampoCor
                rotulo="Cor base do site"
                fonte="Vira a variável --primary nas páginas públicas (landing e /pricing)"
                valor={campo("cor_base")}
                onChange={set("cor_base")}
              />
              <CampoCor
                rotulo="Cor secundária do site"
                fonte="Vira a variável --gold nas páginas públicas"
                valor={campo("cor_secundaria")}
                onChange={set("cor_secundaria")}
              />
              <CampoChaveCofre
                rotulo="Chave da API Anthropic (gerador de sites com IA)"
                fonte="Cofre cifrado — usada por redesign-site/melhorar-proposta/SDR"
                status={statusChaves["ANTHROPIC_API_KEY"] ?? null}
                valor={chaveAnthropic}
                onChange={setChaveAnthropic}
              />
              <Campo
                rotulo="Modelo de IA (Anthropic)"
                fonte="redesign-site — override de ANTHROPIC_MODEL"
                valor={campo("modelo_ia")}
                onChange={set("modelo_ia")}
                placeholder="claude-opus-4-8 (padrão)"
              />
              <CampoChaveCofre
                rotulo="Chave da API OpenAI (fallback do gerador de IA)"
                fonte="Cofre cifrado — 2º provedor da cadeia de IA"
                status={statusChaves["OPENAI_API_KEY"] ?? null}
                valor={chaveOpenAi}
                onChange={setChaveOpenAi}
              />
              <Campo
                rotulo="Modelo OpenAI"
                fonte="Override de OPENAI_MODEL no fallback de IA"
                valor={campo("modelo_openai")}
                onChange={set("modelo_openai")}
                placeholder="gpt-4o (padrão)"
              />
              <Campo
                rotulo="Contagem máxima de leads"
                obrigatorio
                fonte="search-leads — teto rígido por busca"
                valor={campo("max_leads_busca")}
                onChange={set("max_leads_busca")}
                placeholder="1000 (padrão)"
                type="number"
              />
              <CampoSelect
                rotulo="Fonte de leads"
                fonte="Fonte pré-selecionada ao abrir a tela Buscar"
                valor={campo("fonte_leads_padrao")}
                onChange={set("fonte_leads_padrao")}
              >
                <option value="">OSM (padrão do sistema)</option>
                <option value="osm">OSM (grátis)</option>
                <option value="geoapify">Geoapify (grátis)</option>
                <option value="apify">Apify (pago)</option>
              </CampoSelect>
              <CampoChaveCofre
                rotulo="Chave Apify (coleta de leads)"
                fonte="Cofre cifrado — Maps/Instagram/LinkedIn via Apify"
                status={statusChaves["APIFY_API_TOKEN"] ?? null}
                valor={chaveApify}
                onChange={setChaveApify}
              />
            </CardSecao>

            <CardSecao
              titulo="Limites e operação"
              Icon={Wrench}
              descricao="Tetos de gasto e prazos operacionais — todos aplicados no servidor."
            >
              <Campo
                rotulo="Teto de IA/site por geração (US$)"
                fonte="redesign-site — não interfere na coleta social"
                valor={campo("teto_rodada_usd")}
                onChange={set("teto_rodada_usd")}
                placeholder="5 (padrão)"
                type="number"
              />
              <Campo
                rotulo="Teto de IA/site por mês (US$)"
                fonte="redesign-site — orçamento separado da coleta social"
                valor={campo("teto_mes_usd")}
                onChange={set("teto_mes_usd")}
                placeholder="50 (padrão)"
                type="number"
              />
              <Campo
                rotulo="Teto social por busca (US$)"
                fonte="buscar-redes — Instagram/LinkedIn via Apify"
                valor={campo("teto_redes_rodada_usd")}
                onChange={set("teto_redes_rodada_usd")}
                placeholder="0,75 (padrão)"
                type="number"
              />
              <Campo
                rotulo="Teto social por usuário/mês (US$)"
                fonte="buscar-redes — padrão de US$ 5,00"
                valor={campo("teto_redes_mes_usd")}
                onChange={set("teto_redes_mes_usd")}
                placeholder="5 (padrão)"
                type="number"
              />
              <Campo
                rotulo="Validade do site publicado (dias)"
                fonte="publicacao.core.ts — prazo até o site expirar"
                valor={campo("dias_validade_site")}
                onChange={set("dias_validade_site")}
                placeholder="15 (padrão)"
                type="number"
              />
              <Campo
                rotulo="Intervalo mínimo de disparo (s)"
                fonte="WaCampanhas — valor inicial do slider de disparo"
                valor={campo("intervalo_disparo_min_seg")}
                onChange={set("intervalo_disparo_min_seg")}
                placeholder="35 (padrão)"
                type="number"
              />
            </CardSecao>

            {/* Controles globais preservados (antes na coluna direita) */}
            <CardSecao
              titulo="Controles globais"
              Icon={ShieldCheck}
              descricao="Interruptores globais da plataforma — salvam junto no botão Salvar alterações."
            >
              <Toggle
                rotulo="Cadastro de usuário"
                checked={cfg.cadastro_usuario_ativo}
                onChange={setBool("cadastro_usuario_ativo")}
                motivo="/auth — libera ou esconde o Cadastre-se"
              />
              <Toggle
                rotulo="Verificação de e-mail"
                checked={false}
                disabled
                motivo="Em breve — controlado no projeto Supabase Auth"
              />
              <Toggle
                rotulo="Notificação por e-mail"
                checked={false}
                disabled
                motivo="Em breve — sem evento transacional configurado"
              />
              <Toggle
                rotulo="Verificação móvel"
                checked={false}
                disabled
                motivo="Em breve — login por telefone não habilitado"
              />
              <Toggle
                rotulo="Notificação por SMS"
                checked={false}
                disabled
                motivo="Em breve — nenhum provedor de SMS integrado"
              />
              <Toggle
                rotulo="Termos e Condições"
                checked={cfg.termos_condicoes_ativo}
                onChange={setBool("termos_condicoes_ativo")}
                motivo="/auth — exige aceite antes de criar conta"
              />
              <Toggle
                rotulo="Forçar SSL"
                checked
                disabled
                motivo="Sempre ativo — HTTPS obrigatório na Vercel"
              />
              <Toggle
                rotulo="Modo manutenção"
                checked={cfg.modo_manutencao_ativo}
                onChange={setBool("modo_manutencao_ativo")}
                motivo="Bloqueia usuários comuns nas rotas autenticadas"
              />
              <div className="sm:col-span-2">
                <Toggle
                  rotulo="Conexão oficial do Instagram"
                  checked={cfg.instagram_oauth_ativo}
                  onChange={setBool("instagram_oauth_ativo")}
                  disabled={!metaOAuthStatus.prerequisitesConfigured && !cfg.instagram_oauth_ativo}
                  motivo={
                    metaOAuthStatus.prerequisitesConfigured
                      ? "Libera novas conexões via Instagram Login para workspaces com vaga no plano"
                      : `Bloqueada: faltam ${metaOAuthStatus.missingSecrets.join(", ") || "secrets OAuth"}`
                  }
                />
              </div>
            </CardSecao>
          </>
        )}

        {secao === "logo" && (
          <CardSecao
            titulo="Logotipo e Favicon"
            Icon={ImageIcon}
            descricao="Troca a marca em todas as telas e o ícone da aba do navegador."
          >
            <Campo
              rotulo="URL do logotipo"
              fonte="FlowLeadsLogo — substitui o SVG padrão por uma imagem"
              valor={campo("logo_url")}
              onChange={set("logo_url")}
              placeholder="https://…/logo.png"
            />
            <Campo
              rotulo="URL do favicon"
              fonte="Ícone da aba do navegador"
              valor={campo("favicon_url")}
              onChange={set("favicon_url")}
              placeholder="https://…/favicon.png"
            />
            {campo("logo_url") && (
              <div className="sm:col-span-2">
                <p className="mb-2 text-xs font-medium text-slate-200">Pré-visualização</p>
                <div className="flex items-center gap-6 rounded-xl border border-[#232732] bg-[#0B0C0E] p-4">
                  <img
                    src={campo("logo_url")}
                    alt="Pré-visualização do logo"
                    className="h-10 w-auto object-contain"
                  />
                  <div className="rounded-lg bg-white p-3">
                    <img
                      src={campo("logo_url")}
                      alt="Pré-visualização em fundo claro"
                      className="h-10 w-auto object-contain"
                    />
                  </div>
                </div>
              </div>
            )}
          </CardSecao>
        )}

        {secao === "email" && (
          <CardSecao
            titulo="E-mail e Notificação"
            Icon={Mail}
            descricao="Remetente padrão dos envios da plataforma (Resend)."
          >
            <Campo
              rotulo="Nome padrão do remetente"
              fonte='send-proposal / follow-up-cron — quando a org não cadastrou "Seu nome"'
              valor={campo("remetente_nome_padrao")}
              onChange={set("remetente_nome_padrao")}
              placeholder="Flow Business"
            />
            <Campo
              rotulo="E-mail padrão do remetente"
              fonte="send-proposal / follow-up-cron — quando não há EMAIL_FROM"
              valor={campo("remetente_email_padrao")}
              onChange={set("remetente_email_padrao")}
              placeholder="onboarding@resend.dev"
            />
          </CardSecao>
        )}

        {secao === "agente-wa" && <SecaoAgenteWhatsapp />}

        {secao === "chaves" && (
          <div className="space-y-6">
            {/* Cabeçalho premium com glow laranja discreto — sem barras horizontais extras */}
            <div className="relative overflow-hidden rounded-2xl border border-[#20242E] bg-[#12141A] p-6 shadow-xl">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-12 -top-16 h-48 w-96 rounded-full bg-[#F97316]/15 blur-3xl"
              />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#F97316]/35 bg-[#F97316]/15 text-[#F97316] shadow-lg shadow-[#F97316]/10">
                    <Link2 className="h-6 w-6" />
                  </span>
                  <div>
                    <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                      Chaves e Integrações
                    </h1>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400 sm:text-sm">
                      Gerencie suas chaves de API, integrações externas e serviços conectados à
                      plataforma.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDocsAberto(true)}
                  className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg border border-[#F97316]/35 bg-[#161820] px-4 text-xs font-semibold text-white transition-colors hover:border-[#F97316] hover:bg-[#F97316]/10 sm:self-auto"
                >
                  <BookOpen className="h-4 w-4 text-[#F97316]" />
                  Documentação
                </button>
              </div>
            </div>

            <SecaoPoolApify onPoolAuditoria={setPoolAuditoria} />

            <SecaoChaves
              aoMudar={carregarChaves}
              onCofreAuditoria={setCofreAuditoria}
              onIrParaIaProvedores={onIrParaIaProvedores}
              onIrParaSociais={() => mudarSecao("sociais")}
            />

            <AuditoriaAlteracoes
              poolAuditoria={poolAuditoria}
              cofreAuditoria={cofreAuditoria}
            />
          </div>
        )}

        {secao === "seo" && (
          <CardSecao
            titulo="SEO"
            Icon={Target}
            descricao="Título e descrição aplicados na landing pública (/)."
          >
            <Campo
              rotulo="Título da página (title)"
              fonte="document.title da landing — o que aparece na aba e no Google"
              valor={campo("seo_titulo")}
              onChange={set("seo_titulo")}
              placeholder="Flow Business — Prospecção e vendas em um só lugar"
            />
            <div className="hidden sm:block" />
            <CampoArea
              rotulo="Meta descrição"
              fonte="meta[name=description] da landing — o resumo exibido nos buscadores"
              valor={campo("seo_descricao")}
              onChange={set("seo_descricao")}
              placeholder="Encontre leads de empresas qualificados no Google Maps em segundos…"
              linhas={3}
            />
          </CardSecao>
        )}

        {secao === "lgpd" && (
          <CardSecao
            titulo="Política de LGPD"
            Icon={ShieldCheck}
            descricao="Texto customizado da página pública /privacy — vazio = mantém a política padrão."
          >
            <CampoArea
              rotulo="Texto da política de privacidade"
              fonte="Substitui o corpo padrão de /privacy quando preenchido (texto puro, quebras preservadas)"
              valor={campo("gdpr_texto")}
              onChange={set("gdpr_texto")}
              placeholder="Cole aqui a sua política de privacidade completa…"
              linhas={14}
            />
          </CardSecao>
        )}

        {secao === "css" && (
          <CardSecao
            titulo="CSS personalizado"
            Icon={FileCode2}
            descricao="Injetado como <style> nas páginas públicas (landing e /pricing)."
          >
            <CampoArea
              rotulo="CSS"
              fonte="Aplicado só no site público — o painel mantém a identidade padrão"
              valor={campo("css_personalizado")}
              onChange={set("css_personalizado")}
              placeholder={`/* exemplo */\n.hero-titulo { letter-spacing: -0.02em; }`}
              linhas={12}
              mono
            />
          </CardSecao>
        )}

        {secao === "manutencao" && (
          <CardSecao
            titulo="Manutenção"
            Icon={Wrench}
            descricao="Bloqueia o painel para quem não é super admin — o super admin sempre atravessa."
          >
            <div className="sm:col-span-2">
              <Toggle
                rotulo="Modo manutenção ativo"
                checked={cfg.modo_manutencao_ativo}
                onChange={setBool("modo_manutencao_ativo")}
                motivo="Usuários comuns são redirecionados para /manutencao ao acessar rotas autenticadas. Salve para aplicar."
              />
            </div>
          </CardSecao>
        )}

        {secao === "plugins" && (
          <CardEmBreve
            titulo="Plugins"
            Icon={Puzzle}
            motivo="O produto ainda não tem arquitetura de extensões/plugins — nenhum plugin existiria de verdade aqui. Esta seção nasce junto com o primeiro plugin real."
          />
        )}

        {secao === "idioma" && (
          <CardSecao titulo="Linguagem" Icon={Languages} descricao="Idioma da plataforma.">
            <CampoSelect rotulo="Idioma ativo" fonte="" valor="pt-BR" onChange={() => {}}>
              <option value="pt-BR">Português (Brasil) — ativo</option>
            </CampoSelect>
            <div className="flex items-end pb-2 text-xs leading-snug text-slate-400">
              Outros idiomas chegam junto com a infraestrutura de tradução (i18n) — hoje o produto
              é 100% pt-BR.
            </div>
          </CardSecao>
        )}

        {secao === "sociais" && (
          <div className="space-y-5">
            <CardSecao
              titulo="Instagram Login & Diagnóstico Técnico"
              Icon={Share2}
              descricao="Controle e diagnóstico operacional da integração oficial com o Instagram."
            >
              <div className="sm:col-span-2">
                <Toggle
                  rotulo="Conexão oficial do Instagram"
                  checked={cfg.instagram_oauth_ativo}
                  onChange={setBool("instagram_oauth_ativo")}
                  disabled={!metaOAuthStatus.prerequisitesConfigured && !cfg.instagram_oauth_ativo}
                  motivo={
                    metaOAuthStatus.prerequisitesConfigured
                      ? "Libera novas conexões via Instagram Login para workspaces com vaga no plano"
                      : `Bloqueada: faltam ${metaOAuthStatus.missingSecrets.join(", ") || "secrets OAuth"}`
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <InstagramDiagnosticsPanel diagnostics={instagramDiagnostics} />
              </div>
            </CardSecao>

            <CardEmBreve
              titulo="Login social (Google / Facebook)"
              Icon={Share2}
              motivo="Login social (Google/Facebook) não está configurado no projeto — guardar credenciais aqui não ligaria nada. A seção ativa junto com o OAuth social no Supabase Auth."
            />
          </div>
        )}

        {/* Salvar — fora das seções "Em breve" (plugins) e Chaves (que salvam na hora) */}
        {secao !== "chaves" && secao !== "plugins" && (
          <div className="flex justify-end">{BotaoSalvar}</div>
        )}
      </div>

      {/* Modal de Documentação */}
      {docsAberto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-docs-chaves-titulo"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#232732] bg-[#12141A] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E222A] pb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#F97316]" />
                <h3 id="modal-docs-chaves-titulo" className="text-base font-bold text-white">
                  Documentação — Chaves e Pool Apify
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDocsAberto(false)}
                aria-label="Fechar documentação"
                className="rounded-lg p-1 text-slate-400 hover:bg-[#1E222A] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs leading-relaxed text-slate-300">
              <p>
                <strong className="text-white">Pool de chaves Apify:</strong> quando uma chave atinge
                o limite operacional ou esgota créditos durante uma busca, o servidor promove
                automaticamente a próxima chave ativa na ordem configurada (#1, #2, …).
              </p>
              <p>
                <strong className="text-white">Cofre cifrado (AES-256-GCM):</strong> todas as
                chaves são gravadas exclusivamente no servidor. Após salvar, apenas os últimos 4
                caracteres ficam visíveis na interface.
              </p>
              <p>
                <strong className="text-white">Simular esgotamento:</strong> marca a chave
                selecionada como esgotada para validar qual conta assume o rodízio, sem consumir
                créditos na Apify. Basta clicar em <em>Reativar</em> em seguida.
              </p>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setDocsAberto(false)}
                className="rounded-lg bg-[#F97316] px-4 py-2 text-xs font-bold text-black hover:bg-[#FB923C]"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function InstagramDiagnosticsPanel({ diagnostics }: { diagnostics: InstagramDiagnostics | null }) {
  return (
    <section
      className="rounded-xl border border-[#232732] bg-[#0E1015] p-4"
      aria-label="Diagnóstico técnico do Instagram"
    >
      <h3 className="text-sm font-semibold text-white">Diagnóstico técnico do Instagram</h3>
      <p className="mt-1 text-[11px] leading-snug text-slate-400">
        Visível somente para Super Admin. Credenciais e tokens nunca são retornados.
      </p>
      {!diagnostics ? (
        <p className="mt-3 text-xs text-slate-400">Diagnóstico indisponível.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
            <DiagnosticStatus label="OAuth" active={diagnostics.services.oauthEnabled} />
            <DiagnosticStatus label="Webhook" active={diagnostics.services.webhookConfigured} />
          </div>
          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            {diagnostics.accounts.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhuma integração registrada.</p>
            ) : (
              diagnostics.accounts.map((account) => (
                <div
                  key={account.id}
                  className="rounded-lg border border-[#232732] bg-[#12141A] p-3 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="truncate text-white">
                      {account.username ? `@${account.username}` : account.internalName}
                    </strong>
                    <span className="rounded-full border border-[#232732] bg-[#161820] px-2 py-0.5 text-[10px] text-slate-300">
                      {account.status}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-slate-400">
                    {account.workspaceName} · {account.provider}
                  </p>
                  <dl className="mt-2 space-y-1 break-all text-slate-400">
                    <div>
                      <dt className="inline font-medium text-slate-200">Registro: </dt>
                      <dd className="inline">{account.id}</dd>
                    </div>
                    {account.metaUserId ? (
                      <div>
                        <dt className="inline font-medium text-slate-200">Meta ID: </dt>
                        <dd className="inline">{account.metaUserId}</dd>
                      </div>
                    ) : null}
                    {account.externalAccountId ? (
                      <div>
                        <dt className="inline font-medium text-slate-200">ID externo: </dt>
                        <dd className="inline">{account.externalAccountId}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="inline font-medium text-slate-200">Permissões: </dt>
                      <dd className="inline">{account.permissions.join(", ") || "—"}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium text-slate-200">Último evento: </dt>
                      <dd className="inline">
                        {account.lastWebhookAt
                          ? new Date(account.lastWebhookAt).toLocaleString("pt-BR")
                          : "não registrado"}
                      </dd>
                    </div>
                    {account.errorCode ? (
                      <div className="text-red-400">
                        <dt className="inline font-medium">Erro: </dt>
                        <dd className="inline">{account.errorCode}</dd>
                      </div>
                    ) : null}
                  </dl>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </section>
  );
}

function DiagnosticStatus({ label, active }: { label: string; active: boolean }) {
  return (
    <div className="rounded-lg border border-[#232732] bg-[#12141A] px-3 py-2">
      <span className={active ? "text-emerald-400" : "text-amber-400"}>●</span>{" "}
      <span className="font-medium text-white">{label}</span>
      <span className="block text-[10px] text-slate-400">
        {active ? "operacional" : "requer atenção"}
      </span>
    </div>
  );
}
