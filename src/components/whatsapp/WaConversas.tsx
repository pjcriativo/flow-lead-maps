// Central de Conversas WhatsApp Premium — Flow Business (Fidelidade Absoluta ao Layout Aprovado)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  Briefcase,
  Building2,
  Calendar,
  AlertTriangle,
  Check,
  CheckCheck,
  ChevronDown,
  CircleDot,
  Clock,
  Download,
  Edit2,
  FileText,
  Filter,
  Globe,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Mail,
  MessageCircle,
  MessagesSquare,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  Search,
  SendHorizontal,
  Smile,
  Sparkles,
  Star,
  Tag,
  TrendingUp,
  User,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { SiWhatsapp } from "react-icons/si";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { SdrObserverBadge } from "./SdrObserverBadge";
import {
  formatarNumeroWhatsapp,
  descreverChipAtendimento,
  type EstadoChipAtendimento,
  type WaInstanciaAtendimento,
} from "@/lib/whatsapp-numero-atendimento";
import { escolherOperacaoEnvio, type OperacaoEnvio } from "@/lib/whatsapp-envio";
import { leituraAutomatica, mesclarListaComDetalhe } from "@/lib/whatsapp-conversas-estado";
import { dashboardUrlForSection } from "@/lib/dashboard-navigation";
import { getActiveOrganizationContext } from "@/lib/active-organization";
import { supabase } from "@/integrations/supabase/client";
import { listarMembrosDaOrg, type Membro } from "@/services/membros";
import {
  registrarUsoScriptWa,
  acaoConversaWa,
  atualizarLeadCrm,
  consultarConversasWa,
  isWhatsappAuthorizationError,
  listarConversas,
  listarLeadsVinculaveisWa,
  listarScripts,
  marcarConversaLida,
  obterKpisConversasWa,
  enviarMidiaConversa,
  enviarRespostaConversa,
  sincronizarAvataresConversas,
  trocarNumeroConversaWa,
  type WaConversa,
  type WaConversaKpis,
  type WaMensagem,
  type WaLeadVinculavel,
  type WaScript,
} from "@/services/whatsapp";
import { EVENTO_ABRIR_CONVERSA, conversaPedida, limparConversaPedida } from "@/lib/abrir-conversa";
import { AjudaTip } from "./AjudaTip";

const MAX_FALLBACK_FAILURES = 3;
const FALLBACK_BASE_DELAY_MS = 30_000;

// ==========================================
// TIPOS E MODELOS DE DADOS DA CENTRAL
// ==========================================

export type StatusAtendimento =
  "nao_atribuida" | "em_atendimento" | "aguardando" | "concluida" | "arquivada";
type FiltroConversa =
  | "todas"
  | "minhas"
  | "nao_atribuidas"
  | "nao_lidas"
  | "em_atendimento"
  | "aguardando"
  | "concluidas"
  | "arquivadas";
export type StatusComercial =
  "Lead" | "Em qualificação" | "Proposta" | "Negociação" | "Cliente" | "Perdido";
// Mesmos nomes e mesmo mapa do quadro do Pipeline (pipeline-premium-data.ts).
export type PipelineEtapa =
  | "Novo Lead"
  | "Em Contato"
  | "Qualificação"
  | "Proposta"
  | "Negociação"
  | "Fechado"
  | "Não qualificado";

export interface AnexoMsg {
  tipo: "pdf" | "imagem" | "documento" | "audio";
  nome: string;
  tamanho: string;
  url: string;
}

/** Texto do balão. O marcador "📷 Foto"/"🎤 Áudio" do envio some quando o arquivo aparece. */
function textoDaMensagem(message: WaMensagem): string {
  const texto = message.texto ?? "";
  const ehMidia = message.tipo === "image" || message.tipo === "audio";
  if (!ehMidia) return texto || (message.tipo === "text" ? "" : `[${message.tipo}]`);
  if (message.media_signed_url && (texto === "📷 Foto" || texto === "🎤 Áudio")) return "";
  return texto;
}

export interface MensagemChat {
  id: string;
  direcao: "in" | "out";
  texto: string;
  horario: string;
  statusEnvio?: "pendente" | "enviado" | "entregue" | "lido" | "falha" | "incerto";
  /** Chave de idempotência do envio manual: liga o balão local ao registro do servidor. */
  operationId?: string;
  anexo?: AnexoMsg;
  /** Foto ou áudio da mensagem (link temporário do arquivo guardado). */
  midia?: { tipo: "image" | "audio"; url: string | null };
}

export interface NotaLead {
  id: string;
  texto: string;
  autor: string;
  horario: string;
}

export interface InteracaoLead {
  id: string;
  tipo: "documento" | "conversa" | "lead" | "nota" | "status";
  titulo: string;
  subtitulo: string;
  horario: string;
  cor: "rose" | "emerald" | "blue" | "amber" | "purple";
}

const COR_ESTADO_CHIP: Record<EstadoChipAtendimento, string> = {
  conectado: "bg-emerald-400",
  aguardando: "bg-amber-400",
  desconectado: "bg-rose-400",
  arquivado: "bg-slate-500",
  desconhecido: "bg-slate-500",
};

/** Linha discreta na lista: por qual número a empresa atende esta conversa. */
function ChipAtendimentoLinha({ chip }: { chip?: WaInstanciaAtendimento | null }) {
  const d = descreverChipAtendimento(chip);
  return (
    <div
      className="flex items-center gap-1 pt-0.5 text-[10px] text-home-muted/80"
      title={`${d.rotuloNumero}${d.nomeInstancia ? ` · ${d.nomeInstancia}` : ""} · ${d.estadoRotulo}`}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", COR_ESTADO_CHIP[d.estado])} />
      <span className="truncate">via {d.rotuloNumero}</span>
    </div>
  );
}

/** Cabeçalho da conversa: "Atendendo pelo número" + instância. */
function ChipAtendimentoCabecalho({ chip }: { chip?: WaInstanciaAtendimento | null }) {
  const d = descreverChipAtendimento(chip);
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-home-muted">
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", COR_ESTADO_CHIP[d.estado])} />
      <span className="truncate">
        {d.numeroFormatado ? (
          <>
            Atendendo pelo número:{" "}
            <span className="font-semibold text-white">{d.numeroFormatado}</span>
          </>
        ) : (
          <span className="font-semibold text-amber-300">{d.rotuloNumero}</span>
        )}
        {d.nomeInstancia ? ` · ${d.nomeInstancia}` : ""}
      </span>
    </div>
  );
}

/** Painel direito: Número WhatsApp utilizado (número, instância e status). */
function ChipAtendimentoPainel({ chip }: { chip?: WaInstanciaAtendimento | null }) {
  const d = descreverChipAtendimento(chip);
  return (
    <>
      <div className="flex items-center justify-between text-home-muted">
        <span className="flex items-center gap-1.5">
          <SiWhatsapp className="h-3.5 w-3.5" /> Número WhatsApp utilizado
        </span>
        <span
          className={cn(
            "max-w-[150px] truncate text-right font-semibold",
            d.numeroFormatado ? "text-white" : "text-amber-300",
          )}
        >
          {d.rotuloNumero}
        </span>
      </div>
      <div className="flex items-center justify-between text-home-muted">
        <span className="pl-5">Instância</span>
        <span className="max-w-[150px] truncate font-semibold text-white">
          {d.nomeInstancia ?? "—"}
        </span>
      </div>
      <div className="flex items-center justify-between text-home-muted">
        <span className="pl-5">Status</span>
        <span className="flex items-center gap-1.5 font-semibold text-white">
          <span className={cn("h-1.5 w-1.5 rounded-full", COR_ESTADO_CHIP[d.estado])} />
          {d.estadoRotulo}
        </span>
      </div>
    </>
  );
}

type EnvioLocal = {
  operationId: string;
  conversaId: string;
  texto: string;
  horario: string;
  statusEnvio: NonNullable<MensagemChat["statusEnvio"]>;
};

export interface ContatoConversa {
  id: string;
  numero: string;
  nome: string;
  avatar?: string;
  crmAvatar?: string;
  ultimaMensagem: string;
  ultimaMensagemTipo?: "texto" | "imagem" | "documento" | "audio";
  horario: string;
  naoLidas: number;
  statusAtendimento: StatusAtendimento;
  statusComercial: StatusComercial;
  pipelineEtapa: PipelineEtapa;
  responsavel: {
    nome: string;
    avatar: string;
  };
  tags: string[];
  email: string;
  empresa: string;
  cargo: string;
  origem: string;
  dataCadastro: string;
  online: boolean;
  notas: NotaLead[];
  interacoes: InteracaoLead[];
  mensagens: MensagemChat[];
  leadId?: string;
  assignedTo?: string;
  /** Instância (chip) que atende a conversa — vínculo real, nunca inferido. */
  chip?: WaInstanciaAtendimento | null;
  proposal?: {
    id: string;
    assunto: string;
    valor: number | null;
    status: string;
  };
}

function iniciaisDoContato(nome: string, numero: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length > 0) {
    return partes
      .slice(0, 2)
      .map((parte) => parte[0])
      .join("")
      .toUpperCase();
  }
  return numero.slice(-2) || "WA";
}

function ContactAvatar({
  nome,
  numero,
  src,
  className,
  onError,
}: {
  nome: string;
  numero: string;
  src?: string;
  className?: string;
  onError?: () => void;
}) {
  return (
    <Avatar className={cn("ring-1 ring-border", className)}>
      {src ? <AvatarImage src={src} alt={nome} className="object-cover" onError={onError} /> : null}
      <AvatarFallback className="bg-muted text-xs font-semibold text-muted-foreground">
        {iniciaisDoContato(nome, numero)}
      </AvatarFallback>
    </Avatar>
  );
}

function crmStatusFromLead(status: unknown): StatusComercial {
  if (status === "won") return "Cliente";
  if (status === "lost") return "Perdido";
  if (status === "proposta_enviada") return "Proposta";
  if (status === "responded" || status === "meeting") return "Negociação";
  if (status === "contacted" || status === "enriched" || status === "nurture") {
    return "Em qualificação";
  }
  return "Lead";
}

function pipelineFromLead(status: unknown): PipelineEtapa {
  if (status === "won") return "Fechado";
  if (status === "lost") return "Não qualificado";
  if (status === "proposta_enviada") return "Proposta";
  if (status === "responded" || status === "meeting") return "Negociação";
  if (status === "enriched" || status === "nurture") return "Qualificação";
  if (status === "contacted") return "Em Contato";
  return "Novo Lead";
}

