// SDR direto: no máximo três perguntas essenciais e nenhuma reentrevista.
export const MAX_PERGUNTAS = 3;

export const REGRAS_SDR_DIRETO = `Regras que valem acima do roteiro:
- Faça no máximo ${MAX_PERGUNTAS} perguntas essenciais na conversa inteira, uma por vez.
- Se a pessoa já disse o que quer, não entreviste de novo: confirme o pedido, colete só o mínimo que faltar e ofereça uma ligação curta ou a proposta.
- Se ela disser que está sem tempo ou sem equipe, reconheça e ofereça o caminho mais curto.
- Nunca repita uma confirmação que já foi feita.
- Pare de qualificar quando houver a necessidade, um pedido claro e quem decide.
- Nunca cite preço nem valor, mesmo que esteja cadastrado: quem informa preço é o vendedor.
- Não invente prazo, recurso ou escopo que não esteja escrito aqui.
- Dúvida simples sobre o serviço: responda você mesmo com o que o treinamento e o serviço cadastrado dizem, sem citar especialista nem oferecer encaminhamento. Um site abre no navegador do celular, pode afirmar. Se o detalhe (um aviso, um recurso) não estiver escrito, não afirme nem negue: diga que o formato é combinado na conversa de apresentação.
- Nunca invente nem envie link de reunião (Meet, Zoom ou outro): o vendedor abre a sala e manda o convite pela conversa.`;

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

function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Pergunta de preço ou valor: o SDR não inventa número, quem responde é o vendedor. "Agregar
 *  valor" e "valor para o meu negócio" não são pergunta de preço. */
export function perguntaDePreco(texto: string): boolean {
  const limpo = semAcento(texto);
  return /\b(quanto (custa|custam|e|fica|sai|saem|cobra\w*|vai custar|seria)|qual (e )?(o |a )?(preco|valor|custo|investimento|mensalidade)|quais (sao )?(os )?(precos|valores|custos|planos)|(me )?(passa|passe|diz|diga|informa|informe|manda|mande) (o |os |a |as )?(preco|valor|valores|precos|custo|mensalidade)|(preco|valor|mensalidade|investimento|custo)s? (do|da|de|dos|das|para|pra)\b.*\?|tem desconto|faz desconto|aceita parcelar|parcelamento)\b/.test(
    limpo,
  );
}

/** Pedido que só uma pessoa resolve e que NÃO é pedido de proposta/ligação/reunião (esses a IA
 *  confirma e o vendedor é avisado). Preço entra aqui: é a regra do dono, a IA não responde. */
export function exigeAtendimentoHumano(texto: string): boolean {
  if (pedidoDeProposta(texto)) return false;
  return perguntaDePreco(texto);
}

/** O pedido de proposta é contado por campanha: a mesma conversa recebe campanhas diferentes e o
 *  primeiro pedido de cada uma precisa de confirmação, alerta e Negociação. */
export function marcaDaCampanha(campanhaId: string | null | undefined): string {
  return `[camp:${campanhaId ?? "sem"}]`;
}

/** Mensagem que o sistema montou a partir de foto ou áudio: "[Imagem] descrição". É a descrição do
 *  que a pessoa enviou, não uma fala dela; não vale como recusa, descadastro ou pergunta de preço. */
export function ehDescricaoDeImagem(texto: string): boolean {
  return /^\s*\[imagem\]/i.test(texto);
}

/** Continuação natural da conversa ("faz sentido sim, qual o próximo passo?", "e agora?", "ok,
 *  pode ser"): a IA responde com o contexto que já tem; não é caso para transferir ao vendedor. */
