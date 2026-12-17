-- wa_prepare_campaign usa digest() (pgcrypto), instalado no schema `extensions`, mas fixava
-- search_path = public. A preparação da fila falhava sempre com "function digest(text, unknown)
-- does not exist": a campanha ficava em rascunho e nada era enviado.
-- Só ajusta o search_path; corpo, rodízio e permissões continuam iguais.
--
-- ATENÇÃO: o cron wa-send-worker está ativo. Depois desta correção, campanha LIBERADA envia.
alter function public.wa_prepare_campaign(uuid, uuid, uuid, timestamptz, text, text)
  set search_path = public, extensions;
