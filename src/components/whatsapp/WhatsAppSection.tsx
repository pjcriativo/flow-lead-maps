// Tela WhatsApp — Centro de Comunicação e Vendas Premium (Fidelidade Absoluta ao Layout Aprovado)
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  BarChart3,
  Bell,
  Bot,
  ChevronDown,
  Loader2,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  MoreVertical,
  Phone,
  Send,
  Settings,
  Smartphone,
  Trash2,
  Workflow,
} from "lucide-react";
import { SiWhatsapp } from "react-icons/si";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { DashboardSection } from "@/lib/dashboard-navigation";
import {
  enviarTesteWhatsapp,
  estatisticasWa,
  limparConversas,
  listarChips,
  type WaEstatisticas,
  type WaChip,
} from "@/services/whatsapp";
import { EVENTO_ABRIR_CONVERSA } from "@/lib/abrir-conversa";
import { AutomacaoSection } from "@/components/automacao/AutomacaoSection";
import { ChipsManager } from "./ChipsManager";
import { PapelDosNumeros } from "./PapelDosNumeros";
import { WaCampanhas } from "./WaCampanhas";
import { WaPainel } from "./WaPainel";
import { WaConversas } from "./WaConversas";
import { WaScripts } from "./WaScripts";
import { WaAgentes } from "./WaAgentes";
import { WaNumeros } from "./WaNumeros";
import { WaAutomacao } from "./WaAutomacao";
import { WaRelatorios } from "./WaRelatorios";
import { FluxosWhatsApp } from "@/components/prospeccao/FluxosWhatsApp";
import { SaudeDosNumeros } from "@/components/prospeccao/SaudeDosNumeros";
import { carregarPainel, type Painel } from "@/services/prospeccao";
import { pedirConfirmacao } from "@/components/ui/confirmacao";

export type AbaWhatsApp =
  "painel" | "conversas" | "campanhas" | "automacao" | "scripts" | "numeros" | "relatorios";

export interface WhatsAppSectionProps {
  user?: {
    name: string;
    email: string;
    avatarUrl: string;
    initials: string;
  };
  unreadNotifications?: number;
  onNavigateSection?: (section: DashboardSection, label: string) => void;
  initialTab?: AbaWhatsApp;
}

const ABAS: { key: AbaWhatsApp; label: string; icon: ReactNode }[] = [
  { key: "painel", label: "Painel", icon: <BarChart3 className="h-4 w-4" /> },
  { key: "conversas", label: "Conversas", icon: <MessagesSquare className="h-4 w-4" /> },
  { key: "campanhas", label: "Campanhas", icon: <Megaphone className="h-4 w-4" /> },
  { key: "automacao", label: "Automação", icon: <Workflow className="h-4 w-4" /> },
  { key: "scripts", label: "Agentes", icon: <Bot className="h-4 w-4" /> },
  { key: "numeros", label: "Números", icon: <Phone className="h-4 w-4" /> },
  { key: "relatorios", label: "Relatórios", icon: <BarChart3 className="h-4 w-4" /> },
];

