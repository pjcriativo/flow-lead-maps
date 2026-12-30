// Canvas: o fluxo desenhado é o fluxo executado. Clicar num nó abre a regra; salvar gera versão.
// Abaixo do fluxo ficam o ritmo, a simulação (sem enviar nada) e a ativação.
import { Fragment, useCallback, useEffect, useState } from "react";
import { ArrowDown, Loader2, Pause, Play, Power, Save } from "lucide-react";
import { toast } from "sonner";
import {
  MODELOS_DE_FLUXO,
  NOS,
  erroNasMensagens,
  regrasDoFluxo,
  type CampoRegra,
  type NoTipo,
  type Regras,
} from "@/lib/prospeccao";
import { AGENTES_WA } from "@/lib/wa-agentes";
import { FluxoReceptivo, FontePaga } from "./FluxoReceptivo";
import {
  garantirAgenteDaConta,
  listarAgentesDaConta,
  type AgenteDaConta,
} from "@/services/agentes-conta";
import {
  ativar,
  carregarConfig,
  carregarPainel,
  criarFluxo,
  desativar,
  listarFluxos,
  pausar,
  retomar,
  salvarEscolhas,
  salvarFluxo,
  simular,
  type ConfigProspeccao,
  type Fluxo,
  type Painel,
  type SaudeChip,
  type Simulacao,
} from "@/services/prospeccao";
import { BOTAO, BOTAO_NEUTRO, CAMPO, PAINEL, Pagina, ROTULO, irPara, mensagemDe } from "./base";