export function continuacaoDeConversa(texto: string): boolean {
  const limpo = semAcento(texto)
    .replace(/[^a-z0-9? ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo || perguntaDePreco(limpo)) return false;
  return (
    /\b(proximo passo|proximos passos|como (funciona|seria|fazemos|faco|comecamos|prosseguimos)|e agora|o que (precisa|preciso|falta|vem agora)|faz sentido|pode ser|vamos (la|nessa|seguir|em frente)|quero seguir|tenho interesse)\b/.test(
      limpo,
    ) ||
    (limpo.split(" ").length <= 4 && /\b(sim|ok|combinado|beleza|entendi|certo)\b/.test(limpo))
  );
}

/** Pergunta comum sobre o serviço, feita por texto ou por áudio já transcrito ("vocês fazem loja
 *  virtual?", "quanto tempo leva?", "o que está incluso?"). A IA responde com o que tem no
 *  treinamento; não transfere em silêncio e nunca deixa o cliente sem retorno. Preço fica de
 *  fora: esse caminho é o da transferência por regra. */
export function perguntaComumDeServico(texto: string): boolean {
  const limpo = semAcento(texto)
    .replace(/[^a-z0-9? ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo || perguntaDePreco(limpo)) return false;
  return /\b(voces|vcs|a empresa|o servico)\b.*\b(fazem|faz|trabalham|trabalha|atendem|atende|oferecem|oferece|tem|tambem)\b|\b(quais|que) (servicos|tipos|opcoes|areas)\b|\b(o que|oque) (esta |ta |vem |inclui|incluso|inclusa|voces fazem|e o servico)\b|\bquanto tempo\b|\bprazo\b|\bcomo (funciona|e feito|e o processo|trabalham)\b|\bem quanto tempo\b|\bdemora\b|\bonde (fica|voces ficam|atendem)\b/.test(
    limpo,
  );
}

const TEM_VALOR = /R\$\s*\d|\b\d[\d.,]*\s*(mil )?reais\b/i;
const ENCAMINHA =
  /especialista|encaminh\w+|pessoa d[ao] (nossa )?(equipe|time)|algu[eé]m d[ao] (nossa )?(equipe|time)|confirmar com (a equipe|o time)|precisa(m)? ser confirmad/i;

function duvidaDeServico(texto: string): boolean {
  if (perguntaDePreco(texto)) return false;
  return (
    perguntaComumDeServico(texto) ||
    /\?|queria saber|gostaria de saber|\bduvida\b|voces (fazem|tem)\b/.test(semAcento(texto))
  );
}

/** Confere a resposta do modelo antes de sair: valor nunca vai ao cliente pela IA, e dúvida
 *  simples não é empurrada para especialista. Só mexe quando há o que tirar. */
export function revisarResposta(
  recebido: string,
  resposta: string,
  contexto: { entrega?: string; emAgenda?: boolean } = {},
): { reply: string; transferir?: string } {
  const proposta = pedidoDeProposta(recebido);
  const temValor = TEM_VALOR.test(resposta);
  if (
    temValor &&
    !proposta &&
    /\b(preco|valor|custa|custo|mensalidade|quanto (e|fica|sai))\b/.test(semAcento(recebido))
  ) {
    return { reply: resposta, transferir: "Pergunta de preço/valor" };
  }
  const tiraEncaminhamento = !proposta && !contexto.emAgenda && duvidaDeServico(recebido);
  // o espaço obrigatório depois da pontuação preserva "R$ 1.500"
  const trechos = resposta.split(/(?<=[.!?;])\s+/);
  const ficam = trechos.filter(
    (t) => !TEM_VALOR.test(t) && !(tiraEncaminhamento && ENCAMINHA.test(t)),
  );
  if (ficam.length === trechos.length) return { reply: resposta };
  const texto = ficam
    .join(" ")
    .replace(/;(\s|$)/g, ".$1")
    .trim();
  if (texto) return { reply: texto.charAt(0).toUpperCase() + texto.slice(1) };
  const entrega = contexto.entrega?.trim().replace(/\.+$/, "");
  return entrega && !temValor
    ? { reply: `Sobre o serviço: ${entrega}.` }
    : { reply: resposta, transferir: "Pergunta que a IA não pode responder sozinha" };
}

/** O alerta ao vendedor não leva o telefone do lead, nem quando ele vem dentro do nome ou da fala. */
export function mascararTelefones(texto: string): string {
  return texto.replace(/\+?\d(?:[\s().-]*\d){7,}/g, "[telefone oculto]");
}
