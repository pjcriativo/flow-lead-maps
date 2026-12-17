/**
 * Origem não é autorização. Contato trazido por coleta (Maps, redes) tem place_id e nunca é
 * marcado como autorizado automaticamente nem em lote: só pela ficha individual, depois que a
 * pessoa autorizar de fato.
 */
export const foiColetado = (lead: { place_id?: string | null }): boolean => Boolean(lead.place_id);
