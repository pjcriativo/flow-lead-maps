// Chave de IA exclusiva do agente de prospecção do WhatsApp (separada do CEO e dos demais).
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { adminAcao } from "@/services/admin";

type Provedor = "openai" | "anthropic";
type Chave = { propria: boolean; disponivel: boolean; ultimos4: string | null };
type Estado = {
  provedor: Provedor;
  modelo: string;
  modeloAudio: string;
  openai: Chave;
  anthropic: Chave;
  teste: { ok: boolean; motivo: string; modelos: string[] } | null;
  falhas?: null | Array<{
    provedor: string;
    codigo: string | null;
    motivo: string | null;
    recuperado: boolean;
    criado_em: string;
  }>;
};

/** Leitura simples do que o provedor respondeu: saldo, chave, sobrecarga. */
function explicarFalha(f: NonNullable<Estado["falhas"]>[number]): string {
  const motivo = `${f.codigo ?? ""} ${f.motivo ?? ""}`.toLowerCase();
  if (/credit|balance|billing|quota|insufficient|http_402/.test(motivo))
    return "sem saldo ou limite de uso atingido";
  if (/http_401|invalid_api_key|authentication/.test(motivo)) return "chave inválida ou revogada";
  if (/http_429|rate/.test(motivo)) return "limite de requisições";
  if (/http_5\d\d|overload/.test(motivo)) return "provedor sobrecarregado";
  return "erro do provedor";
}

const NOMES: Record<Provedor, string> = { openai: "OpenAI", anthropic: "Anthropic (Claude)" };
const SUGESTOES: Record<Provedor, string[]> = {
  openai: ["gpt-6-luna", "gpt-6.1-terra"],
  anthropic: ["claude-haiku-4-5"],
};
const CAMPO =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/25";