export function WhatsAppSection({ initialTab = "conversas" }: WhatsAppSectionProps) {
  const [aba, setAba] = useState<AbaWhatsApp>(initialTab);

  useEffect(() => {
    const irParaConversas = () => setAba("conversas");
    window.addEventListener(EVENTO_ABRIR_CONVERSA, irParaConversas);
    return () => window.removeEventListener(EVENTO_ABRIR_CONVERSA, irParaConversas);
  }, []);
  // null = ainda verificando: nunca mostrar "Desconectado" antes de saber.
  const [conectado, setConectado] = useState<boolean | null>(null);
  const [parcial, setParcial] = useState<boolean>(false);
  const [temDisparo, setTemDisparo] = useState(true);
  const [carregandoStatus, setCarregandoStatus] = useState(false);

  const checarConexao = useCallback(async () => {
    try {
      const [s, chips] = await Promise.all([
        estatisticasWa(),
        listarChips().catch(() => [] as WaChip[]),
      ]);
      const ativos = chips.filter(
        (c) =>
          c.provider_status === "connected" &&
          c.operational_health === "healthy" &&
          Boolean(
            c.last_provider_success_at &&
            Date.now() - Date.parse(c.last_provider_success_at) <= 5 * 60_000,
          ),
      ).length;
      const desconectados = chips.filter((c) => c.operational_health !== "healthy").length;

      if (chips.length > 0) {
        setConectado(ativos > 0);
        setParcial(ativos > 0 && desconectados > 0);
        setTemDisparo(s.temDisparo);
      } else {
        setConectado(false);
        setParcial(false);
        setTemDisparo(false);
      }
    } catch {
      setConectado(false);
      setParcial(false);
      setTemDisparo(true);
    } finally {
      setCarregandoStatus(false);
    }
  }, []);

  useEffect(() => {
    checarConexao();
  }, [checarConexao]);

  return (
    <div className="w-full space-y-4 px-4 sm:px-6 lg:px-8 pt-2 pb-12 text-home-foreground animate-in fade-in duration-200">
      {/* CABEÇALHO / HERO BANNER (ETAPA 3 — REPRODUÇÃO FIEL AO LAYOUT APROVADO) */}
      <div className="relative overflow-hidden rounded-2xl border border-[#1b2334] bg-[#0c101a] p-6 shadow-2xl transition-all">
        {/* Glow verde sutil atmosférico no canto superior direito */}
        <div className="pointer-events-none absolute -right-10 -top-10 h-80 w-80 rounded-full bg-emerald-500/15 blur-3xl" />
        <div className="pointer-events-none absolute right-36 top-1 h-44 w-64 rounded-full bg-emerald-500/20 blur-2xl" />

        {/* 3D WhatsApp Artwork no background à direita (reprodução idêntica ao layout aprovado) */}
        <div className="pointer-events-none absolute right-24 md:right-40 top-1 bottom-14 select-none flex items-center justify-center opacity-90 hidden sm:flex">
          <img
            src="/images/whatsapp-hero-3d.png"
            alt="WhatsApp 3D"
            className="h-20 md:h-24 w-auto object-contain drop-shadow-[0_0_35px_rgba(34,197,94,0.6)] filter brightness-105"
          />
        </div>

        <div className="relative z-10 flex flex-col justify-between gap-6 md:flex-row md:items-start">
          {/* Identificação Principal: Ícone Verde + Título + Subtítulo */}
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#22c55e] text-white shadow-[0_0_30px_rgba(34,197,94,0.45)] ring-1 ring-white/20">
              <SiWhatsapp className="h-6 w-6" />
            </div>

            <div className="space-y-0.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                WhatsApp
              </h1>
              <p className="text-xs font-medium text-home-muted sm:text-sm">
                {aba === "campanhas"
                  ? "Campanhas — dispare mensagens, acompanhe resultados e gere mais vendas"
                  : aba === "numeros"
                    ? "Números e Conexões — gerencie seus chips, monitore a conexão e mantenha sua operação sempre ativa"
                    : aba === "automacao"
                      ? "Automações — responda, qualifique e gerencie seus leads automaticamente"
                      : aba === "scripts"
                        ? "Agentes — escolha quem atende por você em cada etapa da conversa"
                        : aba === "relatorios"
                          ? "Relatórios e Inteligência — acompanhe resultados, identifique oportunidades e otimize sua operação"
                          : "Seu centro de comunicação e vendas em um só lugar"}
              </p>
            </div>
          </div>

          {/* Canto Superior Direito: Pill de Conexão + Notificação + Configurações + Data (Fidelidade ao Layout Aprovado) */}
          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2.5 self-start md:self-auto">
            <div className="flex items-center gap-2.5">
              <div
                title={
                  conectado === null
                    ? "Verificando a conexão"
                    : conectado
                      ? "Todos os sistemas operacionais conectados"
                      : "Nenhum número conectado"
                }
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3.5 py-1.5 backdrop-blur-md shadow-sm",
                  conectado
                    ? "border-emerald-500/30 bg-[#0d1f18]/90"
                    : conectado === null
                      ? "border-white/10 bg-[#161c28]/90"
                      : "border-rose-500/30 bg-[#2b1016]/90",
                )}
              >
                <span className="relative flex h-2 w-2">
                  {conectado ? (
                    <>
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.9)]" />
                    </>
                  ) : conectado === null ? (
                    <span className="relative inline-flex h-2 w-2 animate-pulse rounded-full bg-white/40" />
                  ) : (
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]" />
                  )}
                </span>
                <span className="text-xs font-bold text-white">
                  {conectado === null ? "Verificando…" : conectado ? "Conectado" : "Desconectado"}
                </span>
                <span className="sr-only">Status da Conexão</span>
                <ChevronDown className="h-3 w-3 text-home-muted" />
              </div>

              {/* Botão de Notificação */}
              <button
                type="button"
                title="Notificações"
                className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#161c28]/90 text-home-muted transition-all hover:border-white/20 hover:text-white"
              >
                <Bell className="h-4 w-4" />
                <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-rose-500 ring-2 ring-[#161c28]" />
              </button>

              {/* Botão de Configurações */}
              <button
                type="button"
                onClick={() => setAba("numeros")}
                title="Configurações do WhatsApp"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#161c28]/90 text-home-muted transition-all hover:border-white/20 hover:text-white"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* NAVEGAÇÃO INTERNA HORIZONTAL COM AS 7 ABAS (ETAPA 3 — LAYOUT APROVADO) */}
        <div className="mt-7 flex items-center gap-2 border-t border-white/5 pt-3 overflow-x-auto scrollbar-none">
          {ABAS.map((a) => {
            const ativa = aba === a.key;
            return (
              <button
                key={a.key}
                type="button"
                data-aba={a.key}
                onClick={() => setAba(a.key)}
                className={cn(
                  "group relative flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all whitespace-nowrap",
                  ativa
                    ? "border border-home-orange bg-home-orange/10 text-white font-bold shadow-[0_0_15px_rgba(255,98,0,0.15)]"
                    : "border border-transparent text-home-muted hover:text-white hover:bg-white/[0.03]",
                )}
              >
                <span
                  className={cn(
                    "transition-colors",
                    ativa ? "text-home-orange" : "text-home-muted group-hover:text-white",
                  )}
                >
                  {a.icon}
                </span>
                <span className={ativa ? "text-white" : "text-home-muted group-hover:text-white"}>
                  {a.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* CONTEÚDO DAS ABAS */}
      <div className="mt-4 space-y-4">
        {(aba === "painel" || aba === "campanhas" || aba === "numeros") && <PapelDosNumeros />}
        {aba === "painel" && (
          <WaPainel
            onIrParaNumeros={() => setAba("numeros")}
            onIrParaCampanhas={() => setAba("campanhas")}
            onIrParaConversas={() => setAba("conversas")}
            onIrParaScripts={() => setAba("scripts")}
            onIrParaAutomacao={() => setAba("automacao")}
          />
        )}
        {aba === "conversas" && <WaConversas />}
        {aba === "campanhas" && <WaCampanhas onConectar={() => setAba("numeros")} />}
        {aba === "automacao" && (
          <FluxosWhatsApp
            onAgentes={() => setAba("scripts")}
            regrasAntigas={
              <WaAutomacao
                onIrParaCampanhas={() => setAba("campanhas")}
                onIrParaScripts={() => setAba("scripts")}
                onIrParaNumeros={() => setAba("numeros")}
              />
            }
          />
        )}
        {aba === "scripts" && <WaAgentes roteiros={<WaScripts />} />}
        {aba === "numeros" && (
          <div className="space-y-4">
            <SaudeDaConta />
            <WaNumeros onMudou={checarConexao} />
          </div>
        )}
        {aba === "relatorios" && (
          <WaRelatorios
            onIrParaNumeros={() => setAba("numeros")}
            onIrParaCampanhas={() => setAba("campanhas")}
            onIrParaConversas={() => setAba("conversas")}
            onIrParaAutomacao={() => setAba("automacao")}
          />
        )}
      </div>
    </div>
  );
}

function SaudeDaConta() {
  const [painel, setPainel] = useState<Painel | null>(null);
  useEffect(() => {
    carregarPainel()
      .then(setPainel)
      .catch(() => toast.error("Não foi possível carregar a saúde dos números."));
  }, []);
  return painel ? <SaudeDosNumeros chips={painel.chips} alertas={painel.alertas} /> : null;
}

// Aba de Gestão de Números / Conexão (Legado preservado)
function AbaWhatsApp({ onMudou }: { onMudou: () => void }) {
  return (
    <div className="space-y-4">
      <div className="space-y-4 rounded-2xl border border-white/5 bg-[#101520]/95 p-6 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Smartphone className="h-4 w-4 text-emerald-500" />
          <span>Conexão dos chips e instâncias WhatsApp</span>
        </div>
        <ChipsManager onMudou={onMudou} />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <EnviarTeste />
        <LimparHistorico />
      </div>
    </div>
  );
}

function EnviarTeste() {
  const [numero, setNumero] = useState("");
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await enviarTesteWhatsapp(numero);
      if (r.ok) toast.success(`Mensagem enviada para ${r.para}. Confira o WhatsApp!`);
      else toast.error(r.error ?? "Falha no envio");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao enviar");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-[#101520]/95 p-6 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Send className="h-4 w-4 text-emerald-500" />
        <span>Enviar mensagem de teste</span>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="wa-num" className="text-xs text-home-muted">
          Número de teste (com DDI + DDD)
        </Label>
        <Input
          id="wa-num"
          placeholder="5511987654321"
          value={numero}
          onChange={(e) => setNumero(e.target.value.replace(/\D/g, ""))}
          inputMode="numeric"
          className="border-white/10 bg-[#161c28] text-white"
        />
      </div>
      <Button
        onClick={enviar}
        disabled={enviando || numero.length < 12}
        className="cursor-pointer bg-home-orange font-semibold text-white hover:bg-home-orange/90"
      >
        {enviando ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Enviando...
          </>
        ) : (
          <>
            <MessageCircle className="mr-2 h-4 w-4" /> Enviar teste
          </>
        )}
      </Button>
      <p className="text-[11px] text-home-muted">
        Usa o chip principal da organização. Se falhar, exibe o diagnóstico retornado pela
        Evolution.
      </p>
    </div>
  );
}

function LimparHistorico() {
  const [limpando, setLimpando] = useState(false);

  const limpar = async () => {
    if (
      !(await pedirConfirmacao(
        "Tem certeza que deseja apagar o histórico de mensagens desta organização?",
      ))
    )
      return;
    setLimpando(true);
    try {
      const removidas = await limparConversas(true);
      toast.success(`${removidas} mensagens apagadas.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao limpar histórico");
    } finally {
      setLimpando(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-[#101520]/95 p-6 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Trash2 className="h-4 w-4 text-rose-500" />
        <span>Limpeza de mensagens da organização</span>
      </div>
      <p className="text-xs text-home-muted">
        Remove do banco de dados as mensagens salvas nesta organização. Não despareia os números.
      </p>
      <Button
        variant="destructive"
        onClick={limpar}
        disabled={limpando}
        className="cursor-pointer bg-rose-600 font-semibold text-white hover:bg-rose-700"
      >
        {limpando ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Limpando...
          </>
        ) : (
          <>
            <Trash2 className="mr-2 h-4 w-4" /> Limpar mensagens
          </>
        )}
      </Button>
    </div>
  );
}
