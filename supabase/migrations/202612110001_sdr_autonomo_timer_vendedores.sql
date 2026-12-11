-- Fase 1 do Plano Mestre:
-- 1) Timer configurável, teto por chip, allowlist de chips, sdr_config e voice_config em public.campanhas
-- 2) WhatsApp de notificação + round-robin em public.memberships
-- 3) Chip notificador oficial da empresa em public.wa_instancias
-- 4) RPC wa_assign_next_seller para distribuição justa entre vendedores

ALTER TABLE public.campanhas
  ADD COLUMN IF NOT EXISTS dispatch_interval_seconds INTEGER NOT NULL DEFAULT 180,
  ADD COLUMN IF NOT EXISTS daily_limit_per_chip INTEGER NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS allowed_instance_ids UUID[],
  ADD COLUMN IF NOT EXISTS sdr_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS voice_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.campanhas
  ALTER COLUMN ai_target_stage SET DEFAULT 'enriched';

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS whatsapp_notificacao TEXT,
  ADD COLUMN IF NOT EXISTS receber_alertas_wa BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_lead_assigned_at TIMESTAMPTZ;

ALTER TABLE public.wa_instancias
  ADD COLUMN IF NOT EXISTS is_notification_chip BOOLEAN NOT NULL DEFAULT false;

-- Atribui vendedor ao lead (se ainda não atribuído) via round-robin ou vendedor preferencial
-- e retorna o WhatsApp cadastrado do vendedor para envio do alerta pelo chip da empresa.
CREATE OR REPLACE FUNCTION public.wa_assign_next_seller(
  p_org UUID,
  p_lead_id UUID,
  p_preferred_user_id UUID DEFAULT NULL
)
RETURNS TABLE(user_id UUID, whatsapp_notificacao TEXT, seller_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assigned UUID;
  v_chosen_user UUID;
  v_phone TEXT;
  v_name TEXT;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.pertence_a_org(p_org) THEN
    RAISE EXCEPTION 'Acesso negado à organização';
  END IF;

  SELECT l.assigned_to INTO v_assigned
  FROM public.leads l
  WHERE l.id = p_lead_id AND l.org_id = p_org;

  -- 1) Se já tem vendedor atribuído, busca o WhatsApp dele
  IF v_assigned IS NOT NULL THEN
    SELECT m.user_id, m.whatsapp_notificacao, COALESCE(p.full_name, p.email, 'Vendedor')
    INTO v_chosen_user, v_phone, v_name
    FROM public.memberships m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.org_id = p_org
      AND m.user_id = v_assigned
      AND COALESCE(m.receber_alertas_wa, true) = true
    LIMIT 1;

    IF v_chosen_user IS NOT NULL THEN
      RETURN QUERY SELECT v_chosen_user, v_phone, v_name;
      RETURN;
    END IF;
  END IF;

  -- 2) Se há vendedor preferencial configurado na campanha
  IF p_preferred_user_id IS NOT NULL THEN
    SELECT m.user_id, m.whatsapp_notificacao, COALESCE(p.full_name, p.email, 'Vendedor')
    INTO v_chosen_user, v_phone, v_name
    FROM public.memberships m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.org_id = p_org
      AND m.user_id = p_preferred_user_id
      AND COALESCE(m.receber_alertas_wa, true) = true
    LIMIT 1;
  END IF;

  -- 3) Round-robin entre membros da org com WhatsApp de notificação cadastrado
  IF v_chosen_user IS NULL THEN
    SELECT m.user_id, m.whatsapp_notificacao, COALESCE(p.full_name, p.email, 'Vendedor')
    INTO v_chosen_user, v_phone, v_name
    FROM public.memberships m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    WHERE m.org_id = p_org
      AND COALESCE(m.receber_alertas_wa, true) = true
      AND NULLIF(regexp_replace(COALESCE(m.whatsapp_notificacao, ''), '\D', '', 'g'), '') IS NOT NULL
    ORDER BY m.last_lead_assigned_at ASC NULLS FIRST, m.user_id ASC
    LIMIT 1;
  END IF;

  IF v_chosen_user IS NOT NULL THEN
    UPDATE public.leads
    SET assigned_to = v_chosen_user, updated_at = now()
    WHERE id = p_lead_id AND org_id = p_org AND assigned_to IS NULL;

    UPDATE public.memberships
    SET last_lead_assigned_at = now()
    WHERE org_id = p_org AND user_id = v_chosen_user;

    RETURN QUERY SELECT v_chosen_user, v_phone, v_name;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.wa_assign_next_seller(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wa_assign_next_seller(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.wa_assign_next_seller(UUID, UUID, UUID) TO authenticated;
