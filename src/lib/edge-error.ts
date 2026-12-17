/**
 * O supabase-js devolve "Edge Function returned a non-2xx status code" e deixa o motivo real no
 * corpo da resposta. Lê o `error` do corpo; sem ele, usa o texto em português informado.
 */
export async function mensagemDaEdge(error: unknown, fallback: string): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return fallback;
  try {
    const payload = (await context.clone().json()) as { error?: unknown } | null;
    const message = payload?.error;
    return typeof message === "string" && message.trim() ? message.trim() : fallback;
  } catch {
    return fallback;
  }
}
