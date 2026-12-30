-- Máquina de prospecção (arquitetura de 30/12, Fase 1): serviços, semana, fluxos versionados,
-- configuração/ativação, execução do dia e registro de ações do orquestrador.
-- Aditiva: não altera dado existente. A ativação só é gravada pela Edge (service_role), depois de
-- simulação conferida; o navegador lê.

begin;

create table if not exists public.prospeccao_servicos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  nome text not null check (char_length(btrim(nome)) between 1 and 120),
  para_quem text not null default '',
  problema text not null default '',
  entrega text not null default '',
  preco_modo text not null default 'nao_mencionar' check (preco_modo in ('preco','faixa','nao_mencionar')),
  preco_texto text not null default '',
  provas text not null default '',
  nichos text[] not null default '{}',
  eh_site boolean not null default false,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.prospeccao_semana (
  org_id uuid not null references public.orgs(id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 0 and 6),
  nicho text not null default '',
  cidade text not null default '',
  uf text not null default '',
  quantidade integer not null default 50 check (quantidade in (50, 100)),
  servico_id uuid references public.prospeccao_servicos(id) on delete set null,
  janela_inicio time not null default '08:30',
  janela_fim time not null default '18:30',
  vendedor_id uuid references auth.users(id) on delete set null,
  pausado boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (org_id, dia_semana),
  check (janela_fim > janela_inicio)
);

create table if not exists public.prospeccao_fluxos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  nome text not null check (char_length(btrim(nome)) between 1 and 120),
  regras jsonb not null default '{}'::jsonb,
  versao integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.prospeccao_fluxo_versoes (
  fluxo_id uuid not null references public.prospeccao_fluxos(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  versao integer not null,
  regras jsonb not null,
  criado_por uuid,
  created_at timestamptz not null default now(),
  primary key (fluxo_id, versao)
);

create or replace function public.prospeccao_fluxo_versionar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.regras is distinct from old.regras then new.versao := old.versao + 1;
    else new.versao := old.versao; end if;
    new.updated_at := now();
  else
    new.versao := 1;
  end if;
  return new;
end $$;
create or replace function public.prospeccao_fluxo_guardar_versao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.prospeccao_fluxo_versoes (fluxo_id, org_id, versao, regras, criado_por)
  values (new.id, new.org_id, new.versao, new.regras, auth.uid())
  on conflict (fluxo_id, versao) do nothing;
  return new;
end $$;
revoke all on function public.prospeccao_fluxo_versionar() from public, anon, authenticated;
revoke all on function public.prospeccao_fluxo_guardar_versao() from public, anon, authenticated;
drop trigger if exists prospeccao_fluxo_versionar on public.prospeccao_fluxos;
create trigger prospeccao_fluxo_versionar before insert or update on public.prospeccao_fluxos
  for each row execute function public.prospeccao_fluxo_versionar();
drop trigger if exists prospeccao_fluxo_guardar on public.prospeccao_fluxos;
create trigger prospeccao_fluxo_guardar after insert or update on public.prospeccao_fluxos
  for each row execute function public.prospeccao_fluxo_guardar_versao();

create table if not exists public.prospeccao_config (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  fluxo_id uuid references public.prospeccao_fluxos(id) on delete set null,
  agente_conta_id uuid references public.wa_agentes_conta(id) on delete set null,
  ritmo text not null default 'conservador' check (ritmo in ('conservador','normal','personalizado')),
  ritmo_custom jsonb,
  chip_ids uuid[] not null default '{}',
  -- Modo de teste: quando preenchido, só estes números podem ser abordados.
  somente_numeros text[] not null default '{}',
  simulacao_assinatura text,
  simulacao_em timestamptz,
  ativa boolean not null default false,
  pausada boolean not null default false,
  pausa_motivo text,
  exige_conferencia boolean not null default false,
  ativada_em timestamptz,
  ativada_por uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.prospeccao_execucoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  data date not null,
  nicho text not null,
  cidade text not null,
  uf text not null default '',
  servico_id uuid references public.prospeccao_servicos(id) on delete set null,
  vendedor_id uuid,
  fluxo_id uuid references public.prospeccao_fluxos(id) on delete set null,
  fluxo_versao integer,
  list_id uuid references public.lead_lists(id) on delete set null,
  campanha_id uuid references public.campanhas(id) on delete set null,
  status text not null default 'buscando' check (status in
    ('buscando','lista_criada','aguardando_autorizacao','disparando','concluida','sem_resultado','erro')),
  contagens jsonb not null default '{}'::jsonb,
  erro text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Uma execução por conta e dia: cair e voltar não busca nem envia duas vezes.
  unique (org_id, data)
);

create table if not exists public.prospeccao_registros (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  execucao_id uuid references public.prospeccao_execucoes(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  no text not null,
  resultado text not null,
  erro text,
  detalhes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists prospeccao_registros_org_idx
  on public.prospeccao_registros (org_id, created_at desc);

alter table public.campanhas
  add column if not exists ritmo jsonb,
  add column if not exists execucao_id uuid references public.prospeccao_execucoes(id) on delete set null;

alter table public.prospeccao_servicos enable row level security;
alter table public.prospeccao_semana enable row level security;
alter table public.prospeccao_fluxos enable row level security;
alter table public.prospeccao_fluxo_versoes enable row level security;
alter table public.prospeccao_config enable row level security;
alter table public.prospeccao_execucoes enable row level security;
alter table public.prospeccao_registros enable row level security;

do $$
declare t text;
begin
  -- Leitura por organização em todas.
  foreach t in array array['prospeccao_servicos','prospeccao_semana','prospeccao_fluxos',
    'prospeccao_fluxo_versoes','prospeccao_config','prospeccao_execucoes','prospeccao_registros']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_leitura', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.pertence_a_org(org_id) or public.eh_super_admin())', t || '_leitura', t);
  end loop;
  -- Cadastro (serviços, semana, fluxos) é editável pela própria conta. Sem DELETE.
  foreach t in array array['prospeccao_servicos','prospeccao_semana','prospeccao_fluxos']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_insercao', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.pertence_a_org(org_id))', t || '_insercao', t);
    execute format('drop policy if exists %I on public.%I', t || '_edicao', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.pertence_a_org(org_id)) with check (public.pertence_a_org(org_id))', t || '_edicao', t);
  end loop;
end $$;

commit;
