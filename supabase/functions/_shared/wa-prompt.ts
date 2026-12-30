// Junta o treinamento do agente com as instruções da campanha. Função pura.

export const SEM_PRECOS = "Não há preços cadastrados: não cite valor nenhum.";

/**
 * A campanha do dia traz o preço cadastrado no serviço. Quando o treinamento não tem preços
 * próprios, a linha "não há preços" contradiz a campanha e sai do prompt.
 */
export function juntarTreinamentoEServico(treinamento: string, campanha?: string | null): string {
  const temPreco = /^Preço cadastrado \(única fonte de valores\): \S/m.test(campanha ?? "");
  const base = temPreco
    ? treinamento.replace(SEM_PRECOS, "").replace(/\n{2,}/g, "\n")
    : treinamento;
  return [base, campanha].filter(Boolean).join("\n");
}
