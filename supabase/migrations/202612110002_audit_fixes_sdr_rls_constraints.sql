-- Correções da Auditoria Adversarial:
-- 1) Permitir author_id NULL em wa_conversa_notas para notas automáticas do SDR Autônomo
-- 2) RPC segura wa_update_seller_notification (memberships não tem UPDATE policy direta)
-- 3) RPC segura wa_set_conversation_ai_paused para Assumir Conversa / Retomar SDR Autônomo

ALTER TABLE public.wa_conversa_notas
  ALTER COLUMN author_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.wa_update_seller_notification(
  p_org UUID,
  p_user_id UUID,
  p_whatsapp TEXT,
  p_enabled BOOLEAN DEFAULT true
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT;
  v_rows INTEGER := 0;
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória';
  END IF;

  IF NOT (public.eh_super_admin() OR public.pertence_a_org(p_org)) THEN
    RAISE EXCEPTION 'Acesso negado à organização';
  END IF;

  v_role := public.papel_do_usuario(p_org);
  IF NOT (
    public.eh_super_admin()
    OR auth.uid() = p_user_id
    OR v_role IN ('admin', 'gerente')
  ) THEN
    RAISE EXCEPTION 'Apenas administradores, gerentes ou o próprio vendedor podem alterar este WhatsApp';
  END IF;

  v_clean := NULLIF(regexp_replace(COALESCE(p_whatsapp, ''), '\D', '', 'g'), '');

  UPDATE public.memberships
  SET
    whatsapp_notificacao = v_clean,
    receber_alertas_wa = COALESCE(p_enabled, true)
  WHERE org_id = p_org
    AND user_id = p_user_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.wa_update_seller_notification(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wa_update_seller_notification(UUID, UUID, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.wa_set_conversation_ai_paused(
  p_org UUID,
  p_conversa_id UUID,
  p_paused BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória';
  END IF;

  IF NOT (public.eh_super_admin() OR public.pertence_a_org(p_org)) THEN
    RAISE EXCEPTION 'Acesso negado à organização';
  END IF;

  UPDATE public.wa_conversas
  SET
    ai_paused = COALESCE(p_paused, true),
    updated_at = now()
  WHERE id = p_conversa_id
    AND org_id = p_org;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.wa_set_conversation_ai_paused(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wa_set_conversation_ai_paused(UUID, UUID, BOOLEAN) TO authenticated;
