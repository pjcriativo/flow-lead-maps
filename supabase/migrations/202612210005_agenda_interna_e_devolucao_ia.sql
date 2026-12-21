-- Rodada final de 21/12/2026:
--  1) Quem atende a conversa (IA ou humano) e devolução do atendimento para a IA, com nota.
--  2) Agenda interna do Flow Business: disponibilidade, compromissos sem conflito e lembretes.
-- Sem Google Calendar e sem integração externa: o calendário é nosso.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- 1) Atendimento: IA ou humano
-- ---------------------------------------------------------------------------
alter table public.wa_conversas
  add column if not exists atendimento_humano_desde timestamptz,
  add column if not exists ai_devolvida_em timestamptz;

-- Assumir: a IA para e a conversa fica registrada como atendimento humano.
create or replace function public.wa_set_conversation_ai_paused(
  p_org uuid, p_conversa_id uuid, p_paused boolean
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_rows integer := 0;
  v_antes boolean;
  v_nome text;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if not (public.eh_super_admin() or public.pertence_a_org(p_org)) then
    raise exception 'Acesso negado à organização';
  end if;

  select ai_paused into v_antes from public.wa_conversas where id = p_conversa_id and org_id = p_org;
  if not found then return false; end if;

  update public.wa_conversas
     set ai_paused = coalesce(p_paused, true),
         atendimento_humano_desde = case when coalesce(p_paused, true) and not coalesce(v_antes, false)
                                         then now() else atendimento_humano_desde end,
         updated_at = now()
   where id = p_conversa_id and org_id = p_org;
  get diagnostics v_rows = row_count;

  if coalesce(p_paused, true) and not coalesce(v_antes, false) then
    select coalesce(nullif(btrim(p.full_name), ''), p.email, 'Vendedor') into v_nome
      from public.profiles p where p.id = auth.uid();
    insert into public.wa_conversa_notas (org_id, conversa_id, author_id, body)
    values (p_org, p_conversa_id, null,
            '[Atendimento] ' || coalesce(v_nome, 'Vendedor') || ' assumiu a conversa. A IA não responde até ser chamada de volta.');
  end if;
  return v_rows > 0;
end $$;
revoke all on function public.wa_set_conversation_ai_paused(uuid, uuid, boolean) from public;
grant execute on function public.wa_set_conversation_ai_paused(uuid, uuid, boolean) to authenticated;

-- Devolver: o atendimento volta para o agente de IA, que retoma com o histórico da conversa.
create or replace function public.wa_devolver_para_ia(p_org uuid, p_conversa_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_conv record;
  v_nome text;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if not (public.eh_super_admin() or public.pertence_a_org(p_org)) then
    raise exception 'Acesso negado à organização';
  end if;

  select id, ai_enabled, ai_paused, lead_id into v_conv
    from public.wa_conversas where id = p_conversa_id and org_id = p_org for update;
  if not found then return false; end if;
  if not v_conv.ai_enabled then
    raise exception 'A IA não está habilitada nesta conversa.';
  end if;
  if exists (select 1 from public.leads l where l.id = v_conv.lead_id and l.org_id = p_org and l.whatsapp_opt_out) then
    raise exception 'Este contato pediu para não receber mensagens: a IA não pode retomar.';
  end if;
  if not v_conv.ai_paused then return true; end if; -- já está com a IA

  update public.wa_conversas
     set ai_paused = false,
         ai_turns_count = 0,
         ai_devolvida_em = now(),
         atendimento_humano_desde = null,
         updated_at = now()
   where id = p_conversa_id and org_id = p_org;

  select coalesce(nullif(btrim(p.full_name), ''), p.email, 'Vendedor') into v_nome
    from public.profiles p where p.id = auth.uid();
  insert into public.wa_conversa_notas (org_id, conversa_id, author_id, body)
  values (p_org, p_conversa_id, null,
          '[Atendimento] ' || coalesce(v_nome, 'Vendedor') || ' devolveu o atendimento ao agente de IA. A IA retoma com o histórico, sem repetir o que já foi respondido.');
  return true;
end $$;
revoke all on function public.wa_devolver_para_ia(uuid, uuid) from public;
grant execute on function public.wa_devolver_para_ia(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Agenda interna
-- ---------------------------------------------------------------------------
create table if not exists public.agenda_disponibilidade (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 0 and 6), -- 0 = domingo
  ativo boolean not null default true,
  inicio time not null default '09:00',
  fim time not null default '18:00',
  check (fim > inicio),
  unique (org_id, user_id, dia_semana)
);

create table if not exists public.agenda_compromissos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  vendedor_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  conversa_id uuid references public.wa_conversas(id) on delete set null,
  campanha_id uuid references public.campanhas(id) on delete set null,
  titulo text not null check (char_length(btrim(titulo)) between 1 and 160),
  inicio timestamptz not null,
  fim timestamptz not null,
  status text not null default 'agendado' check (status in ('agendado', 'cancelado', 'concluido')),
  origem text not null default 'manual' check (origem in ('sdr', 'manual')),
  notas text check (notas is null or char_length(notas) <= 2000),
  historico jsonb not null default '[]'::jsonb,
  criado_por uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (fim > inicio),
  -- Um vendedor não pode ter dois compromissos ativos no mesmo horário.
  constraint agenda_sem_conflito exclude using gist (
    vendedor_id with =, tstzrange(inicio, fim, '[)') with &&
  ) where (status = 'agendado')
);
create index if not exists agenda_compromissos_org_inicio_idx
  on public.agenda_compromissos (org_id, inicio);
create index if not exists agenda_compromissos_lead_idx
  on public.agenda_compromissos (lead_id) where lead_id is not null;

create table if not exists public.agenda_lembretes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  compromisso_id uuid not null references public.agenda_compromissos(id) on delete cascade,
  tipo text not null check (tipo in ('d1', 'h2', 'm10', 'm10_vendedor')),
  enviar_em timestamptz not null,
  status text not null default 'pendente'
    check (status in ('pendente', 'enviado', 'cancelado', 'falhou', 'ignorado')),
  tentativas integer not null default 0,
  enviado_em timestamptz,
  erro text,
  motivo text,
  unique (compromisso_id, tipo)
);
create index if not exists agenda_lembretes_pendentes_idx
  on public.agenda_lembretes (enviar_em) where status = 'pendente';

