// Agenda interna do Flow Business: calendário da equipe, reuniões marcadas pelo SDR ou à mão,
// disponibilidade do vendedor e cronograma de lembretes. Só dados reais: sem reunião gravada, a
// tela mostra a semana vazia.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Plus,
  Settings2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FUSO_AGENDA,
  NOME_DIA,
  NOME_LEMBRETE,
  brasiliaParaIso,
  cancelarCompromisso,
  carregarDisponibilidade,
  criarCompromisso,
  listarCompromissos,
  listarLeadsParaAgenda,
  listarLembretes,
  listarVendedores,
  mensagemDeErroAgenda,
  partesBrasilia,
  remarcarCompromisso,
  salvarDisponibilidade,
  usuarioAtual,
  type Compromisso,
  type DiaDisponivel,
  type Lembrete,
  type Vendedor,
} from "@/services/agenda";

const HORA_INICIAL = 7;
const HORA_FINAL = 21;
const ALTURA_HORA = 44;
const campo =
  "w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-orange-500";

function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() + dias);
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_AGENDA }).format(d);
}

function segundaDaSemana(data: string): string {
  const dow = new Date(`${data}T12:00:00-03:00`).getUTCDay();
  return somarDias(data, dow === 0 ? -6 : 1 - dow);
}

function rotuloData(data: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO_AGENDA,
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(`${data}T12:00:00-03:00`));
}