export function CanvasView() {
  const [fluxos, setFluxos] = useState<Fluxo[] | null>(null);
  const [fluxoId, setFluxoId] = useState<string | null>(null);
  const [regras, setRegras] = useState<Regras | null>(null);
  const [alterado, setAlterado] = useState(false);
  const [no, setNo] = useState<NoTipo>("abordar");
  const [config, setConfig] = useState<ConfigProspeccao | null>(null);
  const [agentes, setAgentes] = useState<AgenteDaConta[]>([]);
  const [chips, setChips] = useState<SaudeChip[]>([]);
  const [numerosTeste, setNumerosTeste] = useState("");
  const [resultado, setResultado] = useState<Simulacao | null>(null);
  const [conferido, setConferido] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aba, setAba] = useState<"ativa" | "receptivo">("ativa");
  const [painel, setPainel] = useState<Painel | null>(null);

  const abrirFluxo = (f: Fluxo | undefined) => {
    setFluxoId(f?.id ?? null);
    setRegras(f ? f.regras : null);
    setAlterado(false);
    setResultado(null);
  };

  const carregar = useCallback(async () => {
    try {
      const [lista, cfg, ags] = await Promise.all([
        listarFluxos(),
        carregarConfig(),
        listarAgentesDaConta(),
      ]);
      setFluxos(lista);
      setConfig(cfg);
      setAgentes(ags);
      setNumerosTeste(cfg.somenteNumeros.join(", "));
      abrirFluxo(lista.find((f) => f.id === cfg.fluxoId) ?? lista[0]);
      // a lista de números é só leitura; sem ela o resto da tela funciona
      carregarPainel()
        .then((p) => {
          setChips(p.chips);
          setPainel(p);
        })
        .catch(() => setChips([]));
    } catch (e) {
      setFluxos([]);
      toast.error(mensagemDe(e));
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  /** Número digitado no modo de teste é o cliente: não entra no rodízio. */
  const ehDoTeste = (final: string) =>
    numerosTeste
      .split(/[,;\n]+/)
      .map((n) => n.replace(/\D/g, ""))
      .some((n) => n.length >= 8 && n.slice(-4) === final);

  const executar = async (nome: string, acao: () => Promise<void>) => {
    setOcupado(nome);
    try {
      await acao();
    } catch (e) {
      toast.error(mensagemDe(e));
    } finally {
      setOcupado(null);
    }
  };

  const novoFluxo = (modeloId: string) =>
    executar("fluxo", async () => {
      const modelo = MODELOS_DE_FLUXO.find((m) => m.id === modeloId)!;
      const criado = await criarFluxo(modelo.nome, modelo.regras);
      setFluxos((f) => [...(f ?? []), criado]);
      abrirFluxo(criado);
      toast.success("Fluxo montado. Ajuste os nós e simule.");
    });

  const salvar = () =>
    executar("salvar", async () => {
      const erro = erroNasMensagens(regras!);
      if (erro) throw new Error(erro);
      const salvo = await salvarFluxo(fluxoId!, regrasDoFluxo(regras));
      setFluxos((f) => f!.map((x) => (x.id === salvo.id ? salvo : x)));
      setRegras(salvo.regras);
      setAlterado(false);
      setResultado(null);
      toast.success(`Fluxo salvo (versão ${salvo.versao}).`);
    });

  const mudarRegra = (chave: keyof Regras, valor: unknown) => {
    setRegras((r) => ({ ...r!, [chave]: valor }) as Regras);
    setAlterado(true);
  };
  const mudarConfig = (patch: Partial<ConfigProspeccao>) => {
    setConfig((c) => ({ ...c!, ...patch }));
    setResultado(null);
  };

  const rodarSimulacao = () =>
    executar("simular", async () => {
      await salvarEscolhas({
        fluxoId,
        agenteContaId: config!.agenteContaId,
        ritmo: config!.ritmo,
        ritmoCustom: config!.ritmoCustom,
        chipIds: config!.chipIds,
        somenteNumeros: numerosTeste.split(/[,;\n]+/).filter((n) => n.trim()),
      });
      setResultado(await simular());
    });

  const usarAgente = (baseId: string) =>
    executar("agente", async () => {
      const base = AGENTES_WA.find((a) => a.id === baseId)!;
      const agente = await garantirAgenteDaConta(base);
      setAgentes(await listarAgentesDaConta());
      mudarConfig({ agenteContaId: agente.id });
    });

  const abas = (
    <div className="flex flex-wrap gap-2" role="tablist">
      {(
        [
          ["ativa", "Prospecção ativa"],
          ["receptivo", "Atendimento receptivo"],
        ] as const
      ).map(([id, rotulo]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={aba === id}
          className={`${BOTAO_NEUTRO} ${aba === id ? "border-home-orange bg-home-orange/10" : ""}`}
          onClick={() => setAba(id)}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );

  if (aba === "receptivo") {
    return (
      <Pagina titulo="Canvas" descricao="Quem chama primeiro: separado da prospecção ativa.">
        {abas}
        <FluxoReceptivo agentes={agentes} painel={painel} onSalvo={carregar} />
      </Pagina>
    );
  }

  if (!fluxos || !config) {
    return (
      <Pagina titulo="Canvas" descricao="Carregando...">
        <Loader2 className="h-5 w-5 animate-spin text-home-orange" />
      </Pagina>
    );
  }

  const definicao = NOS.find((n) => n.tipo === no)!;
  const custom = config.ritmoCustom ?? { intervaloMinS: 180, intervaloMaxS: 480, tetoChip: 40 };

  const campo = (c: CampoRegra) => {
    const valor = regras![c.chave];
    if (c.tipo === "escolha") {
      return (
        <label key={c.chave} className={ROTULO}>
          {c.rotulo}
          <select
            className={CAMPO}
            value={valor as string}
            onChange={(e) => mudarRegra(c.chave, e.target.value)}
          >
            {c.opcoes!.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>
        </label>
      );
    }
    if (c.tipo === "sim_nao") {
      return (
        <label key={c.chave} className="flex items-center gap-2 text-xs text-white">
          <input
            type="checkbox"
            checked={valor as boolean}
            onChange={(e) => mudarRegra(c.chave, e.target.checked)}
          />
          {c.rotulo}
        </label>
      );
    }
    return (
      <label key={c.chave} className={ROTULO}>
        {c.rotulo}
        {c.tipo === "numero" ? (
          <input
            type="number"
            className={CAMPO}
            min={c.min}
            max={c.max}
            value={valor as number}
            onChange={(e) => mudarRegra(c.chave, Number(e.target.value))}
          />
        ) : (
          <textarea
            className={CAMPO}
            rows={4}
            value={c.tipo === "lista" ? (valor as string[]).join("\n") : (valor as string)}
            onChange={(e) =>
              mudarRegra(
                c.chave,
                c.tipo === "lista" ? e.target.value.split("\n").slice(0, 3) : e.target.value,
              )
            }
          />
        )}
      </label>
    );
  };

  return (
    <Pagina
      titulo="Canvas"
      descricao="O caminho que a máquina executa: da busca no Maps até o vendedor negociar."
      acoes={
        <>
          {fluxos.length > 0 && (
            <select
              aria-label="Fluxo"
              className={`${CAMPO} mt-0 w-auto`}
              value={fluxoId ?? ""}
              onChange={(e) => abrirFluxo(fluxos.find((f) => f.id === e.target.value))}
            >
              {fluxos.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome} · versão {f.versao}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Criar fluxo a partir de um modelo"
            className={`${CAMPO} mt-0 w-auto`}
            value=""
            disabled={ocupado === "fluxo"}
            onChange={(e) => e.target.value && novoFluxo(e.target.value)}
          >
            <option value="">+ Novo fluxo a partir de modelo</option>
            {MODELOS_DE_FLUXO.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
          {regras && (
            <button
              type="button"
              className={BOTAO}
              disabled={!alterado || ocupado === "salvar"}
              onClick={salvar}
            >
              <Save className="h-4 w-4" /> Salvar versão
            </button>
          )}
        </>
      }
    >
      {abas}
      {!regras ? (
        <section className={PAINEL}>
          <p className="text-xs text-home-muted">
            Escolha um modelo pronto para abrir o fluxo montado.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {MODELOS_DE_FLUXO.map((m) => (
              <button
                key={m.id}
                type="button"
                className={BOTAO_NEUTRO}
                onClick={() => novoFluxo(m.id)}
              >
                {m.nome}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section
            className={`${PAINEL} bg-[radial-gradient(circle,rgba(255,255,255,0.06)_1px,transparent_1px)] bg-size-[18px_18px]`}
          >
            <ol className="mx-auto flex max-w-md flex-col items-center">
              {NOS.filter((n) => !n.opcional || regras[n.opcional]).map((n, i) => (
                <Fragment key={n.tipo}>
                  {i > 0 && <ArrowDown aria-hidden="true" className="my-1 h-4 w-4 text-white/25" />}
                  <li className="w-full">
                    <button
                      type="button"
                      onClick={() => setNo(n.tipo)}
                      aria-pressed={no === n.tipo}
                      className={`w-full cursor-pointer rounded-xl border bg-[#161c28] p-3 text-left transition-colors ${
                        no === n.tipo
                          ? "border-home-orange shadow-[0_0_15px_rgba(255,98,0,0.2)]"
                          : "border-white/10 hover:border-home-orange/50"
                      }`}
                    >
                      <span className="block text-xs font-bold text-white">{n.titulo}</span>
                      <span className="mt-0.5 block text-[11px] text-home-muted">
                        {n.explicacao}
                      </span>
                    </button>
                    {n.ramos && (
                      <ul className="mt-1 flex flex-wrap justify-center gap-1.5">
                        {n.ramos(regras).map((r) => (
                          <li
                            key={r.se}
                            className="rounded-lg border border-white/10 bg-[#101520] px-2 py-1 text-[10px] text-home-muted"
                          >
                            {r.se} <span className="text-home-orange">→ {r.entao}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                </Fragment>
              ))}
            </ol>
            {NOS.some((n) => n.opcional && !regras[n.opcional]) && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {NOS.filter((n) => n.opcional && !regras[n.opcional]).map((n) => (
                  <button
                    key={n.tipo}
                    type="button"
                    className={BOTAO_NEUTRO}
                    onClick={() => {
                      mudarRegra(n.opcional!, true);
                      setNo(n.tipo);
                    }}
                  >
                    + {n.titulo}
                  </button>
                ))}
              </div>
            )}
          </section>

          <aside className={`${PAINEL} h-fit space-y-3 lg:sticky lg:top-4`}>
            <h2 className="text-sm font-bold text-white">{definicao.titulo}</h2>
            <p className="text-xs text-home-muted">{definicao.explicacao}</p>
            {definicao.campos.map(campo)}
            {definicao.opcional &&
              (regras[definicao.opcional] ? (
                <button
                  type="button"
                  className={BOTAO_NEUTRO}
                  onClick={() => mudarRegra(definicao.opcional!, false)}
                >
                  Retirar esta etapa do fluxo
                </button>
              ) : (
                <p className="text-[11px] text-home-muted">Etapa fora do fluxo.</p>
              ))}
            {no === "abordar" && (
              <p className="text-[11px] text-home-muted">
                Use {"{empresa}"}, {"{cidade}"}, {"{servico}"}, {"{agente}"} e {"{minha_empresa}"}.
                A abertura e a saída fácil variam por empresa.
              </p>
            )}
            {definicao.nota && <p className="text-[11px] text-home-orange">{definicao.nota}</p>}
            {no === "agenda" && (
              <button type="button" className={BOTAO_NEUTRO} onClick={() => irPara("semana")}>
                Abrir Minha semana
              </button>
            )}
            {alterado && (
              <p className="text-[11px] text-home-muted">
                Alterações ainda não salvas. Vale das próximas execuções.
              </p>
            )}
          </aside>
        </div>
      )}

      {regras && (
        <section className={`${PAINEL} space-y-4`}>
          <h2 className="text-sm font-bold text-white">Simular antes de ativar</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <label className={ROTULO}>
              Agente que responde
              <select
                className={CAMPO}
                value={config.agenteContaId ?? ""}
                onChange={(e) =>
                  e.target.value.startsWith("base:")
                    ? usarAgente(e.target.value.slice(5))
                    : mudarConfig({ agenteContaId: e.target.value || null })
                }
              >
                <option value="">Escolha</option>
                {agentes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome} · versão {a.versao}
                  </option>
                ))}
                {AGENTES_WA.filter((b) => b.disparo && !agentes.some((a) => a.baseId === b.id)).map(
                  (b) => (
                    <option key={b.id} value={`base:${b.id}`}>
                      Criar do modelo: {b.nome}
                    </option>
                  ),
                )}
              </select>
              <span className="mt-1 block text-[11px] font-normal text-home-muted">
                O treinamento fica em WhatsApp, aba Agentes.
              </span>
            </label>
            <label className={ROTULO}>
              Ritmo de disparo
              <select
                className={CAMPO}
                value={config.ritmo}
                onChange={(e) =>
                  mudarConfig({ ritmo: e.target.value as ConfigProspeccao["ritmo"] })
                }
              >
                <option value="conservador">Conservador: número novo ou voltando de pausa</option>
                <option value="normal">Normal: número aquecido e saudável</option>
                <option value="personalizado">Personalizado</option>
              </select>
              {config.ritmo === "personalizado" && (
                <span className="mt-2 block space-y-1">
                  <span className="block text-[11px] font-normal text-home-orange">
                    Mais volume ou menos intervalo aumenta o risco de bloqueio do número.
                  </span>
                  {(
                    [
                      ["intervaloMinS", "Intervalo mínimo (s)"],
                      ["intervaloMaxS", "Intervalo máximo (s)"],
                      ["tetoChip", "Teto por número/dia"],
                    ] as const
                  ).map(([chave, rotulo]) => (
                    <span
                      key={chave}
                      className="flex items-center justify-between gap-2 text-[11px] font-normal"
                    >
                      {rotulo}
                      <input
                        type="number"
                        className={`${CAMPO} w-24`}
                        value={custom[chave]}
                        onChange={(e) =>
                          mudarConfig({
                            ritmoCustom: { ...custom, [chave]: Number(e.target.value) },
                          })
                        }
                      />
                    </span>
                  ))}
                </span>
              )}
            </label>
            <label className={ROTULO}>
              Modo de teste (só estes números)
              <input
                className={CAMPO}
                placeholder="Vazio = prospecção normal"
                value={numerosTeste}
                onChange={(e) => {
                  setNumerosTeste(e.target.value);
                  setResultado(null);
                }}
              />
              <span className="mt-1 block text-[11px] font-normal text-home-muted">
                Preenchido, ninguém além desses contatos recebe mensagem.
              </span>
            </label>
          </div>
          <div>
            <p className="text-xs font-semibold text-white/90">Números do rodízio</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {chips
                .filter(
                  (c) => c.estado !== "fora" || config.chipIds.includes(c.id) || ehDoTeste(c.final),
                )
                .map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-xs text-white">
                    <input
                      type="checkbox"
                      disabled={ehDoTeste(c.final)}
                      checked={
                        !ehDoTeste(c.final) &&
                        (!config.chipIds.length || config.chipIds.includes(c.id))
                      }
                      onChange={(e) => {
                        const todos = chips
                          .filter((x) => x.estado !== "fora" && !ehDoTeste(x.final))
                          .map((x) => x.id);
                        const atuais = config.chipIds.length ? config.chipIds : todos;
                        const novos = e.target.checked
                          ? [...new Set([...atuais, c.id])]
                          : atuais.filter((id) => id !== c.id);
                        if (!novos.length) return toast.error("Deixe ao menos um número.");
                        mudarConfig({ chipIds: novos });
                      }}
                    />
                    Final {c.final} · ID {c.id.slice(0, 4)}
                    {ehDoTeste(c.final) && (
                      <span className="text-[10px] text-home-muted">(cliente do teste)</span>
                    )}
                  </label>
                ))}
              {!chips.length && (
                <span className="text-[11px] text-home-muted">Nenhum número encontrado.</span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={BOTAO}
              disabled={alterado || ocupado !== null}
              onClick={rodarSimulacao}
            >
              {ocupado === "simular" && <Loader2 className="h-4 w-4 animate-spin" />}
              Simular (não envia nada)
            </button>
            <button
              type="button"
              className={BOTAO}
              disabled={!resultado?.podeAtivar || alterado || ocupado !== null}
              onClick={() =>
                executar("ativar", async () => {
                  await ativar();
                  toast.success("Semana ativada. A máquina trabalha nos horários configurados.");
                  await carregar();
                })
              }
            >
              <Power className="h-4 w-4" /> Ativar
            </button>
            {config.ativa && !config.pausada && (
              <button
                type="button"
                className={BOTAO_NEUTRO}
                onClick={() =>
                  executar("pausar", async () => {
                    await pausar();
                    await carregar();
                  })
                }
              >
                <Pause className="h-4 w-4" /> Pausar
              </button>
            )}
            {config.ativa && config.pausada && (
              <button
                type="button"
                className={BOTAO_NEUTRO}
                disabled={config.exigeConferencia && !conferido}
                onClick={() =>
                  executar("retomar", async () => {
                    await retomar(conferido);
                    setConferido(false);
                    await carregar();
                  })
                }
              >
                <Play className="h-4 w-4" /> Retomar
              </button>
            )}
            {config.ativa && (
              <button
                type="button"
                className={BOTAO_NEUTRO}
                onClick={() =>
                  executar("desativar", async () => {
                    await desativar();
                    await carregar();
                  })
                }
              >
                Desativar
              </button>
            )}
            <span className="text-[11px] text-home-muted">
              {!config.ativa ? "Desativada" : config.pausada ? "Pausada" : "Ativa"}
              {config.pausada && config.pausaMotivo ? `: ${config.pausaMotivo}` : ""}
            </span>
          </div>
          {config.pausada && config.exigeConferencia && (
            <label className="flex items-center gap-2 text-xs text-home-orange">
              <input
                type="checkbox"
                checked={conferido}
                onChange={(e) => setConferido(e.target.checked)}
              />
              Conferi o motivo da parada. Retomar em ritmo conservador.
            </label>
          )}
          {resultado && <ResultadoSimulacao r={resultado} />}
        </section>
      )}
      {painel?.podeLigarFontePaga && <FontePaga painel={painel} onSalvo={carregar} />}
    </Pagina>
  );
}

function ResultadoSimulacao({ r }: { r: Simulacao }) {
  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      {r.avisos.map((a) => (
        <p key={a} className="text-xs text-home-orange">
          {a}
        </p>
      ))}
      <p className="text-xs text-home-muted">
        {r.modoTeste.length ? "Em teste o envio é imediato. Em produção, ritmo " : "Ritmo "}
        {r.ritmo.nome}: de {r.ritmo.intervaloMin} a {r.ritmo.intervaloMax} min entre envios, pausa
        longa por bloco, {r.ritmo.inicialChip} no primeiro dia até {r.ritmo.tetoChip} por número.
        Agente: {r.agente ? `${r.agente.nome} (versão ${r.agente.versao})` : "não escolhido"}.
        {r.modoTeste.length ? "Contatos de teste descadastrados" : "Descadastrados na base"} (nunca
        recebem): {r.descadastrados}.
        {r.modoTeste.length ? ` Modo de teste: só final ${r.modoTeste.join(", ")}.` : ""}
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        {r.dias.map((d) => (
          <article key={d.dia} className="rounded-xl border border-white/10 bg-[#161c28] p-3">
            <h3 className="text-xs font-bold text-white">
              {d.dia}: {d.nicho} em {d.cidade}
              {d.pausado ? " (pausado)" : ""}
            </h3>
            <p className="mt-1 text-[11px] text-home-muted">
              {r.modoTeste.length
                ? `${d.servico} · só o teste: ${d.pedido} contato(s) · ${d.comContato} com autorização · nenhuma busca é feita`
                : `${d.servico} · pedido ${d.pedido} · busca achou ${d.encontrados} · já na base ${d.jaNaBase} · novos ${d.novos} · com telefone ${d.comContato}`}
            </p>
            <p className="mt-1 text-[11px] text-home-muted">
              Janela {d.janela} · {r.modoTeste.length ? "envio imediato para" : "cabem"}{" "}
              {d.abordagensNoDia}
              {d.primeiroEnvio ? ` (${d.primeiroEnvio} a ${d.ultimoEnvio})` : ""}
              {d.ficaParaDepois ? ` · ${d.ficaParaDepois} ficam para depois` : ""}
            </p>
            <p className="mt-1 text-[11px] text-home-muted">
              Alerta para: {d.vendedor ?? "rodízio de vendedores"}
              {d.vendedor && !d.vendedorTemAlerta ? " (sem WhatsApp de alerta cadastrado)" : ""}
            </p>
            <p className="mt-2 text-[11px] font-semibold text-home-muted">
              {r.modoTeste.length && d.comContato
                ? "Texto exato que será enviado ao contato de teste:"
                : r.modoTeste.length
                  ? "Modelo do texto (nada será enviado):"
                  : "Exemplo do texto (nome da empresa e saudação mudam por contato):"}
            </p>
            <p className="mt-1 whitespace-pre-line rounded-lg border border-white/5 bg-[#101520] p-2 text-[11px] text-white/90">
              {d.mensagem}
            </p>
          </article>
        ))}
      </div>
      <p className="text-[11px] text-home-muted">
        Só recebe mensagem quem tem autorização de contato registrada na ficha. Contato
        recém-captado fica na lista do dia aguardando. Os números de busca são uma consulta real à
        fonte gratuita; o resultado do dia pode variar.
      </p>
    </div>
  );
}
