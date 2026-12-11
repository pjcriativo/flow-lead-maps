-- Ponte de Prospecção Automática com IA: Campanhas <-> WhatsApp <-> Agente SDR <-> CRM Kanban
-- 1) Colunas de IA em public.campanhas e public.wa_conversas
-- 2) RPC wa_grant_prospeccao_optin para liberar disparo B2B de listas recém-prospectadas
-- 3) RPC wa_ai_move_lead_kanban para mover lead no Kanban e registrar nota/motivo

ALTER TABLE public.campanhas
  ADD COLUMN IF NOT EXISTS ai_auto_reply BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_prompt TEXT,
  ADD COLUMN IF NOT EXISTS ai_max_turns INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS ai_target_stage TEXT NOT NULL DEFAULT 'responded';

ALTER TABLE public.wa_conversas
  ADD COLUMN IF NOT EXISTS campanha_id UUID REFERENCES public.campanhas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ai_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_turns_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_prompt TEXT,
  ADD COLUMN IF NOT EXISTS ai_last_reply_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_wa_conversas_ai_active
  ON public.wa_conversas (org_id, ai_enabled, ai_paused)
  WHERE ai_enabled = true AND ai_paused = false;

-- Concede opt-in B2B para leads selecionados da organização ao iniciar Prospecção Automática com IA
CREATE OR REPLACE FUNCTION public.wa_grant_prospeccao_optin(
  p_org UUID,
  p_lead_ids UUID[],
  p_source TEXT DEFAULT 'prospeccao_ia_google_maps'
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória';
  END IF;

  IF NOT public.pertence_a_org(p_org) THEN
    RAISE EXCEPTION 'Acesso negado à organização';
  END IF;

  IF p_lead_ids IS NULL OR array_length(p_lead_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.leads
  SET
    whatsapp_opt_in = true,
    whatsapp_opt_in_at = COALESCE(whatsapp_opt_in_at, now()),
    whatsapp_consent_source = COALESCE(NULLIF(trim(p_source), ''), 'prospeccao_ia_google_maps'),
    whatsapp_consent_purpose = 'prospeccao_b2b_ia',
    updated_at = now()
  WHERE org_id = p_org
    AND id = ANY(p_lead_ids)
    AND COALESCE(whatsapp_opt_out, false) = false
    AND (
      NULLIF(trim(COALESCE(whatsapp, '')), '') IS NOT NULL
      OR NULLIF(trim(COALESCE(phone, '')), '') IS NOT NULL
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.wa_grant_prospeccao_optin(UUID, UUID[], TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wa_grant_prospeccao_optin(UUID, UUID[], TEXT) TO authenticated;

-- Move lead no Kanban (leads.status) a partir do backend (service_role) ou usuário da org
CREATE OR REPLACE FUNCTION public.wa_ai_move_lead_kanban(
  p_org UUID,
  p_lead_id UUID,
  p_status TEXT,
  p_conversa_id UUID DEFAULT NULL,
  p_nota TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed CONSTANT TEXT[] := ARRAY[
    'new', 'contacted', 'enriched', 'nurture',
    'proposta_enviada', 'responded', 'meeting', 'won', 'lost'
  ];
  v_rows INTEGER := 0;
BEGIN
  IF p_status IS NULL OR NOT (p_status = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'Status de pipeline inválido: %', p_status;
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.pertence_a_org(p_org) THEN
    RAISE EXCEPTION 'Acesso negado à organização';
  END IF;

  UPDATE public.leads
  SET
    status = p_status,
    last_contacted_at = COALESCE(last_contacted_at, now()),
    notes = CASE
      WHEN NULLIF(trim(COALESCE(p_nota, '')), '') IS NOT NULL
        THEN left(
          CASE
            WHEN NULLIF(trim(COALESCE(notes, '')), '') IS NULL THEN '[IA] ' || trim(p_nota)
            ELSE '[IA] ' || trim(p_nota) || E'\n' || notes
          END,
          4000
        )
      ELSE notes
    END,
    updated_at = now()
  WHERE id = p_lead_id
    AND org_id = p_org;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows > 0 AND p_conversa_id IS NOT NULL AND NULLIF(trim(COALESCE(p_nota, '')), '') IS NOT NULL THEN
    INSERT INTO public.wa_conversa_notas (org_id, conversa_id, author_id, body)
    VALUES (p_org, p_conversa_id, NULL, '[Agente IA -> Kanban: ' || p_status || '] ' || trim(p_nota));
  END IF;

  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.wa_ai_move_lead_kanban(UUID, UUID, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wa_ai_move_lead_kanban(UUID, UUID, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.wa_ai_move_lead_kanban(UUID, UUID, TEXT, UUID, TEXT) TO authenticated;