alter table public.agenda_disponibilidade enable row level security;
alter table public.agenda_compromissos enable row level security;
alter table public.agenda_lembretes enable row level security;

drop policy if exists agenda_disponibilidade_leitura on public.agenda_disponibilidade;
create policy agenda_disponibilidade_leitura on public.agenda_disponibilidade
  for select to authenticated using (public.pertence_a_org(org_id) or public.eh_super_admin());
drop policy if exists agenda_compromissos_leitura on public.agenda_compromissos;
create policy agenda_compromissos_leitura on public.agenda_compromissos
  for select to authenticated using (public.pertence_a_org(org_id) or public.eh_super_admin());
drop policy if exists agenda_lembretes_leitura on public.agenda_lembretes;
create policy agenda_lembretes_leitura on public.agenda_lembretes
  for select to authenticated using (public.pertence_a_org(org_id) or public.eh_super_admin());
-- Escrita só pelas funções abaixo (conflito, lembretes e registro na conversa andam juntos).

-- Horários livres reais: janela do vendedor menos os compromissos já marcados.
create or replace function public.agenda_horarios_livres(
  p_org uuid, p_vendedor uuid,
  p_dias integer default 7, p_duracao_min integer default 30, p_antecedencia_min integer default 120
) returns table (slot_inicio timestamptz, slot_fim timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz constant text := 'America/Sao_Paulo';
  v_tem_config boolean;
begin
  if auth.uid() is not null and not (public.pertence_a_org(p_org) or public.eh_super_admin()) then
    raise exception 'Acesso negado à organização';
  end if;
  p_dias := least(greatest(coalesce(p_dias, 7), 1), 30);
  p_duracao_min := least(greatest(coalesce(p_duracao_min, 30), 15), 240);
  select exists (select 1 from public.agenda_disponibilidade d
                  where d.org_id = p_org and d.user_id = p_vendedor) into v_tem_config;

  return query
  with dias as (
    select g::date as dia
      from generate_series((now() at time zone v_tz)::date,
                           (now() at time zone v_tz)::date + p_dias, interval '1 day') g
  ),
  janelas as (
    select d.dia,
           case when v_tem_config then a.inicio else time '09:00' end as ini,
           case when v_tem_config then a.fim else time '18:00' end as fi
      from dias d
      left join public.agenda_disponibilidade a
        on a.org_id = p_org and a.user_id = p_vendedor and a.dia_semana = extract(dow from d.dia)::int
     where (v_tem_config and coalesce(a.ativo, false))
        or (not v_tem_config and extract(isodow from d.dia) between 1 and 5)
  ),
  slots as (
    select (t at time zone v_tz) as s
      from janelas j,
           generate_series(j.dia + j.ini, j.dia + j.fi - make_interval(mins => p_duracao_min),
                           make_interval(mins => p_duracao_min)) t
  )
  select sl.s, sl.s + make_interval(mins => p_duracao_min)
    from slots sl
   where sl.s >= now() + make_interval(mins => p_antecedencia_min)
     and not exists (
       select 1 from public.agenda_compromissos c
        where c.org_id = p_org and c.vendedor_id = p_vendedor and c.status = 'agendado'
          and tstzrange(c.inicio, c.fim, '[)') && tstzrange(sl.s, sl.s + make_interval(mins => p_duracao_min), '[)'))
   order by sl.s;
end $$;
revoke all on function public.agenda_horarios_livres(uuid, uuid, integer, integer, integer) from public;
grant execute on function public.agenda_horarios_livres(uuid, uuid, integer, integer, integer) to authenticated, service_role;

-- Cronograma de lembretes: um por tipo (sem duplicar). Reprogramar atualiza a mesma linha.
create or replace function public.agenda__criar_lembretes(p_comp uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  c record;
  v_optout boolean;
  r record;
  v_quando timestamptz;
  v_status text;
  v_motivo text;
begin
  select * into c from public.agenda_compromissos where id = p_comp;
  if not found then return; end if;
  select coalesce(bool_or(l.whatsapp_opt_out), false) into v_optout
    from public.leads l where l.id = c.lead_id and l.org_id = c.org_id;
  for r in select * from (values
      ('d1', interval '24 hours'), ('h2', interval '2 hours'),
      ('m10', interval '10 minutes'), ('m10_vendedor', interval '10 minutes')
    ) as t(tipo, antes)
  loop
    v_quando := c.inicio - r.antes;
    v_motivo := null;
    if c.status <> 'agendado' then
      v_status := 'cancelado'; v_motivo := 'compromisso não está agendado';
    elsif r.tipo <> 'm10_vendedor' and v_optout then
      v_status := 'cancelado'; v_motivo := 'contato descadastrado';
    elsif r.tipo <> 'm10_vendedor' and c.conversa_id is null then
      v_status := 'ignorado'; v_motivo := 'sem conversa de WhatsApp para avisar o cliente';
    elsif v_quando <= now() then
      v_status := 'ignorado'; v_motivo := 'horário do lembrete já passou quando a reunião foi marcada';
    else
      v_status := 'pendente';
    end if;
    insert into public.agenda_lembretes (org_id, compromisso_id, tipo, enviar_em, status, motivo)
    values (c.org_id, c.id, r.tipo, v_quando, v_status, v_motivo)
    on conflict (compromisso_id, tipo) do update
      set enviar_em = excluded.enviar_em, status = excluded.status, motivo = excluded.motivo,
          tentativas = 0, enviado_em = null, erro = null;
  end loop;
end $$;
revoke all on function public.agenda__criar_lembretes(uuid) from public, anon, authenticated;

create or replace function public.agenda__nota(p_org uuid, p_conversa uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_conversa is null then return; end if;
  insert into public.wa_conversa_notas (org_id, conversa_id, author_id, body)
  values (p_org, p_conversa, null, left(p_texto, 4000));
exception when others then null; -- o registro na conversa nunca derruba o agendamento
end $$;
revoke all on function public.agenda__nota(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.agenda__fmt(p timestamptz)
returns text language sql stable set search_path = public as $$
  select to_char(p at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI')
$$;

create or replace function public.agenda__historico(p_id uuid, p_evento text, p_detalhe text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.agenda_compromissos
     set historico = historico || jsonb_build_array(jsonb_build_object(
           'em', now(), 'evento', p_evento, 'detalhe', p_detalhe, 'por', auth.uid())),
         updated_at = now()
   where id = p_id;
end $$;
revoke all on function public.agenda__historico(uuid, text, text) from public, anon, authenticated;

create or replace function public.agenda_agendar(
  p_org uuid, p_vendedor uuid, p_inicio timestamptz,
  p_duracao_min integer default 30,
  p_lead_id uuid default null, p_conversa_id uuid default null,
  p_titulo text default null, p_origem text default 'manual',
  p_notas text default null, p_campanha_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_conversa uuid := p_conversa_id;
  v_titulo text := nullif(btrim(coalesce(p_titulo, '')), '');
  v_lead_nome text;
  v_lead_status text;
begin
  if auth.uid() is not null and not (public.pertence_a_org(p_org) or public.eh_super_admin()) then
    raise exception 'Acesso negado à organização';
  end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_vendedor) then
    raise exception 'vendedor_invalido';
  end if;
  if p_inicio is null or p_inicio <= now() then raise exception 'horario_no_passado'; end if;
  p_duracao_min := least(greatest(coalesce(p_duracao_min, 30), 15), 240);

  if p_lead_id is not null then
    select business_name, status into v_lead_nome, v_lead_status from public.leads where id = p_lead_id and org_id = p_org;
    if not found then raise exception 'lead_invalido'; end if;
    if v_conversa is null then
      select c.id into v_conversa from public.wa_conversas c
       where c.lead_id = p_lead_id and c.org_id = p_org
       order by c.last_message_at desc nulls last limit 1;
    end if;
  end if;
  v_titulo := coalesce(v_titulo, 'Reunião com ' || coalesce(v_lead_nome, 'cliente'));

  begin
    insert into public.agenda_compromissos
      (org_id, vendedor_id, lead_id, conversa_id, campanha_id, titulo, inicio, fim, origem, notas, criado_por, historico)
    values (p_org, p_vendedor, p_lead_id, v_conversa, p_campanha_id, v_titulo, p_inicio,
            p_inicio + make_interval(mins => p_duracao_min),
            case when p_origem = 'sdr' then 'sdr' else 'manual' end, p_notas, auth.uid(),
            jsonb_build_array(jsonb_build_object('em', now(), 'evento', 'agendado',
              'detalhe', 'Reunião marcada para ' || public.agenda__fmt(p_inicio), 'por', auth.uid())))
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'conflito_agenda';
  end;

  perform public.agenda__criar_lembretes(v_id);

  if p_lead_id is not null and v_lead_status is distinct from 'won' and v_lead_status is distinct from 'meeting' then
    perform public.wa_ai_move_lead_kanban(p_org, p_lead_id, 'meeting', v_conversa,
      'Reunião agendada para ' || public.agenda__fmt(p_inicio));
  end if;
  perform public.agenda__nota(p_org, v_conversa,
    '[Agenda] Reunião agendada para ' || public.agenda__fmt(p_inicio) ||
    '. Lembretes: 1 dia antes, 2 horas antes e 10 minutos antes.');
  return v_id;
end $$;
revoke all on function public.agenda_agendar(uuid, uuid, timestamptz, integer, uuid, uuid, text, text, text, uuid) from public;
grant execute on function public.agenda_agendar(uuid, uuid, timestamptz, integer, uuid, uuid, text, text, text, uuid) to authenticated, service_role;

create or replace function public.agenda_cancelar(p_org uuid, p_id uuid, p_motivo text default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if auth.uid() is not null and not (public.pertence_a_org(p_org) or public.eh_super_admin()) then
    raise exception 'Acesso negado à organização';
  end if;
  select * into c from public.agenda_compromissos where id = p_id and org_id = p_org for update;
  if not found then return false; end if;
  if c.status <> 'agendado' then return false; end if;
  update public.agenda_compromissos set status = 'cancelado', updated_at = now() where id = p_id;
  update public.agenda_lembretes
     set status = 'cancelado', motivo = 'reunião cancelada'
   where compromisso_id = p_id and status = 'pendente';
  perform public.agenda__historico(p_id, 'cancelado', coalesce(nullif(btrim(p_motivo), ''), 'sem motivo informado'));
  perform public.agenda__nota(p_org, c.conversa_id,
    '[Agenda] Reunião de ' || public.agenda__fmt(c.inicio) || ' cancelada' ||
    coalesce(': ' || nullif(btrim(p_motivo), ''), '') || '. Lembretes interrompidos.');
  return true;
end $$;
revoke all on function public.agenda_cancelar(uuid, uuid, text) from public;
grant execute on function public.agenda_cancelar(uuid, uuid, text) to authenticated, service_role;

create or replace function public.agenda_remarcar(
  p_org uuid, p_id uuid, p_novo_inicio timestamptz, p_motivo text default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare c record; v_dur interval;
begin
  if auth.uid() is not null and not (public.pertence_a_org(p_org) or public.eh_super_admin()) then
    raise exception 'Acesso negado à organização';
  end if;
  if p_novo_inicio is null or p_novo_inicio <= now() then raise exception 'horario_no_passado'; end if;
  select * into c from public.agenda_compromissos where id = p_id and org_id = p_org for update;
  if not found or c.status <> 'agendado' then return false; end if;
  v_dur := c.fim - c.inicio;
  begin
    update public.agenda_compromissos
       set inicio = p_novo_inicio, fim = p_novo_inicio + v_dur, updated_at = now()
     where id = p_id;
  exception when exclusion_violation then
    raise exception 'conflito_agenda';
  end;
  perform public.agenda__criar_lembretes(p_id); -- reprograma as mesmas linhas, sem duplicar
  perform public.agenda__historico(p_id, 'remarcado',
    'De ' || public.agenda__fmt(c.inicio) || ' para ' || public.agenda__fmt(p_novo_inicio) ||
    coalesce(' (' || nullif(btrim(p_motivo), '') || ')', ''));
  perform public.agenda__nota(p_org, c.conversa_id,
    '[Agenda] Reunião remarcada de ' || public.agenda__fmt(c.inicio) || ' para ' ||
    public.agenda__fmt(p_novo_inicio) || '. Lembretes reprogramados.');
  return true;
end $$;
revoke all on function public.agenda_remarcar(uuid, uuid, timestamptz, text) from public;
grant execute on function public.agenda_remarcar(uuid, uuid, timestamptz, text) to authenticated, service_role;

-- Descadastro: os lembretes ao cliente param (o do vendedor continua) e o registro fica nos dois lugares.
create or replace function public.agenda_parar_lembretes_lead(p_org uuid, p_lead_id uuid, p_motivo text default 'descadastro')
returns integer
language plpgsql security definer set search_path = public as $$
declare c record; v_total integer := 0; v_n integer;
begin
  if auth.uid() is not null and not (public.pertence_a_org(p_org) or public.eh_super_admin()) then
    raise exception 'Acesso negado à organização';
  end if;
  for c in select * from public.agenda_compromissos
            where org_id = p_org and lead_id = p_lead_id and status = 'agendado' and fim > now()
  loop
    update public.agenda_lembretes
       set status = 'cancelado', motivo = coalesce(p_motivo, 'descadastro')
     where compromisso_id = c.id and status = 'pendente' and tipo <> 'm10_vendedor';
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
    perform public.agenda__historico(c.id, 'lembretes_parados',
      'Lembretes ao cliente interrompidos (' || coalesce(p_motivo, 'descadastro') || ')');
    perform public.agenda__nota(p_org, c.conversa_id,
      '[Agenda] Lembretes da reunião de ' || public.agenda__fmt(c.inicio) ||
      ' interrompidos: contato pediu para não receber mensagens. A reunião continua na agenda do vendedor.');
  end loop;
  return v_total;
end $$;
revoke all on function public.agenda_parar_lembretes_lead(uuid, uuid, text) from public;
grant execute on function public.agenda_parar_lembretes_lead(uuid, uuid, text) to authenticated, service_role;

-- Disponibilidade semanal do vendedor: o próprio vendedor ou admin/gerente.
create or replace function public.agenda_salvar_disponibilidade(p_org uuid, p_user uuid, p_dias jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if not (public.eh_super_admin() or public.pertence_a_org(p_org)) then
    raise exception 'Acesso negado à organização';
  end if;
  if not (public.eh_super_admin() or auth.uid() = p_user
          or public.papel_do_usuario(p_org) in ('admin', 'gerente')) then
    raise exception 'Apenas o próprio vendedor, administradores ou gerentes alteram a disponibilidade';
  end if;
  if jsonb_typeof(p_dias) <> 'array' then raise exception 'formato_invalido'; end if;
  delete from public.agenda_disponibilidade where org_id = p_org and user_id = p_user;
  for v in select * from jsonb_array_elements(p_dias) loop
    insert into public.agenda_disponibilidade (org_id, user_id, dia_semana, ativo, inicio, fim)
    values (p_org, p_user, (v->>'dia_semana')::smallint, coalesce((v->>'ativo')::boolean, true),
            (v->>'inicio')::time, (v->>'fim')::time);
  end loop;
  return true;
end $$;
revoke all on function public.agenda_salvar_disponibilidade(uuid, uuid, jsonb) from public;
grant execute on function public.agenda_salvar_disponibilidade(uuid, uuid, jsonb) to authenticated;
