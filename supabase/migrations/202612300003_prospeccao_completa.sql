-- Completa a máquina de prospecção: bairro na semana, estados do lead com histórico, atendimento
-- receptivo (desligado por padrão) e fonte paga opcional (desligada, só administrador interno liga).
-- Aditiva: não altera dado existente.

begin;

alter table public.prospeccao_semana
  add column if not exists bairro text not null default '';

alter table public.prospeccao_config
  add column if not exists fonte_paga boolean not null default false,
  add column if not exists teto_usd_mes numeric(8,2) not null default 0 check (teto_usd_mes >= 0),
  add column if not exists receptivo_ativo boolean not null default false,
  add column if not exists receptivo_agente_id uuid references public.wa_agentes_conta(id) on delete set null,
  add column if not exists receptivo_numeros text[] not null default '{}',
  add column if not exists receptivo_regras jsonb not null default '{}'::jsonb;

create table if not exists public.prospeccao_lead_estados (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  estado text not null,
  motivo text not null default '',
  comandado_por text not null check (comandado_por in ('orquestrador','ia','vendedor','usuario')),
  created_at timestamptz not null default now()
);
create index if not exists prospeccao_lead_estados_lead_idx
  on public.prospeccao_lead_estados (org_id, lead_id, id desc);

alter table public.prospeccao_lead_estados enable row level security;
drop policy if exists prospeccao_lead_estados_leitura on public.prospeccao_lead_estados;
create policy prospeccao_lead_estados_leitura on public.prospeccao_lead_estados
  for select to authenticated using (public.pertence_a_org(org_id) or public.eh_super_admin());

commit;
