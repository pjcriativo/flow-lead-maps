// Dois assuntos que não se misturam:
//  - descadastro (opt-out): a pessoa não quer mais receber mensagens. Marca o lead, tira dos
//    disparos e a IA fica em silêncio.
//  - recusa de interesse ("não tenho interesse"): lead não qualificado. A IA agradece e encerra,
//    o vendedor é avisado e o cartão vai para "Não qualificado", mas o contato NÃO é descadastrado.
// "quero parar de perder clientes" não é nenhum dos dois.
const COMANDO = /^(sair|parar|pare|stop|remover|descadastrar|cancelar envio)$/;
const FRASE =
  /\b(descadastr\w+|nao quero (mais )?receber|(me )?(remova|remove|tira|tire) (o )?meu (numero|contato)|me (remova|remove|tira|tire) (da|dessa|desta) lista|(pare|parem|para) de (me )?(mandar|enviar|ligar|chamar)|nao (me )?(mande|manda|envie|envia|chame|chama) mais)\b/;
const RECUSA =
  /(\bnao tenho (mais )?interesse|sem interesse|nao (me )?interessa|nao (quero|preciso) (disso|desse servico|do servico|no momento|agora)|^nao,? obrigad[oa]$)/;

function limpar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9, ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Aviso interno que o próprio sistema mandou ao vendedor. Quando o número do vendedor também é
 * um contato (caso do teste de 21/12: alerta caiu no 4716), o aviso volta como mensagem recebida e
 * cita a resposta do lead ("não quero mais receber"). Nunca é fala de cliente. */
export function ehAvisoInterno(texto: string): boolean {
  return /^\W{0,6}\[Alerta do vendedor\]/i.test(texto.trim());
}

export function pedidoDeSaida(texto: string): boolean {
  if (ehAvisoInterno(texto)) return false;
  const limpo = limpar(texto).replace(/,/g, " ").replace(/\s+/g, " ");
  return COMANDO.test(limpo) || FRASE.test(limpo);
}

/** Recusou o serviço, mas sem pedir para ser removido da lista. Pedido de saída tem prioridade. */
export function recusaDeInteresse(texto: string): boolean {
  // "[Imagem] descrição" é o que o sistema leu de uma foto, não a fala da pessoa.
  if (/^\s*\[imagem\]/i.test(texto)) return false;
  if (ehAvisoInterno(texto) || pedidoDeSaida(texto)) return false;
  return RECUSA.test(limpar(texto));
}

export const DESPEDIDA_RECUSA =
  "Tudo bem, obrigado pela atenção e pelo retorno! Se mudar de ideia, é só me chamar por aqui. Uma ótima semana!";
