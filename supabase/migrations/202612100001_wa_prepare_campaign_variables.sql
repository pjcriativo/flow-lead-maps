-- Corrige substituição de variáveis de template em wa_prepare_campaign (2026-12-10).
-- Anteriormente apenas {nome} e {{nome}} eram substituídos, deixando {empresa}, {cargo} e
-- {telefone} literais na mensagem enviada pelo worker.
-- Idempotente: create or replace com a mesma assinatura, mantendo o rodízio de chips intacto.

create or replace function public.wa_prepare_campaign(
  p_org uuid,
  p_campaign uuid,
  p_actor uuid,
  p_scheduled_at timestamptz,
  p_timezone text,
  p_purpose text
)
returns table(queued_count bigint, blocked_count bigint, duplicate_count bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign public.campanhas%rowtype;
  v_instances uuid[];
  v_inserted bigint;
  v_candidates bigint;
  v_effective_schedule timestamptz;
begin
  if not public.wa_delivery_actor_allowed(p_org, p_actor) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if nullif(trim(p_purpose), '') is null then
    raise exception 'communication purpose is required' using errcode = '22023';
  end if;

  select * into v_campaign
  from public.campanhas
  where id = p_campaign and org_id = p_org and canal = 'whatsapp'
  for update;
  if not found then raise exception 'campaign not found' using errcode = 'P0002'; end if;
  if v_campaign.status in ('cancelada','concluida') then
    raise exception 'campaign cannot be prepared' using errcode = '23514';
  end if;
  v_effective_schedule := coalesce(p_scheduled_at, v_campaign.scheduled_at);

  perform 1 from pg_timezone_names where name = p_timezone;
  if not found then raise exception 'invalid timezone' using errcode = '22023'; end if;

  -- Rodízio: os envios são distribuídos entre TODOS os chips de disparo conectados (o worker
  -- ainda reescolhe na hora do envio se o chip cair, bater o teto ou houver contingência).
  select array_agg(i.id order by i.ordem, i.criada_em) into v_instances
  from public.wa_instancias i
  where i.org_id = p_org
    and i.deleted_at is null
    and i.funcao = 'disparo'
    and i.status = 'conectado'
    and i.numero is not null;
  if coalesce(array_length(v_instances, 1), 0) = 0 then
    raise exception 'no connected dispatch instance' using errcode = '55000';
  end if;

  update public.campanha_leads
  set estado = 'aprovado', atualizado_em = now()
  where campanha_id = p_campaign and org_id = p_org and estado = 'pendente';

  select count(*) into v_candidates
  from public.campanha_leads cl
  join public.leads l on l.id = cl.lead_id and l.org_id = cl.org_id
  where cl.campanha_id = p_campaign and cl.org_id = p_org and cl.estado = 'aprovado';

  with candidates as (
    select
      cl.id as campanha_lead_id,
      cl.lead_id,
      regexp_replace(coalesce(l.whatsapp, l.phone, ''), '\D', '', 'g') as recipient,
      l.business_name,
      l.owner_name,
      l.category,
      l.whatsapp,
      l.phone,
      l.whatsapp_opt_in,
      l.whatsapp_opt_in_at,
      l.whatsapp_consent_source,
      l.whatsapp_consent_purpose,
      l.whatsapp_opt_out,
      coalesce(v_campaign.wa_config->>'mensagemPadrao', v_campaign.wa_config#>>'{variacoes,0,texto}', '') as template,
      row_number() over (order by cl.id) as rn
    from public.campanha_leads cl
    join public.leads l on l.id = cl.lead_id and l.org_id = cl.org_id
    where cl.campanha_id = p_campaign
      and cl.org_id = p_org
      and cl.estado = 'aprovado'
  ), prepared as (
    select *,
      case
        when whatsapp_opt_out then 'opt_out'
        when not whatsapp_opt_in or whatsapp_opt_in_at is null then 'consentimento_ausente'
        when nullif(trim(coalesce(whatsapp_consent_source, '')), '') is null then 'origem_consentimento_ausente'
        when nullif(trim(coalesce(whatsapp_consent_purpose, '')), '') is null then 'finalidade_consentimento_ausente'
        when length(recipient) not between 10 and 15 or recipient ~ '^0+$' then 'telefone_invalido'
        when nullif(trim(template), '') is null then 'mensagem_ausente'
        else null
      end as blocked_reason,
      trim(
        replace(replace(
        replace(replace(
        replace(replace(
        replace(replace(
          template,
          '{{nome}}', coalesce(nullif(trim(owner_name), ''), business_name)),
          '{nome}', coalesce(nullif(trim(owner_name), ''), business_name)),
          '{{empresa}}', business_name),
          '{empresa}', business_name),
          '{{cargo}}', coalesce(nullif(trim(category), ''), 'empresa')),
          '{cargo}', coalesce(nullif(trim(category), ''), 'empresa')),
          '{{telefone}}', coalesce(nullif(trim(whatsapp), ''), nullif(trim(phone), ''), '')),
          '{telefone}', coalesce(nullif(trim(whatsapp), ''), nullif(trim(phone), ''), ''))
      ) as immutable_message
    from candidates
  ), inserted as (
    insert into public.wa_envios (
      user_id, org_id, lead_id, instancia_id, campanha_id, campanha_lead_id,
      variacao_id, mensagem, recipient, status, stage, idempotency_key,
      scheduled_at, max_attempts, consent_source, consented_at,
      communication_purpose, blocked_reason, updated_at
    )
    select
      p_actor, p_org, lead_id,
      v_instances[1 + ((rn - 1) % array_length(v_instances, 1))::integer],
      p_campaign, campanha_lead_id,
      'snapshot-v1', immutable_message, recipient,
      case when blocked_reason is not null then 'blocked'
           when v_effective_schedule is not null and v_effective_schedule > now() then 'scheduled'
           else 'queued' end,
      'initial',
      encode(digest(concat_ws('|', p_org::text, p_campaign::text, lead_id::text, recipient, 'initial', immutable_message), 'sha256'), 'hex'),
      coalesce(v_effective_schedule, now()), v_campaign.max_attempts,
      whatsapp_consent_source, whatsapp_opt_in_at, p_purpose, blocked_reason, now()
    from prepared
    on conflict (org_id, idempotency_key) do nothing
    returning status
  )
  select count(*) into v_inserted from inserted;

  update public.campanhas
  set approved_at = now(),
      approved_by = p_actor,
      scheduled_at = v_effective_schedule,
      schedule_timezone = p_timezone,
      status = case when v_effective_schedule is not null and v_effective_schedule > now() then 'agendada' else 'ativa' end,
      atualizado_em = now()
  where id = p_campaign and org_id = p_org;

  return query
  select
    count(*) filter (where e.status in ('queued','scheduled')),
    count(*) filter (where e.status = 'blocked'),
    greatest(v_candidates - v_inserted, 0)
  from public.wa_envios e
  where e.org_id = p_org and e.campanha_id = p_campaign;
end
$$;