export function WaConversas() {
  // Estado das conversas
  const [contatos, setContatos] = useState<ContatoConversa[]>([]);
  // Antes da primeira resposta do servidor não se mostra zero como se fosse fato.
  const [listaCarregada, setListaCarregada] = useState(false);
  const total = (n: number) => (listaCarregada ? n : "…");
  const [contatoAtivoId, setContatoAtivoId] = useState<string>("");
  const [kpis, setKpis] = useState<WaConversaKpis>({
    conversasAtivas: 0,
    naoLidas: 0,
    aguardandoResposta: 0,
    emAtendimento: 0,
    novosContatos: 0,
    fechamentosHoje: 0,
  });

  // Filtros e busca
  const [busca, setBusca] = useState("");
  const [tabFiltro, setTabFiltro] = useState<FiltroConversa>("todas");
  const [menuFiltroAberto, setMenuFiltroAberto] = useState(false);
  const [filtroTag, setFiltroTag] = useState<string | null>(null);

  // Composer
  const [composerTab, setComposerTab] = useState<"mensagem" | "resposta_rapida">("mensagem");
  const [textoMensagem, setTextoMensagem] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Trava síncrona: dois cliques/Enter no mesmo instante passam pelo estado antes do re-render.
  const enviandoRef = useRef(false);
  // Operação lógica de envio ainda NÃO confirmada. O mesmo texto na mesma conversa reutiliza o
  // mesmo operation_id: repetir nunca gera uma segunda mensagem real (a Edge devolve o estado
  // registrado). Editar o texto cria uma nova operação.
  const operacaoEnvioRef = useRef<OperacaoEnvio | null>(null);
  const [envioNaoConfirmado, setEnvioNaoConfirmado] = useState<string | null>(null);
  // Erro de envio mostrado NO compositor (nada de notificação flutuante para o envio).
  const [erroEnvio, setErroEnvio] = useState<string | null>(null);
  // Balões de envios em andamento/recém-confirmados, exibidos na hora e substituídos pelo
  // registro do servidor (mesmo operation_id) assim que ele chega — sem duplicar.
  const [enviosLocais, setEnviosLocais] = useState<EnvioLocal[]>([]);
  const [abaVisivel, setAbaVisivel] = useState(
    () => typeof document === "undefined" || document.visibilityState === "visible",
  );
  const leituraEnviadaRef = useRef<string | null>(null);
  // Números ativos da organização, para continuar uma conversa cujo número original foi removido.
  const [chipsAtivos, setChipsAtivos] = useState<
    Array<{ id: string; nome: string; numero: string | null }>
  >([]);
  const [numeroEscolhido, setNumeroEscolhido] = useState("");
  const [trocandoNumero, setTrocandoNumero] = useState(false);
  const [scriptsDisponiveis, setScriptsDisponiveis] = useState<WaScript[]>([]);
  const [membros, setMembros] = useState<Membro[]>([]);
  const [usuarioAtualId, setUsuarioAtualId] = useState("");
  const [papelAtual, setPapelAtual] = useState("");
  const [buscaScript, setBuscaScript] = useState("");
  const [mostrarEmojis, setMostrarEmojis] = useState(false);

  // Modais de ações
  const [modalEditarContato, setModalEditarContato] = useState(false);
  const [modalAdicionarNota, setModalAdicionarNota] = useState(false);
  const [modalVerInteracoes, setModalVerInteracoes] = useState(false);
  const [modalAnexo, setModalAnexo] = useState(false);
  const [modalVincularLead, setModalVincularLead] = useState(false);
  const [leadsVinculaveis, setLeadsVinculaveis] = useState<WaLeadVinculavel[]>([]);
  const [buscaLead, setBuscaLead] = useState("");
  const [carregandoLeads, setCarregandoLeads] = useState(false);

  // Form states de edição
  const [editNome, setEditNome] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editEmpresa, setEditEmpresa] = useState("");
  const [editCargo, setEditCargo] = useState("");
  const [editTelefone, setEditTelefone] = useState("");
  const [novaNotaTexto, setNovaNotaTexto] = useState("");
  const [novaTagTexto, setNovaTagTexto] = useState("");
  const [tagIds, setTagIds] = useState<Record<string, string>>({});
  const [mostrarInputTag, setMostrarInputTag] = useState(false);

  // Responsividade Mobile: tela ativa ("lista", "chat", "crm")
  const [viewMobile, setViewMobile] = useState<"lista" | "chat" | "crm">("chat");

  const fimRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Contato Ativo Selecionado
  const contatoAtivo = useMemo(() => {
    // Só há conversa aberta quando o atendente escolhe uma. Abrir a primeira sozinha a mostrava
    // como "vista" (e a leitura automática a marcaria como lida) sem ninguém ter olhado.
    return contatos.find((c) => c.id === contatoAtivoId) ?? null;
  }, [contatos, contatoAtivoId]);
  const mensagensExibidas = useMemo<MensagemChat[]>(() => {
    if (!contatoAtivo) return [];
    const locais = enviosLocais
      .filter(
        (local) =>
          local.conversaId === contatoAtivo.id &&
          !contatoAtivo.mensagens.some((mensagem) => mensagem.operationId === local.operationId),
      )
      .map((local): MensagemChat => ({
        id: `local-${local.operationId}`,
        direcao: "out",
        texto: local.texto,
        horario: local.horario,
        statusEnvio: local.statusEnvio,
        operationId: local.operationId,
      }));
    return [...contatoAtivo.mensagens, ...locais];
  }, [contatoAtivo, enviosLocais]);
  const avatarRefreshesRef = useRef(new Set<string>());

  const renovarAvatar = useCallback(async (conversaId: string) => {
    if (avatarRefreshesRef.current.has(conversaId)) return;
    avatarRefreshesRef.current.add(conversaId);
    try {
      const avatars = await sincronizarAvataresConversas([conversaId], true);
      const avatar = avatars[conversaId];
      setContatos((current) =>
        current.map((contato) =>
          contato.id === conversaId ? { ...contato, avatar: avatar || undefined } : contato,
        ),
      );
    } catch (error) {
      console.warn("Falha ao renovar foto do contato WhatsApp", error);
    }
  }, []);

  // Conversa pedida pelo aviso de resposta: abre quando ela aparecer na lista.
  useEffect(() => {
    const abrir = () => {
      const id = conversaPedida();
      if (id && contatos.some((contato) => contato.id === id)) {
        limparConversaPedida();
        setContatoAtivoId(id);
        setViewMobile("chat");
      }
    };
    abrir();
    window.addEventListener(EVENTO_ABRIR_CONVERSA, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_CONVERSA, abrir);
  }, [contatos]);

  // Carregar KPIs e scripts do banco
  const carregarDadosIniciais = useCallback(async (signal?: AbortSignal) => {
    try {
      const conversationsPromise = listarConversas(signal);
      const [kpisRes, scriptsRes, conversationsRes] = await Promise.allSettled([
        conversationsPromise.then((conversations) => obterKpisConversasWa(conversations, signal)),
        listarScripts(),
        conversationsPromise,
      ]);
      if (signal?.aborted) return;
      const failure = [kpisRes, scriptsRes, conversationsRes].find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (failure) throw failure.reason;

      if (kpisRes.status === "fulfilled") {
        setKpis(kpisRes.value);
      }
      if (scriptsRes.status === "fulfilled") {
        setScriptsDisponiveis(scriptsRes.value);
      }
      if (conversationsRes.status === "fulfilled") {
        const mapped = conversationsRes.value.map((conversation: WaConversa): ContatoConversa => ({
          id: conversation.id,
          numero: conversation.numero,
          nome:
            conversation.nome_contato ||
            formatarNumeroWhatsapp(conversation.numero) ||
            conversation.numero,
          avatar: conversation.avatar_url || undefined,
          ultimaMensagem: conversation.ultima || "",
          horario: new Date(conversation.ultima_em).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          naoLidas: conversation.nao_lidas,
          statusAtendimento:
            conversation.status === "archived" || conversation.instancia?.arquivada
              ? "arquivada"
              : conversation.status === "completed"
                ? "concluida"
                : conversation.status === "waiting_contact" ||
                    conversation.status === "waiting_agent"
                  ? "aguardando"
                  : conversation.status === "in_progress"
                    ? "em_atendimento"
                    : "nao_atribuida",
          statusComercial: "Lead",
          pipelineEtapa: "Novo Lead",
          responsavel: { nome: "Equipe", avatar: "" },
          tags: [],
          email: "",
          empresa: "",
          cargo: "",
          origem: "WhatsApp",
          dataCadastro: new Date(conversation.ultima_em).toLocaleDateString("pt-BR"),
          online: false,
          notas: [],
          interacoes: [],
          mensagens: [],
          leadId: conversation.lead_id ?? undefined,
          assignedTo: conversation.assigned_to ?? undefined,
          chip: conversation.instancia,
        }));
        setContatos((anteriores) => mesclarListaComDetalhe(anteriores, mapped));
        setListaCarregada(true);
        try {
          const avatars = await sincronizarAvataresConversas(
            mapped.map((contact) => contact.id),
            false,
            signal,
          );
          if (signal?.aborted) return;
          setContatos((current) =>
            current.map((contact) => ({
              ...contact,
              avatar: avatars[contact.id] || contact.avatar,
            })),
          );
        } catch (error) {
          if (!signal?.aborted) console.warn("Falha ao sincronizar fotos dos contatos", error);
        }
      }
    } catch (error) {
      if (signal?.aborted) return;
      console.error("Falha ao carregar conversas WhatsApp", error);
      throw error;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void carregarDadosIniciais(controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [carregarDadosIniciais]);

  useEffect(() => {
    void getActiveOrganizationContext()
      .then(async (organization) => {
        setUsuarioAtualId(organization.userId);
        return listarMembrosDaOrg(organization.orgId);
      })
      .then(setMembros)
      .catch((error) => console.error("Falha ao carregar responsáveis", error));
  }, []);

  const carregarDetalhes = useCallback(
    async (conversationId: string, signal?: AbortSignal) => {
      try {
        const snapshot = await consultarConversasWa(conversationId, 0, 200, signal);
        if (signal?.aborted) return;
        setPapelAtual(snapshot.role);
        setChipsAtivos(snapshot.chips_ativos ?? []);
        const operacoesNoServidor = new Set(
          snapshot.messages.flatMap((message) =>
            message.client_operation_id ? [message.client_operation_id] : [],
          ),
        );
        setEnviosLocais((locais) =>
          locais.filter((local) => !operacoesNoServidor.has(local.operationId)),
        );
        const statusMap: Record<string, MensagemChat["statusEnvio"]> = {
          pending: "pendente",
          sent: "enviado",
          delivered: "entregue",
          read: "lido",
          failed: "falha",
          uncertain: "incerto",
          received: "entregue",
        };
        const lead = snapshot.lead ?? {};
        const persistedTags = snapshot.tags
          .map((item) => {
            const relation = item.wa_etiquetas;
            const tag = Array.isArray(relation) ? relation[0] : relation;
            return tag && typeof tag === "object" ? (tag as Record<string, unknown>) : null;
          })
          .filter((tag): tag is Record<string, unknown> => Boolean(tag));
        const tags = persistedTags.map((tag) => String(tag.name ?? "")).filter(Boolean);
        setTagIds(
          Object.fromEntries(persistedTags.map((tag) => [String(tag.name), String(tag.id)])),
        );
        setContatos((previous) =>
          previous.map((contact) =>
            contact.id !== conversationId
              ? contact
              : {
                  ...contact,
                  nome: String(lead.owner_name ?? lead.business_name ?? contact.nome),
                  email: String(lead.email ?? ""),
                  empresa: String(lead.business_name ?? ""),
                  cargo: String(lead.cargo ?? ""),
                  statusComercial: crmStatusFromLead(lead.status),
                  pipelineEtapa: pipelineFromLead(lead.status),
                  proposal: snapshot.proposal
                    ? {
                        id: snapshot.proposal.id,
                        assunto: snapshot.proposal.assunto,
                        valor: snapshot.proposal.valor,
                        status: snapshot.proposal.status,
                      }
                    : undefined,
                  tags,
                  notas: snapshot.notes.map((note) => ({
                    id: note.id,
                    texto: note.body,
                    autor:
                      membros.find((member) => member.user_id === note.author_id)?.nome ||
                      membros.find((member) => member.user_id === note.author_id)?.email ||
                      note.author_id,
                    horario: new Date(note.created_at).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                  })),
                  interacoes: snapshot.events.map((event) => ({
                    id: event.id,
                    tipo: "status" as const,
                    titulo: event.event_type,
                    subtitulo: "Evento registrado na conversa",
                    horario: new Date(event.occurred_at).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                    cor: "blue" as const,
                  })),
                  mensagens: snapshot.messages.map((message: WaMensagem) => ({
                    id: message.id,
                    direcao: message.direcao === "out" ? "out" : "in",
                    texto: textoDaMensagem(message),
                    midia:
                      message.tipo === "image" || message.tipo === "audio"
                        ? { tipo: message.tipo, url: message.media_signed_url ?? null }
                        : undefined,
                    horario: new Date(
                      message.provider_occurred_at ?? message.criado_em,
                    ).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
                    statusEnvio: statusMap[message.status],
                    operationId: message.client_operation_id ?? undefined,
                  })),
                },
          ),
        );
      } catch (error) {
        if (signal?.aborted) return;
        console.error("Falha ao carregar detalhes da conversa", error);
        toast.error("Não foi possível atualizar esta conversa.");
        throw error;
      }
    },
    [membros],
  );

  useEffect(() => {
    if (!contatoAtivoId) return;
    const controller = new AbortController();
    void carregarDetalhes(contatoAtivoId, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [carregarDetalhes, contatoAtivoId]);

  // Scroll automático ao fim do chat
  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensagensExibidas.length]);

  // Supabase Realtime Subscription para novas mensagens recebidas
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let polling: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let fallbackActive = false;
    let inFlight = false;
    let failures = 0;
    let authenticationSuspended = false;
    const controller = new AbortController();
    const stopFallback = () => {
      fallbackActive = false;
      if (polling) clearTimeout(polling);
      polling = null;
    };
    const scheduleFallback = () => {
      if (!fallbackActive || cancelled || authenticationSuspended || polling) return;
      const delay = Math.min(FALLBACK_BASE_DELAY_MS * 2 ** failures, 120_000);
      polling = setTimeout(refresh, delay);
    };
    const refresh = async () => {
      polling = null;
      if (cancelled || authenticationSuspended || inFlight) return;
      inFlight = true;
      try {
        await Promise.all([
          carregarDadosIniciais(controller.signal),
          contatoAtivoId ? carregarDetalhes(contatoAtivoId, controller.signal) : Promise.resolve(),
        ]);
        failures = 0;
      } catch (error) {
        failures += 1;
        if (isWhatsappAuthorizationError(error) || failures >= MAX_FALLBACK_FAILURES) {
          authenticationSuspended = true;
          stopFallback();
        }
      } finally {
        inFlight = false;
      }
      scheduleFallback();
    };
    const startFallback = () => {
      if (fallbackActive || authenticationSuspended) return;
      fallbackActive = true;
      scheduleFallback();
    };
    void getActiveOrganizationContext().then((context) => {
      if (cancelled) return;
      channel = supabase
        .channel(`wa_inbox_realtime:${context.orgId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "wa_mensagens",
            filter: `org_id=eq.${context.orgId}`,
          },
          refresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "wa_conversas",
            filter: `org_id=eq.${context.orgId}`,
          },
          refresh,
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") stopFallback();
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            startFallback();
          }
        });
    });

    return () => {
      cancelled = true;
      controller.abort();
      stopFallback();
      if (channel) supabase.removeChannel(channel);
    };
  }, [carregarDadosIniciais, carregarDetalhes, contatoAtivoId]);

  useEffect(() => {
    const aoMudarVisibilidade = () => setAbaVisivel(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => document.removeEventListener("visibilitychange", aoMudarVisibilidade);
  }, []);

  // Conversa ABERTA e com a aba visível: as mensagens que chegam nela contam como vistas. Sem isso
  // o contador continuava subindo (e o selo ficava) em uma conversa que o atendente está lendo.
  useEffect(() => {
    const chave = leituraAutomatica({
      conversaAbertaId: contatoAtivo?.id ?? null,
      naoLidas: contatoAtivo?.naoLidas ?? 0,
      abaVisivel,
      ultimaChaveEnviada: leituraEnviadaRef.current,
    });
    if (!contatoAtivo || !chave) return;
    leituraEnviadaRef.current = chave;
    const lidas = contatoAtivo.naoLidas;
    const conversaId = contatoAtivo.id;
    setContatos((prev) =>
      prev.map((item) => (item.id === conversaId ? { ...item, naoLidas: 0 } : item)),
    );
    setKpis((atual) => ({ ...atual, naoLidas: Math.max(0, atual.naoLidas - lidas) }));
    void marcarConversaLida(conversaId).catch(() => {
      leituraEnviadaRef.current = null;
    });
  }, [contatoAtivo, abaVisivel]);

  // Selecionar conversa
  const selecionarContato = useCallback((c: ContatoConversa) => {
    setContatoAtivoId(c.id);
    setViewMobile("chat");

    // Zera contador de não lidas localmente e no banco
    if (c.naoLidas > 0) {
      setContatos((prev) =>
        prev.map((item) => (item.id === c.id ? { ...item, naoLidas: 0 } : item)),
      );
      void marcarConversaLida(c.id).catch(() => {
        toast.error("Não foi possível marcar a conversa como lida.");
      });
    }
  }, []);

  // Enviar Mensagem
  const trocarNumero = async () => {
    if (!contatoAtivo || !numeroEscolhido || trocandoNumero) return;
    setTrocandoNumero(true);
    try {
      await trocarNumeroConversaWa(contatoAtivo.id, numeroEscolhido);
      setNumeroEscolhido("");
      toast.success("Pronto. Esta conversa agora continua pelo número escolhido.");
      await carregarDetalhes(contatoAtivo.id).catch(() => undefined);
      await carregarDadosIniciais().catch(() => undefined);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível trocar o número desta conversa.",
      );
    } finally {
      setTrocandoNumero(false);
    }
  };

  const enviarMensagem = async () => {
    // Número original removido: só envia depois de escolher por qual número continuar.
    if (!contatoAtivo || enviandoRef.current || contatoAtivo.chip?.arquivada) return;
    const texto = textoMensagem.trim();
    if (!texto) return;

    enviandoRef.current = true;
    setEnviando(true);
    setErroEnvio(null);
    setEnvioNaoConfirmado(null);
    const conversaId = contatoAtivo.id;
    const operacao = escolherOperacaoEnvio(operacaoEnvioRef.current, conversaId, texto, () =>
      crypto.randomUUID(),
    );
    operacaoEnvioRef.current = operacao;
    const operationId = operacao.operationId;
    const atualizarLocal = (statusEnvio: EnvioLocal["statusEnvio"]) =>
      setEnviosLocais((locais) =>
        locais.map((local) =>
          local.operationId === operationId ? { ...local, statusEnvio } : local,
        ),
      );
    // Balão imediato (relógio) — o servidor o substitui pelo registro real com o mesmo operationId.
    setEnviosLocais((locais) => [
      ...locais.filter((local) => local.operationId !== operationId),
      {
        operationId,
        conversaId,
        texto,
        horario: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
        statusEnvio: "pendente",
      },
    ]);

    try {
      const desfecho = await enviarRespostaConversa(conversaId, texto, operationId);
      if (desfecho.tipo === "confirmado") {
        // Só limpa o texto depois que o backend CONFIRMOU o registro e o envio. A confirmação
        // aparece no próprio balão (1 check); entrega e leitura chegam depois pelo WhatsApp.
        operacaoEnvioRef.current = null;
        // Quem digitou a próxima mensagem enquanto esta saía não perde o começo dela: só tira
        // o que acabou de ser enviado.
        setTextoMensagem((atual) => {
          const corrente = atual.trim();
          return corrente.startsWith(texto) ? corrente.slice(texto.length).trimStart() : atual;
        });
        atualizarLocal(
          desfecho.resultado.status === "read"
            ? "lido"
            : desfecho.resultado.status === "delivered"
              ? "entregue"
              : "enviado",
        );
      } else if (desfecho.tipo === "recusado") {
        // Nada saiu: a próxima tentativa é uma nova operação.
        operacaoEnvioRef.current = null;
        setErroEnvio(desfecho.mensagem);
        if (desfecho.resultado) atualizarLocal("falha");
        else
          setEnviosLocais((locais) => locais.filter((local) => local.operationId !== operationId));
      } else {
        // Pode ter saído: mantém texto e operação. Nunca reenvia sozinho.
        setEnvioNaoConfirmado(desfecho.mensagem);
        atualizarLocal("incerto");
      }
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
      textareaRef.current?.focus();
    }
    // Atualiza só ESTA conversa, em segundo plano. A lista inteira é atualizada pelo Realtime
    // (mudança em wa_conversas); recarregá-la aqui mantinha "Enviando…" na tela por vários segundos.
    void carregarDetalhes(conversaId).catch(() => undefined);
  };

  // Resposta Rápida (Script)
  const aplicarScript = (script: WaScript) => {
    if (!contatoAtivo || !script.mensagem) return;
    // Substitui variáveis do template: {nome}, {empresa}
    const primeiroNome = contatoAtivo.nome.split(" ")[0];
    // Chaves duplas primeiro: trocar só a simples deixaria "{Carlos}" na mensagem.
    const textoResolvido = script.mensagem
      .replace(/{{nome}}/gi, primeiroNome)
      .replace(/{nome}/gi, primeiroNome)
      .replace(/{{empresa}}/gi, contatoAtivo.empresa || "sua empresa")
      .replace(/{empresa}/gi, contatoAtivo.empresa || "sua empresa");

    setTextoMensagem(textoResolvido);
    setComposerTab("mensagem");
    textareaRef.current?.focus();
    toast.success(`Script "${script.nome}" carregado na composição.`);
    // Uso real persistido no banco (alimenta o ranking e os indicadores da tela de Scripts).
    void registrarUsoScriptWa(script.id);
  };

  // Marcar como Cliente
  const marcarComoCliente = async () => {
    if (!contatoAtivo) return;
    try {
      let leadId = contatoAtivo.leadId;
      if (!leadId) {
        const conversation = await acaoConversaWa(contatoAtivo.id, "create_lead");
        leadId = typeof conversation?.lead_id === "string" ? conversation.lead_id : undefined;
      }
      if (!leadId || !(await atualizarLeadCrm(leadId, { status: "won" }))) {
        throw new Error("CRM update failed");
      }
      await carregarDetalhes(contatoAtivo.id);
      setContatos((prev) =>
        prev.map((c) =>
          c.id === contatoAtivo.id
            ? { ...c, leadId, statusComercial: "Cliente", pipelineEtapa: "Fechado" }
            : c,
        ),
      );
      toast.success(`🎉 ${contatoAtivo.nome} marcado como Cliente!`);
    } catch (error) {
      console.error("Falha ao marcar contato como cliente", error);
      toast.error("Não foi possível atualizar o cliente no CRM.");
    }
  };

  const criarLeadNoCrm = async () => {
    if (!contatoAtivo || contatoAtivo.leadId) return;
    try {
      const conversation = await acaoConversaWa(contatoAtivo.id, "create_lead");
      const leadId = typeof conversation?.lead_id === "string" ? conversation.lead_id : undefined;
      setContatos((previous) =>
        previous.map((contact) =>
          contact.id === contatoAtivo.id ? { ...contact, leadId } : contact,
        ),
      );
      await carregarDetalhes(contatoAtivo.id);
      toast.success("Lead criado e vinculado ao CRM.", {
        duration: 9000,
        action: {
          label: "Ver no pipeline",
          onClick: () =>
            window.location.assign(dashboardUrlForSection(window.location.href, "pipeline")),
        },
      });
    } catch {
      toast.error("Não foi possível criar ou vincular o lead.");
    }
  };

  const abrirVinculacaoLead = async () => {
    setModalVincularLead(true);
    setCarregandoLeads(true);
    try {
      setLeadsVinculaveis(await listarLeadsVinculaveisWa());
    } catch {
      toast.error("Não foi possível carregar os leads do CRM.");
    } finally {
      setCarregandoLeads(false);
    }
  };

  const vincularLeadExistente = async (leadId: string) => {
    if (!contatoAtivo) return;
    try {
      await acaoConversaWa(contatoAtivo.id, "link_lead", { lead_id: leadId });
      setModalVincularLead(false);
      setBuscaLead("");
      await carregarDadosIniciais();
      await carregarDetalhes(contatoAtivo.id);
      toast.success("Lead existente vinculado à conversa.");
    } catch {
      toast.error("Não foi possível vincular este lead.");
    }
  };

  const leadsVinculaveisFiltrados = useMemo(() => {
    const term = buscaLead.trim().toLocaleLowerCase("pt-BR");
    if (!term) return leadsVinculaveis;
    return leadsVinculaveis.filter((lead) =>
      [lead.business_name, lead.owner_name, lead.phone, lead.whatsapp, lead.email].some((value) =>
        value?.toLocaleLowerCase("pt-BR").includes(term),
      ),
    );
  }, [buscaLead, leadsVinculaveis]);

  const assumirAtendimento = async () => {
    if (!contatoAtivo) return;
    try {
      const conversation = await acaoConversaWa(contatoAtivo.id, "claim");
      const assignedTo =
        typeof conversation?.assigned_to === "string" ? conversation.assigned_to : undefined;
      setContatos((previous) =>
        previous.map((contact) =>
          contact.id === contatoAtivo.id
            ? { ...contact, assignedTo, statusAtendimento: "em_atendimento" }
            : contact,
        ),
      );
      toast.success("Atendimento assumido.");
    } catch {
      toast.error("Esta conversa já foi assumida ou você não possui permissão.");
    }
  };

  const transferirAtendimento = async (userId: string) => {
    if (!contatoAtivo || !userId) return;
    try {
      await acaoConversaWa(contatoAtivo.id, "transfer", { user_id: userId });
      setContatos((previous) =>
        previous.map((contact) =>
          contact.id === contatoAtivo.id
            ? { ...contact, assignedTo: userId, statusAtendimento: "em_atendimento" }
            : contact,
        ),
      );
      toast.success("Atendimento transferido.");
    } catch {
      toast.error("Não foi possível transferir o atendimento.");
    }
  };

  // Arquivar Conversa
  const arquivarConversa = async () => {
    if (!contatoAtivo) return;
    try {
      await acaoConversaWa(contatoAtivo.id, "set_status", { status: "archived" });
      setContatos((prev) =>
        prev.map((c) => (c.id === contatoAtivo.id ? { ...c, statusAtendimento: "arquivada" } : c)),
      );
      toast.success(`Conversa de ${contatoAtivo.nome} arquivada.`);
    } catch {
      toast.error("Não foi possível arquivar a conversa.");
    }
  };

  // Abrir modal de edição de contato
  const abrirModalEditar = () => {
    if (!contatoAtivo) return;
    setEditNome(contatoAtivo.nome);
    setEditEmail(contatoAtivo.email);
    setEditEmpresa(contatoAtivo.empresa);
    setEditCargo(contatoAtivo.cargo);
    setEditTelefone(contatoAtivo.numero);
    setModalEditarContato(true);
  };

  // Salvar Edição do Contato
  const salvarEdicaoContato = async () => {
    if (!contatoAtivo) return;
    if (!contatoAtivo.leadId) {
      toast.info("Crie o lead no CRM antes de editar seus dados.");
      return;
    }
    try {
      const updated = await atualizarLeadCrm(contatoAtivo.leadId, {
        owner_name: editNome,
        email: editEmail,
        business_name: editEmpresa,
        cargo: editCargo,
        phone: editTelefone,
      });
      if (!updated) throw new Error("CRM update failed");
      await carregarDetalhes(contatoAtivo.id);
      setModalEditarContato(false);
      toast.success("Dados do contato atualizados com sucesso.");
    } catch {
      toast.error("Não foi possível atualizar os dados no CRM.");
    }
  };

  // Adicionar Nota
  const salvarNovaNota = async () => {
    if (!contatoAtivo || !novaNotaTexto.trim()) return;
    try {
      await acaoConversaWa(contatoAtivo.id, "add_note", { body: novaNotaTexto.trim() });
      setNovaNotaTexto("");
      setModalAdicionarNota(false);
      await carregarDetalhes(contatoAtivo.id);
      toast.success("Nota salva com sucesso.");
    } catch {
      toast.error("Não foi possível salvar a nota.");
    }
  };

  // Adicionar Tag
  const adicionarTag = async () => {
    if (!contatoAtivo || !novaTagTexto.trim()) return;
    const tagFormatada = novaTagTexto.trim();
    if (contatoAtivo.tags.includes(tagFormatada)) {
      toast.info("Esta etiqueta já existe no contato.");
      return;
    }
    try {
      await acaoConversaWa(contatoAtivo.id, "add_tag", { name: tagFormatada, color: "#64748b" });
      setNovaTagTexto("");
      setMostrarInputTag(false);
      await carregarDetalhes(contatoAtivo.id);
      toast.success(`Etiqueta "${tagFormatada}" aplicada.`);
    } catch {
      toast.error("Não foi possível aplicar a etiqueta.");
    }
  };

  // Remover Tag
  const removerTag = async (tagParaRemover: string) => {
    if (!contatoAtivo) return;
    const tagId = tagIds[tagParaRemover];
    if (!tagId) return;
    try {
      await acaoConversaWa(contatoAtivo.id, "remove_tag", { tag_id: tagId });
      await carregarDetalhes(contatoAtivo.id);
      toast.success(`Etiqueta "${tagParaRemover}" removida.`);
    } catch {
      toast.error("Não foi possível remover a etiqueta.");
    }
  };

  // Alterar Status Comercial (Lead, Em qualificação, etc.)
  const alterarStatusComercial = async (novoStatus: StatusComercial) => {
    if (!contatoAtivo) return;
    if (!contatoAtivo.leadId) {
      toast.info("Crie o lead no CRM antes de alterar o status comercial.");
      return;
    }
    const statusMap: Record<StatusComercial, string> = {
      Lead: "new",
      "Em qualificação": "enriched",
      Proposta: "proposta_enviada",
      Negociação: "responded",
      Cliente: "won",
      Perdido: "lost",
    };
    if (!(await atualizarLeadCrm(contatoAtivo.leadId, { status: statusMap[novoStatus] }))) {
      toast.error("Não foi possível atualizar o status no CRM.");
      return;
    }
    setContatos((prev) =>
      prev.map((c) => (c.id === contatoAtivo.id ? { ...c, statusComercial: novoStatus } : c)),
    );
    toast.success(`Status comercial alterado para "${novoStatus}".`);
  };

  // Alterar Pipeline Etapa
  const alterarPipelineEtapa = async (novaEtapa: PipelineEtapa) => {
    if (!contatoAtivo) return;
    if (!contatoAtivo.leadId) {
      toast.info("Crie o lead no CRM antes de alterar o pipeline.");
      return;
    }
    const statusMap: Record<PipelineEtapa, string> = {
      "Novo Lead": "new",
      "Em Contato": "contacted",
      Qualificação: "enriched",
      Proposta: "proposta_enviada",
      Negociação: "meeting",
      Fechado: "won",
      "Não qualificado": "lost",
    };
    if (!(await atualizarLeadCrm(contatoAtivo.leadId, { status: statusMap[novaEtapa] }))) {
      toast.error("Não foi possível atualizar o pipeline.");
      return;
    }
    setContatos((prev) =>
      prev.map((c) => (c.id === contatoAtivo.id ? { ...c, pipelineEtapa: novaEtapa } : c)),
    );
    toast.success(`Pipeline atualizado para "${novaEtapa}".`);
  };

  // Inserir Emoji rápido
  const inserirEmoji = (emoji: string) => {
    setTextoMensagem((prev) => prev + emoji);
    setMostrarEmojis(false);
    textareaRef.current?.focus();
  };

  const enviarMidia = async (arquivo: File | undefined, tipo: "image" | "audio") => {
    if (!arquivo || !contatoAtivo || enviandoRef.current || contatoAtivo.chip?.arquivada) return;
    if (!arquivo.type.startsWith(`${tipo}/`)) {
      toast.error(tipo === "image" ? "Escolha uma imagem." : "Escolha um arquivo de áudio.");
      return;
    }
    if (arquivo.size > 12 * 1024 * 1024) {
      toast.error("O arquivo passa de 12 MB.");
      return;
    }
    enviandoRef.current = true;
    setEnviando(true);
    setErroEnvio(null);
    const conversaId = contatoAtivo.id;
    try {
      const resultado = await enviarMidiaConversa(conversaId, arquivo, textoMensagem.trim());
      setModalAnexo(false);
      if (resultado.ok) {
        if (tipo === "image") setTextoMensagem("");
        toast.success(tipo === "image" ? "Foto enviada." : "Áudio enviado.");
      } else {
        toast.error(
          resultado.error ?? "O WhatsApp não confirmou o envio. Confira antes de repetir.",
        );
      }
    } catch (error) {
      setErroEnvio(error instanceof Error ? error.message : "Não foi possível enviar o arquivo.");
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar o arquivo.");
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
      void carregarDetalhes(conversaId).catch(() => undefined);
    }
  };

  const etiquetasDisponiveis = useMemo(
    () => Array.from(new Set(contatos.flatMap((contact) => contact.tags))).sort(),
    [contatos],
  );

  // Filtragem da Lista de Conversas
  const atuais = contatos.filter((c) => c.statusAtendimento !== "arquivada");
  const contatosFiltrados = useMemo(() => {
    return contatos.filter((c) => {
      // Histórico arquivado só aparece na aba própria.
      if ((c.statusAtendimento === "arquivada") !== (tabFiltro === "arquivadas")) return false;
      // Filtro de Tabs
      if (tabFiltro === "nao_lidas" && c.naoLidas === 0) return false;
      if (tabFiltro === "em_atendimento" && c.statusAtendimento !== "em_atendimento") return false;
      if (tabFiltro === "minhas" && c.assignedTo !== usuarioAtualId) return false;
      if (tabFiltro === "nao_atribuidas" && c.assignedTo) return false;
      if (tabFiltro === "aguardando" && c.statusAtendimento !== "aguardando") return false;
      if (tabFiltro === "concluidas" && c.statusAtendimento !== "concluida") return false;

      // Filtro de Tag
      if (filtroTag && !c.tags.includes(filtroTag)) return false;

      // Filtro de Busca
      if (busca.trim()) {
        const termo = busca.toLowerCase();
        const matchNome = c.nome.toLowerCase().includes(termo);
        const digitos = termo.replace(/\D/g, "");
        const matchNumero =
          c.numero.toLowerCase().includes(termo) ||
          (digitos.length > 3 &&
            String(formatarNumeroWhatsapp(c.numero)).replace(/\D/g, "").includes(digitos));
        const matchEmpresa = c.empresa.toLowerCase().includes(termo);
        const matchMensagem = c.ultimaMensagem.toLowerCase().includes(termo);
        return matchNome || matchNumero || matchEmpresa || matchMensagem;
      }

      return true;
    });
  }, [contatos, tabFiltro, filtroTag, busca, usuarioAtualId]);

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-200">
      {/* ======================================================== */}
      {/* 1. SEIS CARDS DE INDICADORES / KPIS (ETAPA 4 DO PROMPT)  */}
      {/* ======================================================== */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* KPI 1: Conversas ativas */}
        <div className="flex items-center gap-3.5 rounded-xl border border-[#1b2334] bg-[#0c101a]/95 p-3.5 shadow-sm transition-all hover:border-emerald-500/30">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold tracking-tight text-white">
              {total(kpis.conversasAtivas)}
            </div>
            <div className="truncate text-xs font-medium text-home-muted">Conversas ativas</div>
          </div>
        </div>

        {/* KPI 2: Não lidas */}
        <div className="flex items-center gap-3.5 rounded-xl border border-[#1b2334] bg-[#0c101a]/95 p-3.5 shadow-sm transition-all hover:border-rose-500/30">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400">
            <CircleDot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold tracking-tight text-white">{total(kpis.naoLidas)}</div>
            <div className="truncate text-xs font-medium text-home-muted">Não lidas</div>
          </div>
        </div>

        {/* KPI 3: Aguardando resposta */}
        <div className="flex items-center gap-3.5 rounded-xl border border-[#1b2334] bg-[#0c101a]/95 p-3.5 shadow-sm transition-all hover:border-amber-500/30">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400">
            <Clock className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold tracking-tight text-white">
              {total(kpis.aguardandoResposta)}
            </div>
            <div className="truncate text-xs font-medium text-home-muted">Aguardando resposta</div>
          </div>
        </div>

        {/* KPI 4: Em atendimento */}
        <div className="flex items-center gap-3.5 rounded-xl border border-[#1b2334] bg-[#0c101a]/95 p-3.5 shadow-sm transition-all hover:border-blue-500/30">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-500/20 bg-blue-500/10 text-blue-400">
            <UserCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold tracking-tight text-white">{total(kpis.emAtendimento)}</div>
            <div className="truncate text-xs font-medium text-home-muted">Em atendimento</div>
          </div>
        </div>

        {/* KPI 5: Novos contatos */}
        <div className="flex items-center gap-3.5 rounded-xl border border-[#1b2334] bg-[#0c101a]/95 p-3.5 shadow-sm transition-all hover:border-emerald-500/30">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
            <UserPlus className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold tracking-tight text-white">{total(kpis.novosContatos)}</div>
            <div className="truncate text-xs font-medium text-home-muted">Novos contatos</div>
          </div>
        </div>

        {/* KPI 6: Fechamentos hoje */}
        <div className="flex items-center gap-3.5 rounded-xl border border-[#1b2334] bg-[#0c101a]/95 p-3.5 shadow-sm transition-all hover:border-emerald-500/30">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold tracking-tight text-white">
              {total(kpis.fechamentosHoje)}
            </div>
            <div className="truncate text-xs font-medium text-home-muted">Fechamentos hoje</div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 2. LAYOUT PRINCIPAL DE 3 COLUNAS (ETAPAS 5, 6 E 11)       */}
      {/* ======================================================== */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 h-[calc(100vh-270px)] min-h-[660px]">
        {/* ======================================================== */}
        {/* COLUNA ESQUERDA: LISTA DE CONVERSAS (Lg: col-span-3)     */}
        {/* ======================================================== */}
        <div
          className={cn(
            "flex flex-col rounded-2xl border border-[#1b2334] bg-[#0c101a] overflow-hidden shadow-xl lg:col-span-3 xl:col-span-3",
            viewMobile !== "lista" && "hidden lg:flex",
          )}
        >
          {/* Top Bar: Busca e Filtro */}
          <div className="p-3.5 border-b border-[#1b2334] space-y-3">
            <div className="flex items-center gap-2">
              <AjudaTip id="conversas-lista" />
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-home-muted" />
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar conversas, contatos ou mensagens..."
                  className="h-9 w-full rounded-xl border-[#1b2334] bg-[#111723] pl-9 pr-7 text-xs text-white placeholder:text-home-muted/60 focus-visible:ring-1 focus-visible:ring-home-orange"
                />
                {busca && (
                  <button
                    onClick={() => setBusca("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-home-muted hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Botão de Filtro */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuFiltroAberto(!menuFiltroAberto)}
                  title="Filtros"
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-xl border border-[#1b2334] bg-[#111723] text-home-muted transition-all hover:border-white/20 hover:text-white",
                    filtroTag && "border-home-orange text-home-orange",
                  )}
                >
                  <Filter className="h-4 w-4" />
                </button>

                {/* Popover de Filtros */}
                {menuFiltroAberto && (
                  <div className="absolute right-0 top-11 z-50 w-52 rounded-xl border border-[#1b2334] bg-[#111723] p-2 shadow-2xl animate-in fade-in zoom-in-95">
                    <div className="px-2 py-1 text-[11px] font-bold text-home-muted uppercase tracking-wider">
                      Filtrar por etiqueta
                    </div>
                    <button
                      onClick={() => {
                        setFiltroTag(null);
                        setMenuFiltroAberto(false);
                      }}
                      className={cn(
                        "w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors",
                        filtroTag === null
                          ? "text-home-orange font-bold bg-white/5"
                          : "text-white hover:bg-white/5",
                      )}
                    >
                      Todas as etiquetas
                    </button>
                    {etiquetasDisponiveis.map((tag) => (
                      <button
                        key={tag}
                        onClick={() => {
                          setFiltroTag(tag);
                          setMenuFiltroAberto(false);
                        }}
                        className={cn(
                          "w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors",
                          filtroTag === tag
                            ? "text-home-orange font-bold bg-white/5"
                            : "text-white hover:bg-white/5",
                        )}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Status Pills / Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              <button
                type="button"
                onClick={() => setTabFiltro("todas")}
                className={cn(
                  "rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
                  tabFiltro === "todas"
                    ? "border border-home-orange text-home-orange bg-home-orange/10 shadow-[0_0_12px_rgba(255,98,0,0.2)]"
                    : "border border-transparent bg-[#111723] text-home-muted hover:text-white",
                )}
              >
                {listaCarregada ? <>Todas ({atuais.length})</> : "Todas (…)"}
              </button>
              <button
                type="button"
                onClick={() => setTabFiltro("nao_lidas")}
                className={cn(
                  "rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
                  tabFiltro === "nao_lidas"
                    ? "border border-home-orange text-home-orange bg-home-orange/10 shadow-[0_0_12px_rgba(255,98,0,0.2)]"
                    : "border border-transparent bg-[#111723] text-home-muted hover:text-white",
                )}
              >
                Não lidas ({total(atuais.filter((c) => c.naoLidas > 0).length)})
              </button>
              <button
                type="button"
                onClick={() => setTabFiltro("em_atendimento")}
                className={cn(
                  "rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
                  tabFiltro === "em_atendimento"
                    ? "border border-home-orange text-home-orange bg-home-orange/10 shadow-[0_0_12px_rgba(255,98,0,0.2)]"
                    : "border border-transparent bg-[#111723] text-home-muted hover:text-white",
                )}
              >
                Em atendimento (
                {total(atuais.filter((c) => c.statusAtendimento === "em_atendimento").length)})
              </button>
              {(
                [
                  [
                    "minhas",
                    `Minhas (${total(atuais.filter((c) => c.assignedTo === usuarioAtualId).length)})`,
                  ],
                  [
                    "nao_atribuidas",
                    `Não atribuídas (${total(atuais.filter((c) => !c.assignedTo).length)})`,
                  ],
                  [
                    "aguardando",
                    `Aguardando (${total(atuais.filter((c) => c.statusAtendimento === "aguardando").length)})`,
                  ],
                  [
                    "arquivadas",
                    `Arquivadas (${total(contatos.length - atuais.length)})`,
                  ],
                  [
                    "concluidas",
                    `Concluídas (${total(atuais.filter((c) => c.statusAtendimento === "concluida").length)})`,
                  ],
                ] as Array<[FiltroConversa, string]>
              ).map(([filter, label]) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setTabFiltro(filter)}
                  className={cn(
                    "rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
                    tabFiltro === filter
                      ? "border border-home-orange text-home-orange bg-home-orange/10 shadow-[0_0_12px_rgba(255,98,0,0.2)]"
                      : "border border-transparent bg-[#111723] text-home-muted hover:text-white",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Lista Rolável de Contatos */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1 scrollbar-thin scrollbar-thumb-white/10">
            {contatosFiltrados.length === 0 ? (
              <div className="p-8 text-center text-xs text-home-muted">
                {listaCarregada
                  ? "Nenhuma conversa encontrada para o filtro atual."
                  : "Carregando conversas..."}
              </div>
            ) : (
              contatosFiltrados.map((c) => {
                const ativo = c.id === contatoAtivoId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selecionarContato(c)}
                    className={cn(
                      "group relative flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-all",
                      ativo
                        ? "border border-home-orange bg-[#131926] shadow-sm"
                        : "border border-transparent hover:border-white/5 hover:bg-white/[0.03]",
                    )}
                  >
                    {/* Avatar com badge WhatsApp verde oficial */}
                    <div className="relative shrink-0">
                      <ContactAvatar
                        nome={c.nome}
                        numero={c.numero}
                        src={c.avatar}
                        onError={() => void renovarAvatar(c.id)}
                      />
                      <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#22c55e] text-white ring-2 ring-[#0c101a]">
                        <SiWhatsapp className="h-2 w-2" />
                      </span>
                    </div>

                    {/* Informações centrais */}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={cn(
                              "truncate text-xs font-bold",
                              ativo ? "text-white" : "text-white group-hover:text-white",
                            )}
                          >
                            {c.nome}
                          </span>
                          <span className="text-[#22c55e]">
                            <SiWhatsapp className="h-2.5 w-2.5" />
                          </span>
                        </div>
                        <span className="shrink-0 text-[10px] text-home-muted font-medium">
                          {c.horario}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-home-muted group-hover:text-slate-300">
                          {c.ultimaMensagemTipo === "imagem" && "📷 "}
                          {c.ultimaMensagemTipo === "documento" && "📄 "}
                          {c.ultimaMensagem}
                        </p>

                        {/* Badge de não lidas laranja oficial */}
                        {c.naoLidas > 0 && (
                          <span className="flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-home-orange px-1 text-[10px] font-bold text-white shadow-[0_0_8px_rgba(255,98,0,0.6)]">
                            {c.naoLidas}
                          </span>
                        )}
                      </div>
                      <ChipAtendimentoLinha chip={c.chip} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* ======================================================== */}
        {/* COLUNA CENTRAL: CHAT / THREAD DA CONVERSA (Lg: col-span-5) */}
        {/* ======================================================== */}
        <div
          className={cn(
            "flex flex-col rounded-2xl border border-[#1b2334] bg-[#0c101a] overflow-hidden shadow-xl lg:col-span-5 xl:col-span-6",
            viewMobile !== "chat" && "hidden lg:flex",
          )}
        >
          {contatoAtivo ? (
            <>
              {/* Header do Chat Central */}
              <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#1b2334] bg-[#0c101a] px-4">
                <div className="flex items-center gap-3 min-w-0">
                  {/* Botão Voltar no Mobile */}
                  <button
                    onClick={() => setViewMobile("lista")}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 lg:hidden text-home-muted hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  {/* Avatar do Contato */}
                  <div className="relative shrink-0">
                    <ContactAvatar
                      nome={contatoAtivo.nome}
                      numero={contatoAtivo.numero}
                      src={contatoAtivo.avatar}
                      onError={() => void renovarAvatar(contatoAtivo.id)}
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#22c55e] text-white ring-2 ring-[#0c101a]">
                      <SiWhatsapp className="h-2 w-2" />
                    </span>
                  </div>

                  {/* Nome e Telefone */}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-extrabold text-white">
                        {contatoAtivo.nome}
                      </span>
                      {/* Pill de Status Comercial (Lead v) */}
                      <div className="relative group/status">
                        <button
                          type="button"
                          className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-[#0d2218] px-2 py-0.5 text-[10px] font-semibold text-emerald-400 hover:border-emerald-500/60 transition-all"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          <span>{contatoAtivo.statusComercial}</span>
                          <ChevronDown className="h-2.5 w-2.5 text-emerald-400/80" />
                        </button>
                        <div className="absolute left-0 top-6 z-50 hidden group-hover/status:block w-36 rounded-xl border border-[#1b2334] bg-[#111723] p-1.5 shadow-xl">
                          {(
                            [
                              "Lead",
                              "Em qualificação",
                              "Proposta",
                              "Negociação",
                              "Cliente",
                              "Perdido",
                            ] as StatusComercial[]
                          ).map((st) => (
                            <button
                              key={st}
                              onClick={() => alterarStatusComercial(st)}
                              className="w-full text-left px-2 py-1 text-xs text-white hover:bg-white/5 rounded-lg"
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="text-xs text-home-muted">
                      {formatarNumeroWhatsapp(contatoAtivo.numero) ?? contatoAtivo.numero}
                    </div>
                    <ChipAtendimentoCabecalho chip={contatoAtivo.chip} />
                    <SdrObserverBadge conversaId={contatoAtivo.id} />
                  </div>
                </div>

                {/* Ações do Header: Favorito, Tags, 3 Pontos */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled
                    title="Favoritos ainda não estão disponíveis"
                    className="flex h-8 w-8 cursor-not-allowed items-center justify-center rounded-xl border border-white/10 bg-[#141a26] text-home-muted opacity-50"
                  >
                    <Star className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setMostrarInputTag(!mostrarInputTag)}
                    title="Etiquetas"
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#141a26] text-home-muted transition-all hover:border-white/20 hover:text-white"
                  >
                    <Tag className="h-4 w-4" />
                  </button>

                  {/* Mais opções */}
                  <div className="relative group/more">
                    <button
                      type="button"
                      title="Mais opções"
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#141a26] text-home-muted transition-all hover:border-white/20 hover:text-white"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    <div className="absolute right-0 top-10 z-50 hidden group-hover/more:block w-44 rounded-xl border border-[#1b2334] bg-[#111723] p-1.5 shadow-xl">
                      <button
                        onClick={marcarComoCliente}
                        className="w-full text-left px-2.5 py-1.5 text-xs text-white hover:bg-white/5 rounded-lg flex items-center gap-2"
                      >
                        <UserCheck className="h-3.5 w-3.5 text-home-orange" /> Marcar como cliente
                      </button>
                      <button
                        onClick={arquivarConversa}
                        className="w-full text-left px-2.5 py-1.5 text-xs text-white hover:bg-white/5 rounded-lg flex items-center gap-2"
                      >
                        <Archive className="h-3.5 w-3.5 text-home-muted" /> Arquivar conversa
                      </button>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(contatoAtivo.numero);
                          toast.success("Telefone copiado para a área de transferência.");
                        }}
                        className="w-full text-left px-2.5 py-1.5 text-xs text-white hover:bg-white/5 rounded-lg flex items-center gap-2"
                      >
                        <Phone className="h-3.5 w-3.5 text-home-muted" /> Copiar telefone
                      </button>
                    </div>
                  </div>

                  {/* Botão Ver CRM no Mobile */}
                  <button
                    onClick={() => setViewMobile("crm")}
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#141a26] text-home-muted lg:hidden hover:text-white"
                  >
                    <User className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Input Rápido de Tag no topo se ativado */}
              {mostrarInputTag && (
                <div className="flex items-center gap-2 border-b border-[#1b2334] bg-[#111723] px-4 py-2 animate-in fade-in">
                  <Tag className="h-3.5 w-3.5 text-home-orange" />
                  <Input
                    value={novaTagTexto}
                    onChange={(e) => setNovaTagTexto(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && adicionarTag()}
                    placeholder="Adicionar nova etiqueta (ex: Quente, Restaurante)..."
                    className="h-7 text-xs bg-[#161d2b] border-[#1b2334] text-white"
                  />
                  <Button
                    size="sm"
                    onClick={adicionarTag}
                    className="h-7 px-2.5 text-xs bg-home-orange text-white"
                  >
                    Adicionar
                  </Button>
                </div>
              )}

              {/* Área Rolável de Mensagens (Thread) */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-[#080b12] scrollbar-thin scrollbar-thumb-white/10">
                {/* Separador de Data: "Hoje" */}
                <div className="flex items-center justify-center my-2">
                  <span className="rounded-full border border-white/5 bg-[#141a26] px-3.5 py-1 text-[11px] font-medium text-home-muted shadow-sm">
                    Hoje
                  </span>
                </div>

                {/* Balões de Mensagem */}
                {mensagensExibidas.map((m) => {
                  const ehSaida = m.direcao === "out";
                  return (
                    <div
                      key={m.id}
                      className={cn("flex w-full", ehSaida ? "justify-end" : "justify-start")}
                    >
                      <div
                        className={cn(
                          "relative max-w-[85%] rounded-2xl p-3.5 shadow-md leading-relaxed text-sm",
                          ehSaida
                            ? "rounded-tr-xs bg-[#0e3b2e] border border-emerald-500/20 text-[#e6f4ee]"
                            : "rounded-tl-xs bg-[#151c2a] border border-white/5 text-[#e1e7f0]",
                        )}
                      >
                        {/* Se houver documento/anexo */}
                        {m.anexo && (
                          <div className="mb-2.5 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-[#09261d] p-3 shadow-inner">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white font-black text-xs uppercase shadow-sm">
                              PDF
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="truncate text-xs font-bold text-white">
                                {m.anexo.nome}
                              </div>
                              <div className="text-[11px] text-emerald-300/80">
                                {m.anexo.tamanho}
                              </div>
                            </div>
                            <button
                              onClick={() => toast.success(`Abrindo ${m.anexo?.nome}...`)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 transition-all"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Foto ou áudio (arquivo guardado) */}
                        {m.midia?.tipo === "image" &&
                          (m.midia.url ? (
                            <a href={m.midia.url} target="_blank" rel="noreferrer">
                              <img
                                src={m.midia.url}
                                alt="Foto da conversa"
                                loading="lazy"
                                className="mb-2 max-h-72 max-w-full rounded-xl object-contain"
                              />
                            </a>
                          ) : (
                            <div className="mb-2 text-xs italic text-home-muted">
                              📷 Foto (arquivo não disponível para exibir)
                            </div>
                          ))}
                        {m.midia?.tipo === "audio" &&
                          (m.midia.url ? (
                            <audio
                              controls
                              preload="none"
                              src={m.midia.url}
                              className="mb-2 max-w-full"
                            />
                          ) : (
                            <div className="mb-2 text-xs italic text-home-muted">
                              🎤 Áudio (arquivo não disponível para exibir)
                            </div>
                          ))}

                        {/* Texto da mensagem */}
                        {m.texto ? (
                          <div className="whitespace-pre-wrap break-words">{m.texto}</div>
                        ) : null}

                        {/* Horário e confirmação de entrega */}
                        <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-home-muted/80">
                          <span>{m.horario}</span>
                          {ehSaida && m.statusEnvio === "falha" && (
                            <span
                              className="flex items-center gap-1 text-rose-400"
                              title="O WhatsApp recusou o envio"
                            >
                              <AlertTriangle className="h-3 w-3" /> Falhou
                            </span>
                          )}
                          {ehSaida && m.statusEnvio === "incerto" && (
                            <span
                              className="flex items-center gap-1 text-amber-400"
                              title="O provedor não confirmou o envio. Não reenvie sem verificar."
                            >
                              <AlertTriangle className="h-3 w-3" /> Envio não confirmado
                            </span>
                          )}
                          {ehSaida && m.statusEnvio === "pendente" && (
                            <Clock className="h-3 w-3 text-home-muted" aria-label="Enviando" />
                          )}
                          {ehSaida && m.statusEnvio === "enviado" && (
                            <Check className="h-3 w-3 text-home-muted" aria-label="Enviada" />
                          )}
                          {ehSaida && m.statusEnvio === "entregue" && (
                            <CheckCheck className="h-3 w-3 text-home-muted" aria-label="Entregue" />
                          )}
                          {ehSaida && m.statusEnvio === "lido" && (
                            <CheckCheck className="h-3 w-3 text-sky-400" aria-label="Lida" />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div ref={fimRef} />
              </div>

              {/* ======================================================== */}
              {/* COMPOSER INFERIOR (TABS: MENSAGEM / RESPOSTA RÁPIDA)     */}
              {/* ======================================================== */}
              <div className="border-t border-[#1b2334] bg-[#0c101a] p-3 space-y-2.5">
                {/* Tabs do Composer */}
                <div className="flex items-center gap-4 px-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setComposerTab("mensagem")}
                    className={cn(
                      "font-bold transition-colors pb-0.5",
                      composerTab === "mensagem"
                        ? "text-home-orange border-b-2 border-home-orange"
                        : "text-home-muted hover:text-white",
                    )}
                  >
                    Mensagem
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposerTab("resposta_rapida")}
                    className={cn(
                      "font-bold transition-colors pb-0.5 flex items-center gap-1",
                      composerTab === "resposta_rapida"
                        ? "text-home-orange border-b-2 border-home-orange"
                        : "text-home-muted hover:text-white",
                    )}
                  >
                    <Sparkles className="h-3 w-3" />
                    Resposta rápida
                  </button>
                </div>

                {/* Gaveta de Respostas Rápidas */}
                {composerTab === "resposta_rapida" && (
                  <div className="rounded-xl border border-[#1b2334] bg-[#111723] p-3 space-y-2 animate-in fade-in">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">
                        Escolha um script autorizado
                      </span>
                      <Input
                        value={buscaScript}
                        onChange={(e) => setBuscaScript(e.target.value)}
                        placeholder="Buscar script..."
                        className="h-6 w-36 text-[11px] bg-[#161d2b] border-[#1b2334]"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1.5 scrollbar-thin">
                      {scriptsDisponiveis.length === 0 ? (
                        <div className="text-xs text-home-muted py-2">
                          Nenhum script autorizado salvo.
                        </div>
                      ) : null}

                      {scriptsDisponiveis
                        .filter(
                          (s) =>
                            !buscaScript ||
                            s.nome.toLowerCase().includes(buscaScript.toLowerCase()),
                        )
                        .map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => aplicarScript(s as WaScript)}
                            className="w-full text-left p-2 rounded-lg border border-white/5 bg-[#161d2b] hover:border-home-orange/40 hover:bg-[#1a2233] transition-all"
                          >
                            <div className="text-xs font-bold text-white">{s.nome}</div>
                            <div className="truncate text-[11px] text-home-muted">{s.mensagem}</div>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {/* Popover de Emojis Rápidos */}
                {mostrarEmojis && (
                  <div className="flex items-center gap-2 p-2 rounded-xl border border-[#1b2334] bg-[#111723] animate-in fade-in">
                    {["👋", "😊", "👍", "🙏", "🚀", "💼", "📊", "🤝", "🎯", "✅"].map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => inserirEmoji(em)}
                        className="text-lg hover:scale-125 transition-transform"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                {contatoAtivo.chip?.arquivada && (
                  <div
                    className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5"
                    role="status"
                  >
                    <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />O número que atendia esta
                      conversa foi removido. Escolha por qual número continuar: o histórico é
                      mantido e a troca fica registrada.
                    </p>
                    <div className="flex items-center gap-2">
                      <select
                        value={numeroEscolhido}
                        onChange={(e) => setNumeroEscolhido(e.target.value)}
                        disabled={trocandoNumero || chipsAtivos.length === 0}
                        aria-label="Número para continuar a conversa"
                        className="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#141a26] px-2 text-xs text-white focus:border-home-orange/60 focus:outline-none"
                      >
                        <option value="">
                          {chipsAtivos.length === 0
                            ? "Nenhum número conectado"
                            : "Escolher o número…"}
                        </option>
                        {chipsAtivos.map((chip) => (
                          <option key={chip.id} value={chip.id}>
                            {formatarNumeroWhatsapp(chip.numero) ?? chip.nome} · {chip.nome}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void trocarNumero()}
                        disabled={!numeroEscolhido || trocandoNumero}
                        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-home-orange px-3 text-xs font-semibold text-white transition-all hover:bg-orange-600 disabled:pointer-events-none disabled:opacity-40"
                      >
                        {trocandoNumero ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Continuar por este número
                      </button>
                    </div>
                  </div>
                )}

                {/* Textarea e Toolbar */}
                <div className="relative rounded-xl border border-[#1b2334] bg-[#111723] p-2.5 focus-within:border-home-orange/60 transition-all">
                  <Textarea
                    ref={textareaRef}
                    value={textoMensagem}
                    onChange={(e) => {
                      setTextoMensagem(e.target.value);
                      setErroEnvio(null);
                      if (operacaoEnvioRef.current?.texto !== e.target.value.trim()) {
                        setEnvioNaoConfirmado(null);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void enviarMensagem();
                      }
                    }}
                    placeholder="Digite uma mensagem..."
                    rows={2}
                    className="w-full resize-none border-none bg-transparent p-0 text-xs text-white placeholder:text-home-muted/50 focus-visible:ring-0 leading-relaxed"
                  />

                  {erroEnvio && (
                    <p
                      className="flex items-center gap-1.5 pt-1 text-[11px] text-rose-400"
                      role="alert"
                    >
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      {erroEnvio}
                    </p>
                  )}
                  {envioNaoConfirmado && (
                    <p
                      className="flex items-center gap-1.5 pt-1 text-[11px] text-amber-400"
                      role="status"
                    >
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      {envioNaoConfirmado} Enviar de novo repete a mesma operação, sem duplicar.
                    </p>
                  )}
                  {enviando && (
                    <p className="pt-1 text-[11px] text-home-muted" role="status">
                      Enviando…
                    </p>
                  )}

                  {/* Toolbar Inferior: Emojis, Clips, Imagens, Documentos e Botão Enviar Laranja */}
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5 text-home-muted">
                      <button
                        type="button"
                        onClick={() => setMostrarEmojis(!mostrarEmojis)}
                        title="Inserir emoji"
                        className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white transition-all"
                      >
                        <Smile className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setModalAnexo(true)}
                        title="Anexar arquivo"
                        className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white transition-all"
                      >
                        <Paperclip className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setModalAnexo(true)}
                        title="Enviar imagem"
                        className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white transition-all"
                      >
                        <ImageIcon className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setModalAnexo(true)}
                        title="Enviar documento"
                        className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white transition-all"
                      >
                        <FileText className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Botão de Envio Laranja Vibrante Flow Business */}
                    <button
                      type="button"
                      onClick={() => void enviarMensagem()}
                      disabled={
                        enviando || !textoMensagem.trim() || Boolean(contatoAtivo.chip?.arquivada)
                      }
                      title="Enviar mensagem (Enter)"
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-home-orange text-white shadow-[0_0_15px_rgba(255,98,0,0.5)] transition-all hover:bg-orange-600 active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
                    >
                      {enviando ? (
                        <Loader2 className="h-4 w-4 animate-spin text-white" />
                      ) : (
                        <SendHorizontal className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-home-muted">
              Selecione uma conversa ao lado para iniciar o atendimento.
            </div>
          )}
        </div>

        {/* ======================================================== */}
        {/* COLUNA DIREITA: PAINEL CRM DO LEAD (Lg: col-span-4)       */}
        {/* ======================================================== */}
        <div
          className={cn(
            "flex flex-col rounded-2xl border border-[#1b2334] bg-[#0c101a] p-4 overflow-y-auto space-y-4 shadow-xl scrollbar-thin scrollbar-thumb-white/10 lg:col-span-4 xl:col-span-3",
            viewMobile !== "crm" && "hidden lg:flex",
          )}
        >
          {contatoAtivo ? (
            <>
              {/* Botão Voltar no Mobile */}
              <button
                onClick={() => setViewMobile("chat")}
                className="flex items-center gap-1.5 text-xs text-home-muted lg:hidden hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Voltar para o chat
              </button>

              {/* Header do Contato */}
              <div className="flex items-center justify-between gap-3 border-b border-[#1b2334] pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <ContactAvatar
                      nome={contatoAtivo.nome}
                      numero={contatoAtivo.numero}
                      src={contatoAtivo.crmAvatar || contatoAtivo.avatar}
                      onError={() => void renovarAvatar(contatoAtivo.id)}
                      className="h-12 w-12 ring-2 ring-emerald-500/30"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#22c55e] text-white ring-2 ring-[#0c101a]">
                      <SiWhatsapp className="h-2.5 w-2.5" />
                    </span>
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="truncate text-sm font-extrabold text-white">
                      {contatoAtivo.nome}
                    </div>
                    <div className="truncate text-xs text-home-muted">
                      {formatarNumeroWhatsapp(contatoAtivo.numero) ?? contatoAtivo.numero}
                    </div>
                    <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                      <SiWhatsapp className="h-3 w-3" />
                      <span>Contato WhatsApp</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  title="Opções do contato"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#141a26] text-home-muted hover:text-white"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </div>

              {/* Botões de Ação Principais: Marcar como cliente & Arquivar */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={marcarComoCliente}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-home-orange px-3 py-2 text-xs font-bold text-white shadow-[0_0_12px_rgba(255,98,0,0.3)] transition-all hover:bg-orange-600 active:scale-95"
                >
                  <Check className="h-3.5 w-3.5" />
                  Marcar como cliente
                </button>

                <button
                  type="button"
                  onClick={arquivarConversa}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#141a26] px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-white/10 active:scale-95"
                >
                  <Archive className="h-3.5 w-3.5 text-home-muted" />
                  Arquivar
                </button>
              </div>

              {!contatoAtivo.leadId && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={criarLeadNoCrm}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-home-orange/40 bg-home-orange/10 px-3 py-2 text-xs font-semibold text-home-orange transition-all hover:bg-home-orange/15"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Criar lead no CRM
                  </button>
                  <button
                    type="button"
                    onClick={() => void abrirVinculacaoLead()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#141a26] px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-white/10"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Vincular lead
                  </button>
                </div>
              )}

              {contatoAtivo.leadId && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      window.location.assign(
                        dashboardUrlForSection(window.location.href, "pipeline"),
                      )
                    }
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#141a26] px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-white/10"
                  >
                    <User className="h-3.5 w-3.5" /> Ver no pipeline
                  </button>
                  <button
                    type="button"
                    disabled={!contatoAtivo.proposal}
                    onClick={() =>
                      window.location.assign(
                        dashboardUrlForSection(window.location.href, "propostas"),
                      )
                    }
                    title={contatoAtivo.proposal?.assunto ?? "Nenhuma proposta vinculada"}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#141a26] px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <FileText className="h-3.5 w-3.5" /> Abrir proposta
                  </button>
                </div>
              )}

              {/* Seção 1: Informações do contato */}
              <div className="space-y-2.5 rounded-xl border border-[#1b2334] bg-[#0e131f] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Informações do contato
                  </span>
                  <button
                    type="button"
                    onClick={abrirModalEditar}
                    className="flex items-center gap-1 text-xs text-home-muted hover:text-white transition-colors"
                  >
                    <Edit2 className="h-3 w-3" /> Editar
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5" /> Nome
                    </span>
                    <span className="font-semibold text-white">{contatoAtivo.nome}</span>
                  </div>

                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5" /> Telefone
                    </span>
                    <span className="flex items-center gap-1 font-semibold text-white">
                      {formatarNumeroWhatsapp(contatoAtivo.numero) ?? contatoAtivo.numero}
                      <SiWhatsapp className="h-3 w-3 text-[#22c55e]" />
                    </span>
                  </div>

                  <ChipAtendimentoPainel chip={contatoAtivo.chip} />

                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5" /> E-mail
                    </span>
                    <span className="font-semibold text-white truncate max-w-[150px]">
                      {contatoAtivo.email}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5" /> Empresa
                    </span>
                    <span className="font-semibold text-white truncate max-w-[150px]">
                      {contatoAtivo.empresa}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <Briefcase className="h-3.5 w-3.5" /> Cargo
                    </span>
                    <span className="font-semibold text-white">{contatoAtivo.cargo}</span>
                  </div>

                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5" /> Origem
                    </span>
                    <span className="font-semibold text-white">{contatoAtivo.origem}</span>
                  </div>

                  <div className="flex items-center justify-between text-home-muted">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" /> Data de cadastro
                    </span>
                    <span className="font-semibold text-white">{contatoAtivo.dataCadastro}</span>
                  </div>
                </div>
              </div>

              {/* Seção 2: Status no CRM */}
              <div className="space-y-2.5 rounded-xl border border-[#1b2334] bg-[#0e131f] p-3.5">
                <div className="text-xs font-bold text-white uppercase tracking-wider">
                  Status no CRM
                </div>

                <div className="space-y-2.5 text-xs">
                  {/* Status Dropdown */}
                  <div className="flex items-center justify-between">
                    <span className="text-home-muted">Status</span>
                    <select
                      value={contatoAtivo.statusComercial}
                      onChange={(e) => alterarStatusComercial(e.target.value as StatusComercial)}
                      className="rounded-lg border border-emerald-500/30 bg-[#0d2218] px-2.5 py-1 text-xs font-semibold text-emerald-400 focus:outline-none"
                    >
                      <option value="Lead">Lead</option>
                      <option value="Em qualificação">Em qualificação</option>
                      <option value="Proposta">Proposta</option>
                      <option value="Negociação">Negociação</option>
                      <option value="Cliente">Cliente</option>
                      <option value="Perdido">Perdido</option>
                    </select>
                  </div>

                  {/* Pipeline Dropdown (Azul Oficial) */}
                  <div className="flex items-center justify-between">
                    <span className="text-home-muted">Pipeline</span>
                    <select
                      value={contatoAtivo.pipelineEtapa}
                      onChange={(e) => alterarPipelineEtapa(e.target.value as PipelineEtapa)}
                      className="rounded-lg border border-blue-500/40 bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white focus:outline-none shadow-sm"
                    >
                      <option value="Novo Lead">Novo Lead</option>
                      <option value="Em Contato">Em Contato</option>
                      <option value="Qualificação">Qualificação</option>
                      <option value="Proposta">Proposta</option>
                      <option value="Negociação">Negociação</option>
                      <option value="Fechado">Fechado</option>
                      <option value="Não qualificado">Não qualificado</option>
                    </select>
                  </div>

                  {/* Responsável */}
                  <div className="flex items-center justify-between">
                    <span className="text-home-muted">Responsável</span>
                    <div className="flex items-center gap-2">
                      {contatoAtivo.assignedTo && ["admin", "gerente"].includes(papelAtual) ? (
                        <select
                          value={contatoAtivo.assignedTo}
                          onChange={(event) => void transferirAtendimento(event.target.value)}
                          className="max-w-36 rounded-md border border-white/10 bg-[#111723] px-2 py-1 text-[11px] font-semibold text-white"
                        >
                          {membros.map((member) => (
                            <option key={member.user_id} value={member.user_id}>
                              {member.nome || member.email}
                            </option>
                          ))}
                        </select>
                      ) : contatoAtivo.assignedTo ? (
                        <span className="font-semibold text-white">
                          {membros.find((member) => member.user_id === contatoAtivo.assignedTo)
                            ?.nome ||
                            membros.find((member) => member.user_id === contatoAtivo.assignedTo)
                              ?.email ||
                            "Equipe"}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={assumirAtendimento}
                          className="rounded-md border border-home-orange/40 px-2 py-1 text-[11px] font-semibold text-home-orange"
                        >
                          Assumir
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-home-muted">Oportunidade</span>
                    <span className="max-w-40 truncate font-semibold text-white">
                      {contatoAtivo.proposal
                        ? `${contatoAtivo.proposal.assunto} · ${contatoAtivo.proposal.status}`
                        : "Nenhuma proposta"}
                    </span>
                  </div>

                  {/* Tags */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-home-muted">Tags</span>
                      <button
                        type="button"
                        onClick={() => setMostrarInputTag(true)}
                        className="text-[11px] text-home-orange hover:text-orange-400 font-semibold"
                      >
                        + Adicionar
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {contatoAtivo.tags.map((t) => {
                        const ehQuente = t.toLowerCase() === "quente";
                        return (
                          <span
                            key={t}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold border",
                              ehQuente
                                ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                                : "border-white/10 bg-[#162030] text-slate-300",
                            )}
                          >
                            <span>{t}</span>
                            <button
                              type="button"
                              onClick={() => removerTag(t)}
                              className="text-home-muted hover:text-white"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Seção 3: Notas */}
              <div className="space-y-2.5 rounded-xl border border-[#1b2334] bg-[#0e131f] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Notas
                  </span>
                  <button
                    type="button"
                    onClick={() => setModalAdicionarNota(true)}
                    className="flex items-center gap-1 text-xs font-semibold text-home-orange hover:text-orange-400 transition-colors"
                  >
                    <Plus className="h-3 w-3" /> Adicionar nota
                  </button>
                </div>

                {contatoAtivo.notas.length === 0 ? (
                  <div className="text-xs text-home-muted py-1">Nenhuma nota adicionada ainda.</div>
                ) : (
                  contatoAtivo.notas.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-xl border border-[#1b2334] bg-[#121724] p-3 space-y-1.5 shadow-sm"
                    >
                      <p className="whitespace-pre-line break-words text-xs text-slate-200 leading-relaxed">
                        {n.texto}
                      </p>
                      <div className="text-[10px] text-home-muted">
                        {n.autor} • {n.horario}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Seção 4: Últimas interações */}
              <div className="space-y-2.5 rounded-xl border border-[#1b2334] bg-[#0e131f] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Últimas interações
                  </span>
                  <button
                    type="button"
                    onClick={() => setModalVerInteracoes(true)}
                    className="text-xs font-semibold text-home-orange hover:text-orange-400 transition-colors"
                  >
                    Ver todas
                  </button>
                </div>

                <div className="space-y-3">
                  {contatoAtivo.interacoes.slice(0, 3).map((it) => (
                    <div key={it.id} className="flex items-start gap-2.5 text-xs">
                      <div
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg p-1.5",
                          it.cor === "rose" && "bg-rose-500/15 text-rose-400",
                          it.cor === "emerald" && "bg-emerald-500/15 text-emerald-400",
                          it.cor === "blue" && "bg-blue-500/15 text-blue-400",
                          it.cor === "amber" && "bg-amber-500/15 text-amber-400",
                        )}
                      >
                        {it.tipo === "documento" && <FileText className="h-3.5 w-3.5" />}
                        {it.tipo === "conversa" && <MessageCircle className="h-3.5 w-3.5" />}
                        {it.tipo === "lead" && <User className="h-3.5 w-3.5" />}
                        {it.tipo === "nota" && <Edit2 className="h-3.5 w-3.5" />}
                        {it.tipo === "status" && <Check className="h-3.5 w-3.5" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="truncate font-semibold text-white">{it.titulo}</div>
                        <div className="truncate text-[11px] text-home-muted">{it.subtitulo}</div>
                      </div>
                      <span className="shrink-0 text-[10px] text-home-muted font-medium">
                        {it.horario}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs text-home-muted">
              Selecione um contato para consultar o CRM.
            </div>
          )}
        </div>
      </div>

      {/* ======================================================== */}
      {/* 3. MODAIS E DIÁLOGOS DE AÇÃO                            */}
      {/* ======================================================== */}

      {/* Modal 1: Editar Contato */}
      {modalEditarContato && contatoAtivo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl border border-[#1b2334] bg-[#0c101a] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#1b2334] pb-3">
              <h3 className="text-base font-extrabold text-white">Editar Informações do Contato</h3>
              <button
                onClick={() => setModalEditarContato(false)}
                className="text-home-muted hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <Label className="text-home-muted">Nome Completo</Label>
                <Input
                  value={editNome}
                  onChange={(e) => setEditNome(e.target.value)}
                  className="mt-1 bg-[#111723] border-[#1b2334] text-white"
                />
              </div>

              <div>
                <Label className="text-home-muted">Telefone / WhatsApp</Label>
                <Input
                  value={editTelefone}
                  onChange={(e) => setEditTelefone(e.target.value)}
                  className="mt-1 bg-[#111723] border-[#1b2334] text-white"
                />
              </div>

              <div>
                <Label className="text-home-muted">E-mail</Label>
                <Input
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="mt-1 bg-[#111723] border-[#1b2334] text-white"
                />
              </div>

              <div>
                <Label className="text-home-muted">Empresa</Label>
                <Input
                  value={editEmpresa}
                  onChange={(e) => setEditEmpresa(e.target.value)}
                  className="mt-1 bg-[#111723] border-[#1b2334] text-white"
                />
              </div>

              <div>
                <Label className="text-home-muted">Cargo</Label>
                <Input
                  value={editCargo}
                  onChange={(e) => setEditCargo(e.target.value)}
                  className="mt-1 bg-[#111723] border-[#1b2334] text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalEditarContato(false)}
                className="border-[#1b2334] text-home-muted"
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={salvarEdicaoContato}
                className="bg-home-orange text-white hover:bg-orange-600"
              >
                Salvar Alterações
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Adicionar Nota */}
      {modalAdicionarNota && contatoAtivo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl border border-[#1b2334] bg-[#0c101a] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#1b2334] pb-3">
              <h3 className="text-base font-extrabold text-white">Adicionar Nova Nota</h3>
              <button
                onClick={() => setModalAdicionarNota(false)}
                className="text-home-muted hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-home-muted">
                Observações internas sobre o atendimento / lead:
              </Label>
              <Textarea
                value={novaNotaTexto}
                onChange={(e) => setNovaNotaTexto(e.target.value)}
                placeholder="Ex: Cliente tem interesse em marketing para o segundo semestre..."
                rows={4}
                className="bg-[#111723] border-[#1b2334] text-white text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalAdicionarNota(false)}
                className="border-[#1b2334] text-home-muted"
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={salvarNovaNota}
                disabled={!novaNotaTexto.trim()}
                className="bg-home-orange text-white hover:bg-orange-600"
              >
                Salvar Nota
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Ver Todas as Interações */}
      {modalVerInteracoes && contatoAtivo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl border border-[#1b2334] bg-[#0c101a] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#1b2334] pb-3">
              <h3 className="text-base font-extrabold text-white">
                Histórico de Interações — {contatoAtivo.nome}
              </h3>
              <button
                onClick={() => setModalVerInteracoes(false)}
                className="text-home-muted hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto space-y-3 pr-2 scrollbar-thin">
              {contatoAtivo.interacoes.map((it) => (
                <div
                  key={it.id}
                  className="flex items-start gap-3 rounded-xl border border-white/5 bg-[#111723] p-3 text-xs"
                >
                  <div
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                      it.cor === "rose" && "bg-rose-500/15 text-rose-400",
                      it.cor === "emerald" && "bg-emerald-500/15 text-emerald-400",
                      it.cor === "blue" && "bg-blue-500/15 text-blue-400",
                      it.cor === "amber" && "bg-amber-500/15 text-amber-400",
                    )}
                  >
                    {it.tipo === "documento" && <FileText className="h-4 w-4" />}
                    {it.tipo === "conversa" && <MessageCircle className="h-4 w-4" />}
                    {it.tipo === "lead" && <User className="h-4 w-4" />}
                    {it.tipo === "nota" && <Edit2 className="h-4 w-4" />}
                    {it.tipo === "status" && <Check className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-bold text-white">{it.titulo}</div>
                    <div className="text-home-muted">{it.subtitulo}</div>
                  </div>
                  <span className="text-[10px] text-home-muted font-medium">{it.horario}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalVerInteracoes(false)}
                className="border-[#1b2334] text-white"
              >
                Fechar
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Vincular lead existente */}
      {modalVincularLead && contatoAtivo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#1b2334] bg-[#0c101a] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1b2334] pb-3">
              <h3 className="text-base font-extrabold text-white">Vincular lead do CRM</h3>
              <button
                type="button"
                onClick={() => setModalVincularLead(false)}
                className="text-home-muted hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <Input
              value={buscaLead}
              onChange={(event) => setBuscaLead(event.target.value)}
              placeholder="Buscar por nome, empresa, telefone ou e-mail..."
              className="border-[#1b2334] bg-[#111723] text-white"
            />
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {carregandoLeads ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-home-muted">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando leads...
                </div>
              ) : leadsVinculaveisFiltrados.length === 0 ? (
                <div className="py-8 text-center text-xs text-home-muted">
                  Nenhum lead encontrado.
                </div>
              ) : (
                leadsVinculaveisFiltrados.map((lead) => (
                  <button
                    key={lead.id}
                    type="button"
                    onClick={() => void vincularLeadExistente(lead.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/5 bg-[#111723] p-3 text-left transition-colors hover:border-home-orange/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-white">
                        {lead.owner_name || lead.business_name}
                      </span>
                      <span className="block truncate text-[11px] text-home-muted">
                        {[lead.business_name, lead.whatsapp || lead.phone, lead.email]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <UserPlus className="h-4 w-4 shrink-0 text-home-orange" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 5: Envio de Anexos */}
      {modalAnexo && contatoAtivo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl border border-[#1b2334] bg-[#0c101a] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#1b2334] pb-3">
              <h3 className="text-base font-extrabold text-white">Anexar Documento ou Imagem</h3>
              <button
                onClick={() => setModalAnexo(false)}
                className="text-home-muted hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="text-xs text-home-muted">
                Selecione um arquivo para enviar diretamente a {contatoAtivo.nome}:
              </div>

              <label className="flex w-full cursor-pointer items-center gap-3 p-3 rounded-xl border border-white/5 bg-[#111723] text-left">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-700 text-white">
                  <ImageIcon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-white">Enviar foto</div>
                  <div className="text-[11px] text-home-muted">
                    JPG, PNG ou WebP. O texto digitado vai como legenda.
                  </div>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={enviando}
                  onChange={(e) => {
                    void enviarMidia(e.target.files?.[0], "image");
                    e.target.value = "";
                  }}
                />
              </label>
              <label className="flex w-full cursor-pointer items-center gap-3 p-3 rounded-xl border border-white/5 bg-[#111723] text-left">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-700 text-white">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-white">Enviar áudio</div>
                  <div className="text-[11px] text-home-muted">
                    Arquivo de áudio (OGG, MP3, M4A). Até 12 MB.
                  </div>
                </div>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  disabled={enviando}
                  onChange={(e) => {
                    void enviarMidia(e.target.files?.[0], "audio");
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalAnexo(false)}
                className="border-[#1b2334] text-home-muted"
              >
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