export function SecaoAgenteWhatsapp() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [provedor, setProvedor] = useState<Provedor>("openai");
  const [modelo, setModelo] = useState("");
  const [modeloAudio, setModeloAudio] = useState("");
  const [chaveOpenai, setChaveOpenai] = useState("");
  const [chaveAnthropic, setChaveAnthropic] = useState("");
  const [teste, setTeste] = useState<Estado["teste"]>(null);
  const [ocupado, setOcupado] = useState<"salvar" | "testar" | null>(null);
  const [erro, setErro] = useState(false);

  const carregar = useCallback(async (acao: "wa_agente_ler" | "wa_agente_testar") => {
    const r = await adminAcao(acao);
    if (!r.ok) {
      setErro(true);
      return;
    }
    const dados = r as unknown as Estado;
    setErro(false);
    setEstado(dados);
    setProvedor(dados.provedor);
    setModelo(dados.modelo);
    setModeloAudio(dados.modeloAudio);
    if (dados.teste) setTeste(dados.teste);
  }, []);

  useEffect(() => {
    void carregar("wa_agente_ler");
  }, [carregar]);

  const salvar = async () => {
    setOcupado("salvar");
    setTeste(null);
    try {
      const campos: Array<[string, string]> = [
        ["WA_AGENT_PROVIDER", provedor],
        ["WA_AGENT_MODEL", modelo.trim()],
        ["WA_AGENT_TRANSCRIBE_MODEL", modeloAudio.trim()],
        ["WA_AGENT_OPENAI_API_KEY", chaveOpenai.trim()],
        ["WA_AGENT_ANTHROPIC_API_KEY", chaveAnthropic.trim()],
      ];
      for (const [nome, valor] of campos) {
        if (!valor) continue;
        const r = await adminAcao("chave_salvar", { nome, valor });
        if (!r.ok) {
          toast.error(`Falha ao salvar: ${r.reason}`);
          return;
        }
      }
      setChaveOpenai("");
      setChaveAnthropic("");
      toast.success("Configuração salva.");
      await carregar("wa_agente_ler");
    } finally {
      setOcupado(null);
    }
  };

  const testar = async () => {
    setOcupado("testar");
    try {
      await carregar("wa_agente_testar");
    } finally {
      setOcupado(null);
    }
  };

  if (erro) return <p className="p-6 text-sm">Não foi possível ler a configuração do agente.</p>;
  if (!estado) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Carregando…
      </p>
    );
  }

  const situacao = (c: Chave) =>
    c.propria
      ? `Chave própria do agente •••• ${c.ultimos4 ?? ""}`
      : c.disponivel
        ? "Sem chave própria: usando a chave geral da plataforma"
        : "Não configurada";
  const modelos = teste?.modelos.length ? teste.modelos : SUGESTOES[provedor];
  const alterado = provedor !== estado.provedor || modelo !== estado.modelo;

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <div>
        <h3 className="font-serif text-lg">Agente do WhatsApp (prospecção)</h3>
        <p className="text-xs text-muted-foreground">
          Vale só para o agente que conversa no WhatsApp. Não altera o CEO nem os outros agentes. A
          chave é guardada cifrada e nunca volta para o navegador.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          <strong>Quem usa esta configuração:</strong> os agentes de atendimento do WhatsApp (Ana,
          Lucas, Sofia e os agentes das campanhas), para conversar, entender áudio e ler imagem.{" "}
          <strong>Se o provedor falhar:</strong> o sistema tenta de novo em segundos; se continuar
          fora, tenta o outro provedor (se tiver chave) e, sem nenhum, avisa o vendedor para assumir
          a conversa. Saldo baixo só aparece ao testar a chave.
        </p>
      </div>

      <label className="block space-y-1 text-sm font-medium">
        Provedor da conversa
        <select
          className={CAMPO}
          value={provedor}
          onChange={(e) => {
            const p = e.target.value as Provedor;
            setProvedor(p);
            setModelo(SUGESTOES[p][0]);
            setTeste(null);
          }}
        >
          <option value="openai">{NOMES.openai}</option>
          <option value="anthropic">{NOMES.anthropic}</option>
        </select>
      </label>

      <label className="block space-y-1 text-sm font-medium">
        Chave da OpenAI <span className="text-xs text-muted-foreground">(também ouve áudio)</span>
        <input
          type="password"
          autoComplete="off"
          className={CAMPO}
          value={chaveOpenai}
          onChange={(e) => setChaveOpenai(e.target.value)}
          placeholder="Deixe vazio para manter"
        />
        <span className="block text-[11px] font-normal text-muted-foreground">
          {situacao(estado.openai)}
        </span>
      </label>

      <label className="block space-y-1 text-sm font-medium">
        Chave da Anthropic
        <input
          type="password"
          autoComplete="off"
          className={CAMPO}
          value={chaveAnthropic}
          onChange={(e) => setChaveAnthropic(e.target.value)}
          placeholder="Deixe vazio para manter"
        />
        <span className="block text-[11px] font-normal text-muted-foreground">
          {situacao(estado.anthropic)}
        </span>
      </label>

      <label className="block space-y-1 text-sm font-medium">
        Modelo de conversa
        <input
          list="modelos-agente-wa"
          className={CAMPO}
          value={modelo}
          onChange={(e) => setModelo(e.target.value)}
        />
        <datalist id="modelos-agente-wa">
          {modelos.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <span className="block text-[11px] font-normal text-muted-foreground">
          Depois de testar a chave, a lista mostra os modelos que a sua conta tem.
        </span>
      </label>

      <label className="block space-y-1 text-sm font-medium">
        Modelo de transcrição de áudio (OpenAI)
        <input
          className={CAMPO}
          value={modeloAudio}
          onChange={(e) => setModeloAudio(e.target.value)}
        />
        <span className="block text-[11px] font-normal text-muted-foreground">
          Áudio recebido do cliente é transcrito com este modelo antes de a IA responder (usa a
          chave da OpenAI).
        </span>
      </label>

      <section
        aria-label="Falhas do provedor de IA nas últimas 48 horas"
        className={`space-y-1 rounded-lg border p-3 text-sm ${
          estado.falhas && estado.falhas.length > 0
            ? "border-amber-500/40 bg-amber-500/10"
            : "border-border"
        }`}
      >
        <p className="font-semibold">Falhas do provedor de IA · últimas 48 horas</p>
        {estado.falhas === undefined || estado.falhas === null ? (
          <p className="text-xs text-muted-foreground">
            Registro indisponível: o servidor não conseguiu ler as falhas (função admin-acoes
            desatualizada ou tabela wa_ia_falhas ausente).
          </p>
        ) : estado.falhas.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhuma falha nas últimas 48 horas (sem saldo, chave inválida ou sobrecarga).
          </p>
        ) : (
          <>
            <p className="text-xs">
              {estado.falhas.length} {estado.falhas.length === 1 ? "falha" : "falhas"}:
            </p>
            <ul className="list-disc pl-5 text-xs">
              {estado.falhas.map((f, i) => (
                <li key={`${f.criado_em}-${i}`}>
                  {new Date(f.criado_em).toLocaleString("pt-BR")} ·{" "}
                  {NOMES[f.provedor as Provedor] ?? f.provedor}: {explicarFalha(f)}
                  {f.recuperado
                    ? " (o atendimento seguiu pelo outro provedor)"
                    : " (a conversa ficou para o vendedor)"}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Se for saldo ou chave, recarregue/corrija acima e use &quot;Testar chave&quot;.
            </p>
          </>
        )}
      </section>

      {teste && (
        <p
          role="status"
          className={`rounded-lg border p-3 text-sm ${teste.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}
        >
          {teste.ok ? "Funcionando. " : "Com problema: "}
          {teste.motivo}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={salvar}
          disabled={ocupado !== null || !modelo.trim()}
          className="rounded-lg bg-gold px-5 py-2 text-sm font-semibold text-navy disabled:opacity-60"
        >
          {ocupado === "salvar" ? "Salvando…" : "Salvar"}
        </button>
        <button
          type="button"
          onClick={testar}
          disabled={ocupado !== null || alterado || !!chaveOpenai || !!chaveAnthropic}
          className="rounded-lg border border-border px-5 py-2 text-sm font-medium disabled:opacity-60"
        >
          {ocupado === "testar" ? "Testando…" : "Testar chave"}
        </button>
        <span className="self-center text-[11px] text-muted-foreground">
          Salve antes de testar. O teste faz uma chamada mínima ao provedor.
        </span>
      </div>
    </div>
  );
}
