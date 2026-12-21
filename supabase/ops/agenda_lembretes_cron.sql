-- NÃO APLICAR sem ordem explícita do Marcos: este cron faz a agenda MANDAR WhatsApp para clientes
-- reais (lembretes de 1 dia, 2 horas e 10 minutos antes) e ao vendedor (10 minutos antes).
-- Enquanto não for aplicado, os lembretes ficam gravados como "pendente" e nada é enviado.
-- Para desligar depois: select cron.unschedule('agenda-lembretes');
do $$
begin
  if exists (select 1 from cron.job where jobname = 'agenda-lembretes') then
    perform cron.unschedule('agenda-lembretes');
  end if;
end $$;

select cron.schedule(
  'agenda-lembretes',
  '* * * * *',
  $job$
  select net.http_post(
    url := 'https://lyitsavnqwtsoouhcjie.supabase.co/functions/v1/agenda-lembretes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'followup_cron_secret')
    ),
    body := '{"limit":20}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
