// O que cada pessoa enxerga na conversa. Puro, para ser testado sem subir a Edge.

type Nota = { body?: string | null };

/** Custo, modelo e tokens da IA são da plataforma: só o admin interno vê a nota "[Custo IA]". */
export function filtrarNotasPorVisao<T extends Nota>(notas: T[], ehAdminInterno: boolean): T[] {
  return notas.filter(
    (nota) => ehAdminInterno || !String(nota.body ?? "").startsWith("[Custo IA]"),
  );
}

type MensagemComMidia = { media_url?: string | null };

/** Caminho no bucket privado `wa-midia` (não é URL http). */
export const ehCaminhoDeMidia = (valor: string | null | undefined): valor is string =>
  Boolean(valor) && !/^https?:\/\//i.test(String(valor));

export function caminhosDeMidia(mensagens: MensagemComMidia[]): string[] {
  return [
    ...new Set(
      mensagens.map((m) => m.media_url).filter((v): v is string => ehCaminhoDeMidia(v)),
    ),
  ];
}
