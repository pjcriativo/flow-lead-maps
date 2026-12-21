// SDR direto: no máximo três perguntas essenciais e nenhuma reentrevista.
export const MAX_PERGUNTAS = 3;

export const REGRAS_SDR_DIRETO = `Regras que valem acima do roteiro:
- Faça no máximo ${MAX_PERGUNTAS} perguntas essenciais na conversa inteira, uma por vez.
- Se a pessoa já disse o que quer, não entreviste de novo: confirme o pedido, colete só o mínimo que faltar e ofereça uma ligação curta ou a proposta.
- Se ela disser que está sem tempo ou sem equipe, reconheça e ofereça o caminho mais curto.
- Nunca repita uma confirmação que já foi feita.
- Pare de qualificar quando houver a necessidade, um pedido claro e quem decide.
- Não invente preço, prazo ou escopo que não esteja escrito aqui: diga que depende do escopo e que um especialista confirma.`;

type Fala = { role: "user" | "assistant"; content: string };

/** Perguntas já feitas pelo atendente depois da primeira resposta (a abordagem inicial não conta). */
export function perguntasFeitas(historico: Fala[]): number {
  const inicio = historico.findIndex((m) => m.role === "user");
  if (inicio < 0) return 0;
  return historico.slice(inicio).filter((m) => m.role === "assistant" && m.content.includes("?"))
    .length;
}

export const RESPOSTA_SEM_PERGUNTA =
  "Certo, anotei o seu pedido. Um especialista do nosso time vai falar com você por aqui.";

/** Garante o limite mesmo que o modelo insista: tira as frases interrogativas. */
export function semPerguntas(resposta: string): string {
  const frases = resposta.match(/[^.!?]+[.!?]*/g) ?? [];
  const resto = frases
    .filter((f) => !f.includes("?"))
    .join("")
    .trim();
  return resto || RESPOSTA_SEM_PERGUNTA;
}

/** Pedido explícito de proposta, orçamento, reunião ou ligação: o vendedor é avisado mesmo que o
 *  modelo não marque o pedido (o alerta não pode depender do humor do modelo). */
export function pedidoDeProposta(texto: string): boolean {
  const limpo = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return /\b(proposta|orcamento|me (ligue|liga|liguem)|pode(m)? (me )?ligar|marcar (uma )?(reuniao|conversa|call)|agendar (uma )?(reuniao|conversa|call)|falar com (um|o) (vendedor|consultor|especialista|atendente))\b/.test(
    limpo,
  );
}
