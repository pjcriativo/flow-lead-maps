// Pedido de saída explícito. Só a mensagem que é um comando curto ou uma frase clara de recusa:
// "quero parar de perder clientes" não é descadastro. Recusas sutis ficam com a IA (etapa "lost").
const COMANDO = /^(sair|parar|pare|stop|remover|descadastrar|cancelar envio)$/;
const FRASE =
  /\b(nao tenho (mais )?interesse|sem interesse|descadastr\w+|nao quero (mais )?receber|(me )?(remova|remove|tira|tire) (o )?meu (numero|contato)|me (remova|remove|tira|tire) (da|dessa|desta) lista|(pare|parem|para) de (me )?(mandar|enviar|ligar|chamar)|nao (me )?(mande|manda|envie|envia|chame|chama) mais)\b/;

export function pedidoDeSaida(texto: string): boolean {
  const limpo = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return COMANDO.test(limpo) || FRASE.test(limpo);
}
