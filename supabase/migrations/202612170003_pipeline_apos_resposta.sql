-- Regra do dono: o contato só entra no Pipeline depois de responder (ou quando uma pessoa o coloca lá).
-- O cartão continua sendo o próprio lead; `pipeline_em` diz se ele aparece no quadro.
alter table public.leads add column if not exists pipeline_em timestamptz;
create index if not exists leads_pipeline_org_status_idx
  on public.leads (org_id, status) where pipeline_em is not null;

-- Etapas que só existem depois de conversa ou proposta.
create or replace function public.leads_marcar_pipeline()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.pipeline_em is null and new.status in ('responded', 'meeting', 'won', 'proposta_enviada') then
    new.pipeline_em := now();
  end if;
  return new;
end $$;
drop trigger if exists leads_marcar_pipeline on public.leads;
create trigger leads_marcar_pipeline before insert or update of status on public.leads
  for each row execute function public.leads_marcar_pipeline();

-- Resposta recebida no WhatsApp ou proposta criada coloca o contato no Pipeline.
create or replace function public.lead_entrar_pipeline()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.leads set pipeline_em = now()
   where id = new.lead_id and org_id = new.org_id and pipeline_em is null;
  return new;
end $$;
revoke all on function public.lead_entrar_pipeline() from public, anon, authenticated;
drop trigger if exists wa_resposta_entra_pipeline on public.wa_mensagens;
create trigger wa_resposta_entra_pipeline after insert or update of lead_id on public.wa_mensagens
  for each row when (new.direcao = 'in' and new.lead_id is not null)
  execute function public.lead_entrar_pipeline();
drop trigger if exists proposta_entra_pipeline on public.propostas;
create trigger proposta_entra_pipeline after insert on public.propostas
  for each row when (new.lead_id is not null)
  execute function public.lead_entrar_pipeline();

-- Quem já respondeu, tem proposta ou está em etapa de conversa continua no quadro. Nada é apagado.
update public.leads l set pipeline_em = now()
 where l.pipeline_em is null and (
   l.status in ('responded', 'meeting', 'won', 'proposta_enviada')
   or exists (select 1 from public.wa_mensagens m where m.lead_id = l.id and m.direcao = 'in')
   or exists (select 1 from public.propostas p where p.lead_id = l.id));

create or replace function public.pipeline_status_counts(
  p_search text default null,
  p_channel text default 'all',
  p_responsible text default 'all',
  p_score text default 'all',
  p_created_from timestamptz default null,
  p_created_to timestamptz default null
)
returns table (status text, total bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select l.status, count(*)::bigint
  from public.leads l
  where l.pipeline_em is not null
    and l.status <> 'nurture'
    and (
      coalesce(btrim(p_search), '') = ''
      or l.business_name ilike '%' || btrim(p_search) || '%'
      or l.owner_name ilike '%' || btrim(p_search) || '%'
      or l.phone ilike '%' || btrim(p_search) || '%'
      or l.email ilike '%' || btrim(p_search) || '%'
      or l.website ilike '%' || btrim(p_search) || '%'
    )
    and (
      p_channel = 'all'
      or (p_channel in ('instagram', 'linkedin') and l.origem_fonte = p_channel)
      or (
        p_channel = 'maps'
        and (
          l.origem_fonte = 'google_maps'
          or (
            l.place_id is not null
            and (l.origem_fonte is null or l.origem_fonte not in ('instagram', 'linkedin'))
          )
        )
      )
      or (
        p_channel = 'manual'
        and l.place_id is null
        and (l.origem_fonte is null or l.origem_fonte not in ('instagram', 'linkedin', 'google_maps'))
      )
    )
    and (
      p_responsible = 'all'
      or (p_responsible = 'none' and l.assigned_to is null)
      or l.assigned_to::text = p_responsible
    )
    and (
      p_score = 'all'
      or (p_score = 'high' and l.score >= 80)
      or (p_score = 'medium' and l.score >= 70 and l.score < 80)
      or (p_score = 'qualification' and l.score < 70)
    )
    and (p_created_from is null or l.created_at >= p_created_from)
    and (p_created_to is null or l.created_at <= p_created_to)
  group by l.status
$$;
