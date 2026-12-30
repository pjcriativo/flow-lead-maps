// Minha semana: um cartão por dia com nicho, cidade, quantidade, serviço, janela e vendedor.
import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2, Pause, Play, Save } from "lucide-react";
import { toast } from "sonner";
import { NICHOS_POR_CATEGORIA } from "@/lib/niches";
import { NOME_DIA_SEMANA, diaCompleto, erroNoDia, type DiaPlano } from "@/lib/prospeccao";
import { listarVendedores, type Vendedor } from "@/services/agenda";
import {
  carregarConfig,
  carregarSemana,
  cotaDeLeads,
  listarServicos,
  pausar,
  pausarDia,
  retomar,
  salvarSemana,
  type ConfigProspeccao,
  type ServicoDaConta,
} from "@/services/prospeccao";
import { BOTAO, BOTAO_NEUTRO, CAMPO, PAINEL, Pagina, ROTULO, irPara, mensagemDe } from "./base";

export function SemanaView() {
  const [semana, setSemana] = useState<DiaPlano[] | null>(null);
  const [servicos, setServicos] = useState<ServicoDaConta[]>([]);
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [cota, setCota] = useState<{ usado: number; limite: number | null } | null>(null);
  const [config, setConfig] = useState<ConfigProspeccao | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [alterado, setAlterado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [s, sv, v, c, cfg] = await Promise.all([
        carregarSemana(),
        listarServicos(),
        listarVendedores(),
        cotaDeLeads(),
        carregarConfig(),
      ]);
      setSemana(s);
      setServicos(sv.filter((x) => x.ativo));
      setVendedores(v);
      setCota(c);
      setConfig(cfg);
      setAlterado(false);
    } catch (e) {
      toast.error(mensagemDe(e));
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!semana) {
    return (
      <Pagina titulo="Minha semana" descricao="Carregando...">
        <Loader2 className="h-5 w-5 animate-spin text-home-orange" />
      </Pagina>
    );
  }

  const mudar = (diaSemana: number, patch: Partial<DiaPlano>) => {
    setSemana((s) => s!.map((d) => (d.diaSemana === diaSemana ? { ...d, ...patch } : d)));
    setAlterado(true);
  };
  const diasUteis = (d: DiaPlano) => d.diaSemana >= 1 && d.diaSemana <= 5;
  const copiarDia = (origem: DiaPlano) => {
    setSemana((s) =>
      s!.map((d) => (diasUteis(d) ? { ...origem, diaSemana: d.diaSemana, pausado: d.pausado } : d)),
    );
    setAlterado(true);
    toast.success("Dia copiado para segunda a sexta. Salve para valer.");
  };
  const repetirNicho = (origem: DiaPlano) => {
    setSemana((s) =>
      s!.map((d) =>
        diaCompleto(d) || diasUteis(d)
          ? {
              ...d,
              nicho: origem.nicho,
              cidade: d.cidade || origem.cidade,
              uf: d.uf || origem.uf,
              servicoId: d.servicoId ?? origem.servicoId,
              vendedorId: d.vendedorId ?? origem.vendedorId,
            }
          : d,
      ),
    );
    setAlterado(true);
    toast.success(`Nicho "${origem.nicho}" repetido na semana. Salve para valer.`);
  };

  const salvar = async () => {
    const comErro = semana.find((d) => (d.nicho || d.cidade) && erroNoDia(d));
    if (comErro) {
      return toast.error(`${NOME_DIA_SEMANA[comErro.diaSemana]}: ${erroNoDia(comErro)}`);
    }
    setSalvando(true);
    try {
      await salvarSemana(semana);
      setAlterado(false);
      toast.success("Semana salva. Simule no Canvas antes de enviar.");
    } catch (e) {
      toast.error(mensagemDe(e));
    } finally {
      setSalvando(false);
    }
  };

  const agir = async (acao: () => Promise<unknown>, sucesso: string) => {
    try {
      await acao();
      toast.success(sucesso);
      await carregar();
    } catch (e) {
      toast.error(mensagemDe(e));
    }
  };

  const ativos = semana.filter((d) => diaCompleto(d) && !d.pausado);
  const total = ativos.reduce((n, d) => n + d.quantidade, 0);
  const saldo = cota?.limite == null ? null : Math.max(0, cota.limite - cota.usado);

  return (
    <Pagina
      titulo="Minha semana"
      descricao="Escolha o que prospectar em cada dia. Nada é enviado antes de você simular e ativar no Canvas."
      acoes={
        <>
          {config?.ativa &&
            (config.pausada ? (
              <button
                type="button"
                className={BOTAO_NEUTRO}
                onClick={() => agir(() => retomar(false), "Semana retomada.")}
              >
                <Play className="h-4 w-4" /> Retomar semana
              </button>
            ) : (
              <button
                type="button"
                className={BOTAO_NEUTRO}
                onClick={() => agir(pausar, "Semana pausada. Nada mais sai.")}
              >
                <Pause className="h-4 w-4" /> Pausar semana
              </button>
            ))}
          <button type="button" className={BOTAO} disabled={salvando} onClick={salvar}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Salvar semana
          </button>
          <button
            type="button"
            className={BOTAO_NEUTRO}
            disabled={alterado}
            onClick={() => irPara("canvas")}
          >
            Simular no Canvas
          </button>
        </>
      }
    >
      <section className={`${PAINEL} flex flex-wrap gap-x-8 gap-y-2 text-xs`}>
        <span>
          <strong className="text-lg text-white">{total}</strong> leads na semana
        </span>
        <span>
          <strong className="text-lg text-white">{saldo ?? "sem limite"}</strong> de saldo no plano
          neste mês
        </span>
        <span>
          <strong className="text-lg text-white">{7 - ativos.length}</strong> dias sem prospecção
        </span>
        {saldo != null && total > saldo && (
          <span className="w-full text-home-orange">
            A semana pede mais do que o saldo do plano: a máquina para quando a cota acabar.
          </span>
        )}
        {config?.pausaMotivo && config.pausada && (
          <span className="w-full text-home-orange">{config.pausaMotivo}</span>
        )}
      </section>

      {servicos.length === 0 && (
        <section className={PAINEL}>
          <p className="text-xs text-home-muted">Cadastre um serviço antes de montar a semana.</p>
          <button type="button" className={`${BOTAO} mt-3`} onClick={() => irPara("servicos")}>
            Cadastrar serviço
          </button>
        </section>
      )}

      <datalist id="nichos-semana">
        {[
          ...new Set([
            ...servicos.flatMap((s) => s.nichos.map((n) => n.trim()).filter(Boolean)),
            ...NICHOS_POR_CATEGORIA.flatMap((c) => c.nichos),
          ]),
        ].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {semana.map((d) => (
          <article key={d.diaSemana} className={`${PAINEL} ${d.pausado ? "opacity-60" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">{NOME_DIA_SEMANA[d.diaSemana]}</h2>
              <span className="text-[10px] text-home-muted">
                {d.pausado
                  ? "Pausado"
                  : diaCompleto(d)
                    ? `${d.quantidade} leads`
                    : "Sem prospecção"}
              </span>
            </div>
            <div className="mt-3 space-y-2">
              <label className={ROTULO}>
                Nicho
                <input
                  className={CAMPO}
                  list="nichos-semana"
                  value={d.nicho}
                  onChange={(e) => mudar(d.diaSemana, { nicho: e.target.value })}
                />
              </label>
              <div className="grid grid-cols-[1fr_64px] gap-2">
                <label className={ROTULO}>
                  Cidade
                  <input
                    className={CAMPO}
                    value={d.cidade}
                    onChange={(e) => mudar(d.diaSemana, { cidade: e.target.value })}
                  />
                </label>
                <label className={ROTULO}>
                  UF
                  <input
                    className={CAMPO}
                    maxLength={2}
                    value={d.uf}
                    onChange={(e) => mudar(d.diaSemana, { uf: e.target.value.toUpperCase() })}
                  />
                </label>
              </div>
              <label className={ROTULO}>
                Bairro ou região (opcional)
                <input
                  className={CAMPO}
                  placeholder="Vazio = cidade toda"
                  value={d.bairro ?? ""}
                  onChange={(e) => mudar(d.diaSemana, { bairro: e.target.value })}
                />
              </label>
              <div className="grid grid-cols-[1fr_80px] gap-2">
                <label className={ROTULO}>
                  Serviço
                  <select
                    className={CAMPO}
                    value={d.servicoId ?? ""}
                    onChange={(e) => mudar(d.diaSemana, { servicoId: e.target.value || null })}
                  >
                    <option value="">Escolha</option>
                    {servicos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ROTULO}>
                  Leads
                  <select
                    className={CAMPO}
                    value={d.quantidade}
                    onChange={(e) => mudar(d.diaSemana, { quantidade: Number(e.target.value) })}
                  >
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className={ROTULO}>
                  Envia das
                  <input
                    type="time"
                    className={CAMPO}
                    value={d.janelaInicio}
                    onChange={(e) => mudar(d.diaSemana, { janelaInicio: e.target.value })}
                  />
                </label>
                <label className={ROTULO}>
                  até
                  <input
                    type="time"
                    className={CAMPO}
                    value={d.janelaFim}
                    onChange={(e) => mudar(d.diaSemana, { janelaFim: e.target.value })}
                  />
                </label>
              </div>
              <label className={ROTULO}>
                Vendedor que negocia
                <select
                  className={CAMPO}
                  value={d.vendedorId ?? ""}
                  onChange={(e) => mudar(d.diaSemana, { vendedorId: e.target.value || null })}
                >
                  <option value="">Rodízio entre vendedores</option>
                  {vendedores.map((v) => (
                    <option key={v.user_id} value={v.user_id}>
                      {v.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={BOTAO_NEUTRO}
                disabled={!d.nicho}
                onClick={() => repetirNicho(d)}
              >
                Repetir nicho na semana
              </button>
              <button
                type="button"
                className={BOTAO_NEUTRO}
                disabled={!diaCompleto(d)}
                onClick={() => copiarDia(d)}
              >
                <Copy className="h-3.5 w-3.5" /> Copiar dia
              </button>
              <button
                type="button"
                className={BOTAO_NEUTRO}
                disabled={alterado || !diaCompleto(d)}
                title={alterado ? "Salve a semana antes" : undefined}
                onClick={() =>
                  agir(
                    () => pausarDia(d.diaSemana, !d.pausado),
                    d.pausado ? "Dia retomado." : "Dia pausado.",
                  )
                }
              >
                {d.pausado ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {d.pausado ? "Retomar dia" : "Pausar dia"}
              </button>
            </div>
          </article>
        ))}
      </div>
    </Pagina>
  );
}
