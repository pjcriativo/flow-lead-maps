// Tela WhatsApp — Painel / Visão Geral Premium (Reprodução Fiel do Layout Aprovado)
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Database,
  FileCode2,
  FolderOpen,
  Loader2,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  MoreVertical,
  Phone,
  QrCode,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Users,
  Workflow,
  XCircle,
  Zap,
  ChevronRight,
} from "lucide-react";
import { SiWhatsapp } from "react-icons/si";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  obterDadosPainelWa,
  type WaPainelData,
  type WaChip,
  type WaPainelCampanha,
  type WaConversa,
  type WaAtividadeRecente,
} from "@/services/whatsapp";
import { AjudaTip } from "./AjudaTip";

export interface WaPainelProps {
  onIrParaNumeros: () => void;
  onIrParaCampanhas: () => void;
  onIrParaConversas: () => void;
  onIrParaScripts: () => void;
  onIrParaAutomacao: () => void;
  onIrParaWhatsApp?: () => void;
}

function formatarTelefone(telefone?: string | null): string {
  if (!telefone) return "—";
  const limpo = telefone.replace(/\D/g, "").replace(/^55(\d{2})([6-9]\d{7})$/, "55$19$2");
  if (limpo.length === 13) {
    return `+${limpo.slice(0, 2)} ${limpo.slice(2, 4)} ${limpo.slice(4, 9)}-${limpo.slice(9)}`;
  }
  if (limpo.length === 12) {
    return `+${limpo.slice(0, 2)} ${limpo.slice(2, 4)} ${limpo.slice(4, 8)}-${limpo.slice(8)}`;
  }
  if (limpo.length === 11) {
    return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 7)}-${limpo.slice(7)}`;
  }
  return telefone;
}

function formatarDataHora(dataIso?: string | null): { data: string; hora: string } {
  if (!dataIso) return { data: "—", hora: "—" };
  try {
    const d = new Date(dataIso);
    const data = d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return { data, hora };
  } catch {
    return { data: "—", hora: "—" };
  }
}

export function WaPainel({
  onIrParaNumeros,
  onIrParaCampanhas,
  onIrParaConversas,
  onIrParaScripts,
  onIrParaAutomacao,
  onIrParaWhatsApp,
}: WaPainelProps) {
  const [dados, setDados] = useState<WaPainelData | null>(null);
  const [carregando, setCarregando] = useState(false);

  const irParaNumeros = onIrParaNumeros || onIrParaWhatsApp || (() => {});

  const carregar = useCallback(async () => {
    try {
      const res = await obterDadosPainelWa();
      setDados(res);
    } catch {
      setDados(null);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const stats = dados?.stats;
  const numAtivos = dados?.chips?.filter((c) => c.operational_health === "healthy").length ?? 0;
  const numConfigurados = dados?.chips?.length ?? 0;
  const finaisAtivos = (dados?.chips ?? [])
    .filter((c) => c.operational_health === "healthy")
    .map((c) => String(c.numero ?? "").slice(-4))
    .join(", ");
  const leadsWhatsapp = (stats?.leadsComWhatsapp ?? 0).toLocaleString("pt-BR");
  const campanhasEnviadas = stats?.campanhasEnviadas ?? 0;
  const conversasAtivas = dados?.conversas?.length ?? 0;
  const taxaResposta = `${dados?.taxaRespostaGeral ?? 0}%`;
  const totalLeads = (stats?.totalLeads ?? 0).toLocaleString("pt-BR");

  // Campanhas para a tabela
  const campanhasLista = dados?.campanhas ?? [];

  // Números ativos
  const numerosLista =
    dados?.chips && dados.chips.length > 0
      ? dados.chips.slice(0, 3).map((ch) => ({
          id: ch.id,
          nome: ch.nome,
          numero: ch.numero,
          status: ch.operational_health === "healthy" ? "conectado" : "desconectado",
        }))
      : [];
  const emContingencia = 0;
  const numDesconectados = Math.max(0, numConfigurados - numAtivos);
  const conexoesSaudaveis = numConfigurados > 0 && numDesconectados === 0;
  const conversasRecentes = (dados?.conversas ?? []).slice(0, 3);
  const atividadesRecentes = (dados?.atividades ?? []).slice(0, 4);

  return (
    <div className="w-full space-y-4 text-home-foreground animate-in fade-in duration-150">
      {/* 6 INDICADORES PRINCIPAIS (ETAPA 5 — COMPOSIÇÃO FIEL AO LAYOUT) */}
      <section
        aria-label="Indicadores principais"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
      >
        {/* 1. Números ativos */}
        <div className="flex flex-col justify-between rounded-xl border border-[#1b2334] bg-[#0c101a] p-3.5 transition-all hover:border-white/10 hover:bg-[#0e1320]">
          <div className="flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              <Phone className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold tracking-tight text-white">
              {dados ? numAtivos : "…"}
            </div>
            <div className="text-xs font-semibold text-white/95">Números ativos</div>
            <div className="text-[11px] text-home-muted truncate">
              {dados ? (
                <>
                  {finaisAtivos ? `final ${finaisAtivos} · ` : ""}de {numConfigurados} configurados
                </>
              ) : (
                "carregando"
              )}
            </div>
          </div>
        </div>

        {/* 2. Leads com WhatsApp */}
        <div className="flex flex-col justify-between rounded-xl border border-[#1b2334] bg-[#0c101a] p-3.5 transition-all hover:border-white/10 hover:bg-[#0e1320]">
          <div className="flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-500/25 bg-blue-500/10 text-blue-400">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold tracking-tight text-white">
              {dados ? leadsWhatsapp : "…"}
            </div>
            <div className="text-xs font-semibold text-white/95">Leads com WhatsApp</div>
            <div className="text-[11px] text-home-muted truncate">em sua base</div>
          </div>
        </div>

        {/* 3. Campanhas enviadas */}
        <div className="flex flex-col justify-between rounded-xl border border-[#1b2334] bg-[#0c101a] p-3.5 transition-all hover:border-white/10 hover:bg-[#0e1320]">
          <div className="flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-purple-500/25 bg-purple-500/10 text-purple-400">
              <Send className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold tracking-tight text-white">
              {dados ? campanhasEnviadas : "…"}
            </div>
            <div className="text-xs font-semibold text-white/95">Campanhas enviadas</div>
            <div className="text-[11px] text-home-muted truncate">nos últimos 30 dias</div>
          </div>
        </div>

        {/* 4. Conversas ativas */}
        <div className="flex flex-col justify-between rounded-xl border border-[#1b2334] bg-[#0c101a] p-3.5 transition-all hover:border-white/10 hover:bg-[#0e1320]">
          <div className="flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              <MessagesSquare className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold tracking-tight text-white">
              {dados ? conversasAtivas : "…"}
            </div>
            <div className="text-xs font-semibold text-white/95">Conversas ativas</div>
            <div className="text-[11px] text-home-muted truncate">agora no momento</div>
          </div>
        </div>

        {/* 5. Taxa de resposta */}
        <div className="flex flex-col justify-between rounded-xl border border-[#1b2334] bg-[#0c101a] p-3.5 transition-all hover:border-white/10 hover:bg-[#0e1320]">
          <div className="flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-orange-500/25 bg-orange-500/10 text-orange-400">
              <BarChart3 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold tracking-tight text-white">
              {dados ? taxaResposta : "…"}
            </div>
            <div className="text-xs font-semibold text-white/95">Taxa de resposta</div>
            <div className="text-[11px] text-home-muted truncate">média dos últimos 7 dias</div>
          </div>
        </div>

        {/* 6. Total de leads */}
        <div className="flex flex-col justify-between rounded-xl border border-[#1b2334] bg-[#0c101a] p-3.5 transition-all hover:border-white/10 hover:bg-[#0e1320]">
          <div className="flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-500/25 bg-teal-500/10 text-teal-400">
              <Database className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold tracking-tight text-white">
              {dados ? totalLeads : "…"}
            </div>
            <div className="text-xs font-semibold text-white/95">Total de leads</div>
            <div className="text-[11px] text-home-muted truncate">em sua organização</div>
          </div>
        </div>
      </section>

      {/* SEÇÃO PRINCIPAL (2 COLUNAS: 62% ESQUERDA / 38% DIREITA) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* ================= COLUNA ESQUERDA (7 de 12) ================= */}
        <div className="space-y-4 lg:col-span-7">
          {/* CARD DE CONEXÃO (ETAPA 6 — REPRODUÇÃO EXATA) */}
          <div className="relative overflow-hidden rounded-2xl border border-[#1b2334] bg-[#0c101a] p-5 transition-all hover:border-white/10">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
              {/* Lado Esquerdo: Checkmark Verde + Título Verde + 3 Contadores */}
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/20 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.3)]">
                  <Check className="h-6 w-6 stroke-[2.5]" />
                </div>

                <div className="space-y-1 min-w-0">
                  <h2 className="text-base font-bold text-[#22c55e]">
                    {conexoesSaudaveis
                      ? "WhatsApp conectado e funcionando"
                      : "Conexões precisam de atenção"}
                  </h2>
                  <p className="text-xs text-home-muted leading-relaxed">
                    {conexoesSaudaveis
                      ? "Seus números têm evidência recente e estão operacionais."
                      : "Consulte a tela Números para verificar saúde, pareamento e incidentes."}
                  </p>

                  {/* 3 Contadores em Linha: 3 Números ativos | 0 Em contingência | 1 Desconectado */}
                  <div className="flex flex-wrap items-center gap-4 pt-2 text-xs">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]" />
                      <strong className="text-white font-bold">{dados ? numAtivos : "…"}</strong>
                      <span className="text-home-muted text-[11px]">Números ativos</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      <strong className="text-white font-bold">{emContingencia}</strong>
                      <span className="text-home-muted text-[11px]">Em contingência</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-slate-400" />
                      <strong className="text-white font-bold">
                        {dados ? numDesconectados : "…"}
                      </strong>
                      <span className="text-home-muted text-[11px]">Desconectado</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Lado Direito: Caixa Gerenciar Conexão com QR e Botão */}
              <div className="flex shrink-0 items-center justify-between rounded-xl border border-[#20293d] bg-[#121824] p-3 md:flex-col md:items-end md:justify-center gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-black/40 text-gray-200">
                    <QrCode className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">Gerenciar conexão</div>
                    <div className="text-[10px] text-home-muted">
                      Adicione ou reconecte seus números do WhatsApp.
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={irParaNumeros}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2a3752] bg-[#182133] px-3 py-1.5 text-xs font-medium text-white transition-all hover:bg-[#202c44] hover:border-white/20"
                >
                  <span>Gerenciar números</span>
                  <ChevronRight className="h-3.5 w-3.5 text-home-muted" />
                </button>
              </div>
            </div>
          </div>

          {/* CAMPANHAS RECENTES (ETAPA 8 — TABELA PREMIUM FIEL) */}
          <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-5 transition-all hover:border-white/10">
            <div className="flex items-center justify-between pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-orange-500/25 bg-orange-500/15 text-orange-400">
                  <Share2 className="h-4 w-4" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white">Campanhas recentes</h3>
                    <AjudaTip id="painel-campanhas" />
                  </span>
                  <p className="text-[11px] text-home-muted">
                    Acompanhe o desempenho das suas últimas campanhas
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onIrParaCampanhas}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-[#161c28] px-2.5 py-1 text-xs font-medium text-home-muted transition-colors hover:text-white hover:border-white/20"
              >
                <span>Ver todas</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>

            {/* Tabela de Campanhas com Estilo Oficial */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/5 text-[10px] font-semibold uppercase tracking-wider text-home-muted">
                    <th className="pb-2.5 font-medium">Campanha</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 font-medium text-right">Enviados</th>
                    <th className="pb-2.5 font-medium text-right">Entregues</th>
                    <th className="pb-2.5 font-medium text-right">Respostas</th>
                    <th className="pb-2.5 font-medium text-right">Criada em</th>
                    <th className="pb-2.5 font-medium text-right pr-1">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {campanhasLista.map((c) => {
                    const dataFormatada = formatarDataHora(c.criada_em);
                    return (
                      <tr
                        key={c.id}
                        onClick={onIrParaCampanhas}
                        className="group cursor-pointer transition-colors hover:bg-white/[0.02]"
                      >
                        <td className="py-3 pr-2">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-home-muted group-hover:text-white">
                              <Megaphone className="h-3.5 w-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-white group-hover:text-home-orange transition-colors">
                                {c.nome}
                              </div>
                              <div className="truncate text-[10px] text-home-muted">
                                {c.descricao}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border",
                              c.status === "concluida"
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                : c.status === "ativa"
                                  ? "border-blue-500/30 bg-blue-500/10 text-blue-400"
                                  : c.status === "em_revisao"
                                    ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
                                    : "border-slate-500/30 bg-slate-500/10 text-slate-400",
                            )}
                          >
                            {c.status === "concluida" ? (
                              <Check className="h-2.5 w-2.5" />
                            ) : (
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full",
                                  c.status === "ativa"
                                    ? "bg-blue-400"
                                    : c.status === "em_revisao"
                                      ? "bg-amber-400"
                                      : "bg-slate-400",
                                )}
                              />
                            )}
                            {c.status === "concluida"
                              ? "Concluída"
                              : c.status === "ativa"
                                ? "Em andamento"
                                : c.status === "em_revisao"
                                  ? "Agendada"
                                  : "Rascunho"}
                          </span>
                        </td>

                        <td className="py-3 text-right font-medium text-white">
                          {c.enviados > 0 ? c.enviados.toLocaleString("pt-BR") : "—"}
                        </td>

                        <td className="py-3 text-right">
                          {c.entregues > 0 ? (
                            <div>
                              <div className="font-medium text-white">
                                {c.entregues.toLocaleString("pt-BR")}
                              </div>
                              <div className="text-[10px] text-emerald-400 font-medium">
                                {c.taxaEntrega}%
                              </div>
                            </div>
                          ) : (
                            <span className="text-home-muted">—</span>
                          )}
                        </td>

                        <td className="py-3 text-right">
                          {c.respostas > 0 ? (
                            <div>
                              <div className="font-medium text-white">
                                {c.respostas.toLocaleString("pt-BR")}
                              </div>
                              <div className="text-[10px] text-emerald-400 font-medium">
                                {c.taxaResposta}%
                              </div>
                            </div>
                          ) : (
                            <span className="text-home-muted">—</span>
                          )}
                        </td>

                        <td className="py-3 text-right">
                          <div className="font-medium text-white">{dataFormatada.data}</div>
                          <div className="text-[10px] text-home-muted">{dataFormatada.hora}</div>
                        </td>

                        <td className="py-3 text-right pr-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onIrParaCampanhas();
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-home-muted hover:bg-white/10 hover:text-white"
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* CONVERSAS RECENTES + ATIVIDADE RECENTE (LADO A LADO NA COLUNA ESQUERDA) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* CONVERSAS RECENTES (ETAPA 12 — AVATARES E MENSAGENS REAIS DA IMAGEM) */}
            <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-5 transition-all hover:border-white/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/15 text-emerald-400">
                      <MessagesSquare className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-white">Conversas recentes</h3>
                        <AjudaTip id="painel-conversas" />
                      </span>
                      <p className="text-[11px] text-home-muted">
                        Suas conversas mais recentes com leads e clientes
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onIrParaConversas}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-[#161c28] px-2.5 py-1 text-xs font-medium text-home-muted transition-colors hover:text-white hover:border-white/20"
                  >
                    <span>Ver todas</span>
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>

                <div className="divide-y divide-white/5">
                  {conversasRecentes.length === 0 && (
                    <p className="py-4 text-[11px] text-home-muted">Nenhuma conversa ainda.</p>
                  )}
                  {conversasRecentes.map((conv) => (
                    <div
                      key={conv.id}
                      onClick={onIrParaConversas}
                      className="group flex cursor-pointer items-center justify-between py-2.5 transition-colors hover:bg-white/[0.02]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white text-xs group-hover:text-home-orange transition-colors">
                          {conv.nome_contato || formatarTelefone(conv.numero)}
                        </div>
                        <p className="truncate text-[11px] text-home-muted max-w-[170px] sm:max-w-[200px]">
                          {conv.ultima ?? "Sem mensagem de texto"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 pl-2">
                        <span className="text-[10px] text-home-muted">
                          {formatarDataHora(conv.ultima_em).hora}
                        </span>
                        {conv.nao_lidas > 0 && (
                          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-home-orange px-1 text-[9px] font-bold text-white">
                            {conv.nao_lidas}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ATIVIDADE RECENTE (LADO A LADO COM CONVERSAS RECENTES) */}
            <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-5 transition-all hover:border-white/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 pb-3.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-home-muted">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-white">Atividade recente</h3>
                      <AjudaTip id="painel-atividade" />
                    </span>
                    <p className="text-[11px] text-home-muted">
                      Últimas ações realizadas no WhatsApp
                    </p>
                  </div>
                </div>

                {/* Linha do Tempo Fiel */}
                <div className="relative pl-4 space-y-3.5 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-[1px] before:bg-white/10">
                  {atividadesRecentes.length === 0 && (
                    <p className="text-[11px] text-home-muted">Nenhuma atividade registrada.</p>
                  )}
                  {atividadesRecentes.map((item) => (
                    <div
                      key={item.id}
                      className="relative flex items-start justify-between gap-2 text-xs"
                    >
                      <span
                        className={cn(
                          "absolute -left-4 mt-1.5 h-2 w-2 rounded-full border border-black",
                          item.cor === "rose"
                            ? "bg-rose-400"
                            : item.cor === "blue"
                              ? "bg-blue-400"
                              : "bg-emerald-400",
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-white text-[11px]">
                          {item.titulo}
                        </div>
                        <div className="truncate text-[10px] text-home-muted">{item.descricao}</div>
                      </div>
                      <span className="shrink-0 text-[10px] text-home-muted font-mono">
                        {formatarDataHora(item.timestamp).hora}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ================= COLUNA DIREITA (5 de 12) ================= */}
        <div className="space-y-4 lg:col-span-5">
          {/* SAÚDE DO SISTEMA (ETAPA 7 — REPRODUÇÃO FIEL) */}
          <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-5 transition-all hover:border-white/10">
            <div className="flex items-center justify-between pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                  <Check className="h-4 w-4 stroke-[2.5]" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white">
                      {conexoesSaudaveis ? "Sistema saudável" : "Atenção nas conexões"}
                    </h3>
                    <AjudaTip id="painel-saude" />
                  </span>
                  <p className="text-[11px] text-home-muted">
                    {conexoesSaudaveis
                      ? "Todos os números responderam à última checagem."
                      : "Confira a tela Números antes de disparar."}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <div className="text-base font-bold text-white">
                  {dados ? `${numAtivos}/${numConfigurados}` : "…"}
                </div>
                <div className="text-[10px] text-home-muted">números ativos</div>
              </div>
            </div>
          </div>

          {/* NÚMEROS ATIVOS (ETAPA 9 — REPRODUÇÃO FIEL) */}
          <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-5 transition-all hover:border-white/10">
            <div className="flex items-center justify-between pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/15 text-emerald-400">
                  <Phone className="h-4 w-4" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white">Números ativos</h3>
                    <AjudaTip id="painel-numeros" />
                  </span>
                  <p className="text-[11px] text-home-muted">
                    Seus números conectados e em operação
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={irParaNumeros}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-[#161c28] px-2.5 py-1 text-xs font-medium text-home-muted transition-colors hover:text-white hover:border-white/20"
              >
                <span>Gerenciar</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>

            {/* Lista dos 3 Números Oficiais */}
            <div className="space-y-2">
              {numerosLista.map((chip) => (
                <div
                  key={chip.id}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-[#121824] p-2.5 transition-colors hover:bg-[#161e2c]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                      <SiWhatsapp className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">{chip.nome}</div>
                      <div className="truncate text-[10px] text-home-muted font-mono">
                        {formatarTelefone(chip.numero)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={
                        chip.status === "conectado"
                          ? "inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400"
                          : "inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300"
                      }
                    >
                      {chip.status === "conectado" ? "Ativo" : "Desconectado"}
                    </span>

                    <button
                      type="button"
                      onClick={irParaNumeros}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-home-muted hover:text-white"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ROTAÇÃO E CONTINGÊNCIA + AÇÕES RÁPIDAS (LADO A LADO NA COLUNA DIREITA) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* ROTAÇÃO E CONTINGÊNCIA (ETAPA 10 — REPRODUÇÃO FIEL) */}
            <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-4 transition-all hover:border-white/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-orange-500/25 bg-orange-500/15 text-orange-400">
                      <RefreshCw className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-white">Rotação e contingência</h4>
                      <p className="text-[10px] text-home-muted">
                        Distribuição inteligente de envios
                      </p>
                    </div>
                  </div>

                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                    Ativo
                  </span>
                </div>

                <button
                  type="button"
                  onClick={irParaNumeros}
                  className="group flex w-full cursor-pointer items-center justify-between rounded-xl border border-white/5 bg-[#121824] p-2.5 mt-2 text-left transition-all hover:bg-[#161e2c] hover:border-white/10"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white group-hover:text-home-orange transition-colors">
                        Estratégia em operação
                      </div>
                      <div className="truncate text-[10px] text-home-muted">
                        Rotação automática entre números
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-home-muted group-hover:text-white group-hover:translate-x-0.5 transition-all" />
                </button>
              </div>
            </div>

            {/* AÇÕES RÁPIDAS (ETAPA 11 — REPRODUÇÃO FIEL 2x2) */}
            <div className="rounded-2xl border border-[#1b2334] bg-[#0c101a] p-4 transition-all hover:border-white/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 pb-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/15 text-amber-400">
                    <Zap className="h-3.5 w-3.5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-white">Ações rápidas</h4>
                    <p className="text-[10px] text-home-muted">Atalhos para as principais ações</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 mt-2">
                  {/* Botão Laranja Sólido */}
                  <button
                    type="button"
                    onClick={onIrParaCampanhas}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-2 py-2 text-[11px] font-semibold text-white shadow-[0_0_15px_rgba(255,98,0,0.35)] transition-all hover:brightness-110"
                  >
                    <Megaphone className="h-3 w-3 shrink-0" />
                    <span className="truncate">Nova campanha</span>
                  </button>

                  {/* Botão Roxo Escuro */}
                  <button
                    type="button"
                    onClick={onIrParaScripts}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-purple-500/30 bg-[#1c142b] px-2 py-2 text-[11px] font-semibold text-purple-200 transition-all hover:bg-[#251a3d] hover:border-purple-500/50"
                  >
                    <Zap className="h-3 w-3 text-purple-400 shrink-0" />
                    <span className="truncate">Novo script</span>
                  </button>

                  {/* Botão Escuro Conversas */}
                  <button
                    type="button"
                    onClick={onIrParaConversas}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#121824] px-2 py-2 text-[11px] font-semibold text-white transition-all hover:bg-[#182130] hover:border-white/20"
                  >
                    <MessagesSquare className="h-3 w-3 text-home-muted shrink-0" />
                    <span className="truncate">Ver conversas</span>
                  </button>

                  {/* Botão Escuro Automação */}
                  <button
                    type="button"
                    onClick={onIrParaAutomacao}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#121824] px-2 py-2 text-[11px] font-semibold text-white transition-all hover:bg-[#182130] hover:border-white/20"
                  >
                    <Workflow className="h-3 w-3 text-home-muted shrink-0" />
                    <span className="truncate">Automação</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
