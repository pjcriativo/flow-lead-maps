// Pedido de "abrir conversa" vindo do aviso: guardado até a tela de Conversas carregar.
const CHAVE = "flow_abrir_conversa";
export const EVENTO_ABRIR_CONVERSA = "flow-abrir-conversa";

export function pedirAbrirConversa(conversaId: string) {
  sessionStorage.setItem(CHAVE, conversaId);
  window.dispatchEvent(new CustomEvent("flow-navigate-section", { detail: "whatsapp" }));
  window.dispatchEvent(new Event(EVENTO_ABRIR_CONVERSA));
}

export const conversaPedida = () => sessionStorage.getItem(CHAVE);
export const limparConversaPedida = () => sessionStorage.removeItem(CHAVE);