function rotuloCompleto(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO_AGENDA,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

const DISPONIBILIDADE_PADRAO: DiaDisponivel[] = [0, 1, 2, 3, 4, 5, 6].map((dia) => ({
  dia_semana: dia,
  ativo: dia >= 1 && dia <= 5,
  inicio: "09:00",
  fim: "18:00",
}));

export function AgendaSection() {
  const hoje = useMemo(() => partesBrasilia(new Date().toISOString()).data, []);
  const [semana, setSemana] = useState(() => segundaDaSemana(hoje));
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [filtro, setFiltro] = useState<string>("todos");
  const [itens, setItens] = useState<Compromisso[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [novaAberta, setNovaAberta] = useState(false);
  const [selecionado, setSelecionado] = useState<Compromisso | null>(null);
  const [dispAberta, setDispAberta] = useState(false);
  const [eu, setEu] = useState<string | null>(null);

  const nomeDoVendedor = useCallback(
    (id: string) => vendedores.find((v) => v.user_id === id)?.nome ?? "Vendedor",
    [vendedores],
  );

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const de = brasiliaParaIso(`${semana}T00:00`);
      const ate = brasiliaParaIso(`${somarDias(semana, 7)}T00:00`);
      const [lista, quem] = await Promise.all([listarCompromissos(de, ate), listarVendedores()]);
      setItens(lista);
      setVendedores(quem);
    } catch (e) {
      setErro(mensagemDeErroAgenda(e));
    } finally {
      setCarregando(false);
    }
  }, [semana]);

  useEffect(() => {
    void carregar();
  }, [carregar]);
  useEffect(() => {
    void usuarioAtual()
      .then(setEu)
      .catch(() => setEu(null));
  }, []);

  const dias = Array.from({ length: 7 }, (_, i) => somarDias(semana, i));
  const visiveis = itens.filter(
    (c) => c.status !== "cancelado" && (filtro === "todos" || c.vendedor_id === filtro),
  );
  const canceladas = itens.filter(
    (c) => c.status === "cancelado" && (filtro === "todos" || c.vendedor_id === filtro),
  ).length;

  return (
    <div className="min-h-full bg-slate-950 p-4 text-slate-100 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <CalendarDays className="h-5 w-5 text-orange-400" /> Agenda
          </h1>
          <p className="text-sm text-slate-400">
            Reuniões da equipe, marcadas pelo SDR ou por você. Horários de Brasília.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setDispAberta(true)}>
            <Settings2 className="mr-1 h-4 w-4" /> Minha disponibilidade
          </Button>
          <Button size="sm" onClick={() => setNovaAberta(true)}>
            <Plus className="mr-1 h-4 w-4" /> Nova reunião
          </Button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label="Semana anterior"
          onClick={() => setSemana(somarDias(semana, -7))}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setSemana(segundaDaSemana(hoje))}>
          Hoje
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Próxima semana"
          onClick={() => setSemana(somarDias(semana, 7))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium">
          {rotuloData(semana)} a {rotuloData(somarDias(semana, 6))}
        </span>
        <select
          className={`${campo} ml-auto !w-auto`}
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          aria-label="Filtrar por vendedor"
        >
          <option value="todos">Toda a equipe</option>
          {vendedores.map((v) => (
            <option key={v.user_id} value={v.user_id}>
              {v.nome}
            </option>
          ))}
        </select>
      </div>

      {erro && (
        <div className="mb-3 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
          Não foi possível carregar a agenda: {erro}{" "}
          <button className="underline" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
        <div className="grid min-w-[760px] grid-cols-[56px_repeat(7,1fr)]">
          <div />
          {dias.map((d) => (
            <div
              key={d}
              className={`border-l border-slate-800 p-2 text-center text-xs font-medium ${d === hoje ? "text-orange-400" : "text-slate-300"}`}
            >
              {NOME_DIA[partesBrasilia(`${d}T12:00:00-03:00`).dow]} {rotuloData(d)}
            </div>
          ))}
          <div>
            {Array.from({ length: HORA_FINAL - HORA_INICIAL }, (_, i) => (
              <div
                key={i}
                style={{ height: ALTURA_HORA }}
                className="pr-2 pt-0.5 text-right text-[10px] text-slate-500"
              >
                {String(HORA_INICIAL + i).padStart(2, "0")}:00
              </div>
            ))}
          </div>
          {dias.map((d) => (
            <div
              key={d}
              className="relative border-l border-slate-800"
              style={{ height: (HORA_FINAL - HORA_INICIAL) * ALTURA_HORA }}
            >
              {Array.from({ length: HORA_FINAL - HORA_INICIAL }, (_, i) => (
                <div
                  key={i}
                  style={{ height: ALTURA_HORA }}
                  className="border-t border-slate-800/70"
                />
              ))}
              {visiveis
                .filter((c) => partesBrasilia(c.inicio).data === d)
                .map((c) => {
                  const [h, m] = partesBrasilia(c.inicio).hora.split(":").map(Number);
                  const duracao =
                    (new Date(c.fim).getTime() - new Date(c.inicio).getTime()) / 60000;
                  const topo = Math.max(0, (h + m / 60 - HORA_INICIAL) * ALTURA_HORA);
                  return (
                    <button
                      key={c.id}
                      onClick={() => setSelecionado(c)}
                      style={{ top: topo, height: Math.max(22, (duracao / 60) * ALTURA_HORA - 2) }}
                      className={`absolute inset-x-0.5 overflow-hidden rounded border px-1.5 py-0.5 text-left text-[11px] leading-tight ${
                        c.origem === "sdr"
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-100"
                          : "border-orange-500/50 bg-orange-500/15 text-orange-100"
                      }`}
                    >
                      <span className="font-semibold">{partesBrasilia(c.inicio).hora}</span>{" "}
                      {c.titulo}
                      <span className="block truncate text-[10px] opacity-70">
                        {nomeDoVendedor(c.vendedor_id)}
                      </span>
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-400">
        {carregando ? (
          <span className="inline-flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" /> Carregando…
          </span>
        ) : (
          <span>
            {visiveis.length === 0
              ? "Nenhuma reunião marcada nesta semana."
              : `${visiveis.length} reunião(ões) nesta semana.`}
            {canceladas > 0 ? ` ${canceladas} cancelada(s) não aparecem no calendário.` : ""}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-emerald-500" /> marcada pelo SDR
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-orange-500" /> marcada à mão
        </span>
      </div>

      {novaAberta && (
        <NovaReuniao
          vendedores={vendedores}
          euId={eu}
          onFechar={() => setNovaAberta(false)}
          onCriada={() => {
            setNovaAberta(false);
            void carregar();
          }}
        />
      )}
      {selecionado && (
        <DetalheReuniao
          compromisso={selecionado}
          vendedor={nomeDoVendedor(selecionado.vendedor_id)}
          onFechar={() => setSelecionado(null)}
          onMudou={() => {
            setSelecionado(null);
            void carregar();
          }}
        />
      )}
      {dispAberta && eu && (
        <Disponibilidade vendedores={vendedores} euId={eu} onFechar={() => setDispAberta(false)} />
      )}
    </div>
  );
}

function NovaReuniao(props: {
  vendedores: Vendedor[];
  euId: string | null;
  onFechar: () => void;
  onCriada: () => void;
}) {
  const [vendedor, setVendedor] = useState(props.euId ?? props.vendedores[0]?.user_id ?? "");
  const [titulo, setTitulo] = useState("");
  const [quando, setQuando] = useState("");
  const [duracao, setDuracao] = useState(30);
  const [leadId, setLeadId] = useState("");
  const [notas, setNotas] = useState("");
  const [leads, setLeads] = useState<Array<{ id: string; nome: string }>>([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    void listarLeadsParaAgenda()
      .then(setLeads)
      .catch(() => setLeads([]));
  }, []);

  const salvar = async () => {
    if (!vendedor || !quando) {
      toast.error("Escolha o vendedor e o horário.");
      return;
    }
    setSalvando(true);
    try {
      await criarCompromisso({
        vendedorId: vendedor,
        inicioIso: brasiliaParaIso(quando),
        duracaoMin: duracao,
        titulo: titulo.trim(),
        leadId: leadId || null,
        notas: notas.trim() || null,
      });
      toast.success("Reunião marcada. Os lembretes foram programados.");
      props.onCriada();
    } catch (e) {
      toast.error(mensagemDeErroAgenda(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && props.onFechar()}>
      <DialogContent className="border-slate-800 bg-slate-900 text-slate-100">
        <DialogHeader>
          <DialogTitle>Nova reunião</DialogTitle>
          <DialogDescription>
            O sistema impede dois compromissos no mesmo horário do mesmo vendedor.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm">
            Vendedor
            <select
              className={campo}
              value={vendedor}
              onChange={(e) => setVendedor(e.target.value)}
            >
              {props.vendedores.map((v) => (
                <option key={v.user_id} value={v.user_id}>
                  {v.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Lead (opcional: move o cartão para Negociação e liga os lembretes ao cliente)
            <select className={campo} value={leadId} onChange={(e) => setLeadId(e.target.value)}>
              <option value="">Sem lead</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Título (opcional)
            <input
              className={campo}
              value={titulo}
              maxLength={160}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              Início (Brasília)
              <input
                type="datetime-local"
                className={campo}
                value={quando}
                onChange={(e) => setQuando(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              Duração
              <select
                className={campo}
                value={duracao}
                onChange={(e) => setDuracao(Number(e.target.value))}
              >
                {[15, 30, 45, 60, 90].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            Observações
            <textarea
              className={campo}
              rows={2}
              maxLength={2000}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={props.onFechar}>
              Fechar
            </Button>
            <Button disabled={salvando} onClick={() => void salvar()}>
              {salvando && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Marcar reunião
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DetalheReuniao(props: {
  compromisso: Compromisso;
  vendedor: string;
  onFechar: () => void;
  onMudou: () => void;
}) {
  const c = props.compromisso;
  const [lembretes, setLembretes] = useState<Lembrete[] | null>(null);
  const [remarcando, setRemarcando] = useState(false);
  const [novoHorario, setNovoHorario] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void listarLembretes(c.id)
      .then(setLembretes)
      .catch(() => setLembretes([]));
  }, [c.id]);

  const executar = async (acao: () => Promise<void>, sucesso: string) => {
    setOcupado(true);
    try {
      await acao();
      toast.success(sucesso);
      props.onMudou();
    } catch (e) {
      toast.error(mensagemDeErroAgenda(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && props.onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-slate-800 bg-slate-900 text-slate-100">
        <DialogHeader>
          <DialogTitle>{c.titulo}</DialogTitle>
          <DialogDescription>
            {rotuloCompleto(c.inicio)} · {props.vendedor} ·{" "}
            {c.origem === "sdr" ? "marcada pelo SDR" : "marcada à mão"} · {c.status}
          </DialogDescription>
        </DialogHeader>
        {c.notas && <p className="text-sm text-slate-300">{c.notas}</p>}
        <div>
          <h3 className="mb-1 flex items-center gap-1 text-sm font-semibold">
            <Clock className="h-4 w-4" /> Lembretes
          </h3>
          {lembretes === null ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ul className="space-y-1 text-xs text-slate-300">
              {lembretes.map((l) => (
                <li key={l.id} className="flex justify-between gap-2">
                  <span>{NOME_LEMBRETE[l.tipo]}</span>
                  <span className="text-right text-slate-400">
                    {rotuloCompleto(l.enviar_em)} · {l.status}
                    {l.motivo ? ` (${l.motivo})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[11px] text-slate-500">
            "pendente" fica aguardando o envio automático; nenhum lembrete sai sem o envio estar
            autorizado.
          </p>
        </div>
        {c.historico?.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold">Histórico</h3>
            <ul className="space-y-1 text-xs text-slate-400">
              {c.historico.map((h, i) => (
                <li key={i}>
                  {rotuloCompleto(h.em)} · {h.evento}
                  {h.detalhe ? `: ${h.detalhe}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.status === "agendado" && (
          <div className="space-y-2 border-t border-slate-800 pt-3">
            {remarcando ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="datetime-local"
                  className={`${campo} !w-auto`}
                  value={novoHorario}
                  onChange={(e) => setNovoHorario(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={ocupado || !novoHorario}
                  onClick={() =>
                    void executar(
                      () => remarcarCompromisso(c.id, brasiliaParaIso(novoHorario)),
                      "Reunião remarcada e lembretes reprogramados.",
                    )
                  }
                >
                  Confirmar novo horário
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRemarcando(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={ocupado}
                  onClick={() => setRemarcando(true)}
                >
                  Remarcar
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={ocupado}
                  onClick={() =>
                    void executar(
                      () => cancelarCompromisso(c.id, "Cancelado pelo vendedor"),
                      "Reunião cancelada e lembretes interrompidos.",
                    )
                  }
                >
                  Cancelar reunião
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Disponibilidade(props: { vendedores: Vendedor[]; euId: string; onFechar: () => void }) {
  const [usuario, setUsuario] = useState(props.euId);
  const [dias, setDias] = useState<DiaDisponivel[]>(DISPONIBILIDADE_PADRAO);
  const [padrao, setPadrao] = useState(true);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    void carregarDisponibilidade(usuario)
      .then((d) => {
        setPadrao(d === null);
        setDias(
          d === null
            ? DISPONIBILIDADE_PADRAO
            : DISPONIBILIDADE_PADRAO.map(
                (p) => d.find((x) => x.dia_semana === p.dia_semana) ?? { ...p, ativo: false },
              ),
        );
      })
      .catch(() => setDias(DISPONIBILIDADE_PADRAO));
  }, [usuario]);

  const mudar = (dia: number, parte: Partial<DiaDisponivel>) =>
    setDias((atual) => atual.map((d) => (d.dia_semana === dia ? { ...d, ...parte } : d)));

  const salvar = async () => {
    setSalvando(true);
    try {
      await salvarDisponibilidade(usuario, dias);
      toast.success("Disponibilidade salva. O SDR só oferece horários dentro dela.");
      setPadrao(false);
    } catch (e) {
      toast.error(mensagemDeErroAgenda(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && props.onFechar()}>
      <DialogContent className="border-slate-800 bg-slate-900 text-slate-100">
        <DialogHeader>
          <DialogTitle>Disponibilidade semanal</DialogTitle>
          <DialogDescription>
            O SDR oferece só horários livres dentro destas janelas.
            {padrao
              ? " Ainda não configurada: vale o padrão de segunda a sexta, 09:00 às 18:00."
              : ""}
          </DialogDescription>
        </DialogHeader>
        <select className={campo} value={usuario} onChange={(e) => setUsuario(e.target.value)}>
          {props.vendedores.map((v) => (
            <option key={v.user_id} value={v.user_id}>
              {v.nome}
            </option>
          ))}
        </select>
        <div className="space-y-2">
          {dias.map((d) => (
            <div key={d.dia_semana} className="flex items-center gap-2 text-sm">
              <label className="flex w-16 items-center gap-1">
                <input
                  type="checkbox"
                  checked={d.ativo}
                  onChange={(e) => mudar(d.dia_semana, { ativo: e.target.checked })}
                />
                {NOME_DIA[d.dia_semana]}
              </label>
              <input
                type="time"
                className={`${campo} !w-auto`}
                value={d.inicio}
                disabled={!d.ativo}
                onChange={(e) => mudar(d.dia_semana, { inicio: e.target.value })}
              />
              <span>às</span>
              <input
                type="time"
                className={`${campo} !w-auto`}
                value={d.fim}
                disabled={!d.ativo}
                onChange={(e) => mudar(d.dia_semana, { fim: e.target.value })}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={props.onFechar}>
            Fechar
          </Button>
          <Button disabled={salvando} onClick={() => void salvar()}>
            {salvando && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Salvar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
