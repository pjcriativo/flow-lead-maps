// Falhas do provedor de IA do agente (últimas 48 horas): sem saldo, chave inválida, sobrecarga.
// Sempre visível para o admin interno, vazia ou com a lista; usuário comum não vê nada.
import { useEffect, useState } from "react";
import { adminAcao } from "@/services/admin";

export type FalhaIa = {
  provedor: string;
  codigo: string | null;
  motivo: string | null;
  recuperado: boolean;
  criado_em: string;
};

const NOMES: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic (Claude)" };

/** Leitura simples do que o provedor respondeu: saldo, chave, sobrecarga. */
export function explicarFalha(f: FalhaIa): string {
  const motivo = `${f.codigo ?? ""} ${f.motivo ?? ""}`.toLowerCase();
  if (/credit|balance|billing|quota|insufficient|http_402/.test(motivo))
    return "sem saldo ou limite de uso atingido";
  if (/http_401|invalid_api_key|authentication/.test(motivo)) return "chave inválida ou revogada";
  if (/http_429|rate/.test(motivo)) return "limite de requisições";
  if (/http_5\d\d|overload/.test(motivo)) return "provedor sobrecarregado";
  return "erro do provedor";
}

export function ListaFalhasIa({ falhas }: { falhas: FalhaIa[] | null | undefined }) {
  const comFalha = Array.isArray(falhas) && falhas.length > 0;
  return (
    <section
      aria-label="Falhas do provedor de IA nas últimas 48 horas"
      className={`space-y-1 rounded-lg border p-3 text-sm ${
        comFalha ? "border-amber-500/40 bg-amber-500/10" : "border-border"
      }`}
    >
      <p className="font-semibold">Falhas do provedor de IA · últimas 48 horas</p>
      {!Array.isArray(falhas) ? (
        <p className="text-xs text-muted-foreground">
          Registro indisponível: o servidor não conseguiu ler as falhas (função admin-acoes
          desatualizada ou tabela wa_ia_falhas ausente).
        </p>
      ) : falhas.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nenhuma falha nas últimas 48 horas (sem saldo, chave inválida ou sobrecarga).
        </p>
      ) : (
        <>
          <p className="text-xs">
            {falhas.length} {falhas.length === 1 ? "falha" : "falhas"}:
          </p>
          <ul className="list-disc pl-5 text-xs">
            {falhas.map((f, i) => (
              <li key={`${f.criado_em}-${i}`}>
                {new Date(f.criado_em).toLocaleString("pt-BR")} · {NOMES[f.provedor] ?? f.provedor}:{" "}
                {explicarFalha(f)}
                {f.recuperado
                  ? " (o atendimento seguiu pelo outro provedor)"
                  : " (a conversa ficou para o vendedor)"}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Se for saldo ou chave, recarregue/corrija a chave em Admin → Agente do WhatsApp e use
            &quot;Testar chave&quot;.
          </p>
        </>
      )}
    </section>
  );
}

/** Versão da aba Agentes: busca sozinha e some para quem não é admin interno. */
export function WaFalhasProvedorIa() {
  const [estado, setEstado] = useState<
    { tipo: "carregando" } | { tipo: "oculto" } | { tipo: "ok"; falhas: FalhaIa[] | null }
  >({ tipo: "carregando" });

  useEffect(() => {
    let ativo = true;
    adminAcao("wa_agente_ler")
      .then((r) => {
        if (!ativo) return;
        if (!r.ok) setEstado({ tipo: "oculto" });
        else setEstado({ tipo: "ok", falhas: (r.falhas as FalhaIa[] | null | undefined) ?? null });
      })
      .catch(() => ativo && setEstado({ tipo: "oculto" }));
    return () => {
      ativo = false;
    };
  }, []);

  if (estado.tipo !== "ok") return null;
  return <ListaFalhasIa falhas={estado.falhas} />;
}
