// Regras únicas do que as telas do WhatsApp mostram: assim Painel, Campanhas, Números e
// Relatórios não divergem. Funções puras, sem I/O.

/** Status de `wa_envios` que contam como mensagem enviada. Falha e fila não contam. */
export const STATUS_ENVIADO = ["accepted", "sent", "delivered", "read"];

export type NumeroDoRodizio = {
  final: string;
  funcao: string;
  conectado: boolean;
  /** Entra no rodízio da prospecção automática (vem do painel da prospecção). */
  naProspeccao: boolean;
  /** É o cliente do modo de teste. */
  clienteDeTeste: boolean;
};

export function papelDoNumero(n: NumeroDoRodizio): string {
  if (n.funcao !== "disparo") return "Só conversa: não faz abordagem";
  if (!n.conectado) return "Desconectado: não envia";
  if (n.naProspeccao) return "Dispara na prospecção automática e em campanhas";
  const motivo = n.clienteDeTeste ? " (é o cliente do modo de teste)" : "";
  return `Fora da prospecção automática${motivo}; disponível para campanhas manuais`;
}

const lista = (finais: string[]) =>
  finais.length ? `${finais.length} (final ${finais.join(", ")})` : "nenhum";

export function resumoDoRodizio(numeros: NumeroDoRodizio[]): string {
  const disparo = numeros.filter((n) => n.funcao === "disparo" && n.conectado);
  const prospeccao = disparo.filter((n) => n.naProspeccao);
  return `Prospecção automática: ${lista(prospeccao.map((n) => n.final))}. Campanhas manuais: ${lista(
    disparo.map((n) => n.final),
  )}.`;
}

/** O aviso de "nenhum chip saudável" sai quando algum chip de disparo volta a estar saudável. */
export function alertasVigentes<T extends { tipo: string }>(
  alertas: T[],
  chips: Array<{ funcao: string; provider_status?: string; operational_health?: string }>,
): T[] {
  const haChipSaudavel = chips.some(
    (c) =>
      c.funcao === "disparo" &&
      c.provider_status === "connected" &&
      c.operational_health === "healthy",
  );
  return haChipSaudavel ? alertas.filter((a) => a.tipo !== "sem_chip") : alertas;
}

/** Histórico arquivado: conversa arquivada ou presa a um número que foi removido. */
export function conversaArquivada(c: {
  status: string;
  instancia?: { arquivada?: boolean } | null;
}): boolean {
  return c.status === "archived" || Boolean(c.instancia?.arquivada);
}

export function emLotes<T>(itens: T[], tamanho: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}
