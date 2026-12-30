-- Acorda o orquestrador da prospecção a cada 5 minutos. Sem semana ativada por um usuário (após
-- simulação conferida), cada execução é um no-op: não busca, não envia e não gasta.
-- Para desligar: select cron.unschedule('prospeccao-orquestrador');
do $$
begin
  if exists (select 1 from cron.job where jobname = 'prospeccao-orquestrador') then
    perform cron.unschedule('prospeccao-orquestrador');
  end if;
end $$;

select cron.schedule(
  'prospeccao-orquestrador',
  '*/5 * * * *',
  $job$
  select net.http_post(
    url := 'https://lyitsavnqwtsoouhcjie.supabase.co/functions/v1/prospeccao-orquestrador',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'followup_cron_secret')
    ),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
