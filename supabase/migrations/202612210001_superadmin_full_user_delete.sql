-- Concede permissão total ao Super Admin para excluir usuários elegíveis
-- (incluindo contas liberadas ou com histórico), limpando dinamicamente todas as
-- referências não-cascateadas para solo_org_ids e auth.users/profiles sem afetar
-- organizações com outros membros.
create or replace function public.admin_delete_pending_users(
  p_actor_id uuid,
  p_user_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  target_id uuid;
  target_profile public.profiles%rowtype;
  solo_org_ids uuid[];
  fk record;
  deleted_count integer := 0;
  blocked_count integer := 0;
  failed_count integer := 0;
  results jsonb := '[]'::jsonb;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_actor_id and is_super_admin = true
  ) then
    raise exception 'Acesso negado';
  end if;

  if coalesce(array_length(p_user_ids, 1), 0) = 0
     or array_length(p_user_ids, 1) > 100 then
    raise exception 'Informe entre 1 e 100 usuários';
  end if;

  for target_id in select distinct unnest(p_user_ids)
  loop
    begin
      select * into target_profile
      from public.profiles
      where id = target_id
      for update;

      if not found then
        blocked_count := blocked_count + 1;
        results := results || jsonb_build_array(jsonb_build_object(
          'user_id', target_id, 'status', 'blocked', 'reason', 'usuario_nao_encontrado'
        ));
        continue;
      end if;

      if target_id = p_actor_id then
        blocked_count := blocked_count + 1;
        results := results || jsonb_build_array(jsonb_build_object(
          'user_id', target_id, 'email', target_profile.email,
          'status', 'blocked', 'reason', 'propria_conta'
        ));
        continue;
      end if;

      if target_profile.is_super_admin then
        blocked_count := blocked_count + 1;
        results := results || jsonb_build_array(jsonb_build_object(
          'user_id', target_id, 'email', target_profile.email,
          'status', 'blocked', 'reason', 'conta_protegida'
        ));
        continue;
      end if;

      select array_agg(o.id) into solo_org_ids
      from public.orgs o
      where o.dono_user_id = target_id
        and not exists (
          select 1 from public.memberships m
          where m.org_id = o.id and m.user_id <> target_id
        );

      -- 1) Limpa todas as tabelas que referenciam public.orgs sem CASCADE para as orgs solo
      --    (ordem filhos -> pais para evitar triggers BEFORE UPDATE/SET NULL como wa_validate_resource_tenant)
      if solo_org_ids is not null and array_length(solo_org_ids, 1) > 0 then
        if to_regclass('public.wa_envios') is not null then
          delete from public.wa_envios where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.wa_mensagens') is not null then
          delete from public.wa_mensagens where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.campanha_leads') is not null then
          delete from public.campanha_leads where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.sdr_sugestoes') is not null then
          delete from public.sdr_sugestoes where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.automacao_rodadas') is not null then
          delete from public.automacao_rodadas where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.campanhas') is not null then
          delete from public.campanhas where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.automacao_receitas') is not null then
          delete from public.automacao_receitas where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.wa_instancias') is not null then
          delete from public.wa_instancias where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.propostas') is not null then
          delete from public.propostas where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.leads') is not null then
          delete from public.leads where org_id = any(solo_org_ids);
        end if;
        if to_regclass('public.lead_lists') is not null then
          delete from public.lead_lists where org_id = any(solo_org_ids);
        end if;

        for fk in
          select c.conrelid::regclass as tabela, a.attname as coluna
          from pg_constraint c
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
          where c.contype = 'f'
            and c.confrelid = 'public.orgs'::regclass
            and c.confdeltype not in ('c', 'n')
            and c.conrelid <> 'public.orgs'::regclass
        loop
          execute format('delete from %s where %I = any($1)', fk.tabela, fk.coluna)
            using solo_org_ids;
        end loop;

        delete from public.orgs where id = any(solo_org_ids);
      end if;

      -- 2) Limpa/desvincula todas as FKs não-cascateadas para auth.users e public.profiles
      for fk in
        select c.conrelid::regclass as tabela, a.attname as coluna, a.attnotnull as obrigatorio
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
        where c.contype = 'f'
          and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
          and c.confdeltype not in ('c', 'n')
          and c.conrelid not in ('auth.users'::regclass, 'public.profiles'::regclass)
      loop
        if fk.obrigatorio then
          execute format('delete from %s where %I = $1', fk.tabela, fk.coluna)
            using target_id;
        else
          execute format('update %s set %I = null where %I = $1', fk.tabela, fk.coluna, fk.coluna)
            using target_id;
        end if;
      end loop;

      delete from auth.users where id = target_id;
      if not found then
        raise exception 'Usuário não encontrado no Auth';
      end if;

      deleted_count := deleted_count + 1;
      results := results || jsonb_build_array(jsonb_build_object(
        'user_id', target_id, 'email', target_profile.email, 'status', 'deleted'
      ));
    exception when others then
      failed_count := failed_count + 1;
      results := results || jsonb_build_array(jsonb_build_object(
        'user_id', target_id, 'email', target_profile.email,
        'status', 'failed', 'reason', 'falha_deletar', 'detail', sqlerrm
      ));
    end;
  end loop;

  return jsonb_build_object(
    'ok', failed_count = 0,
    'deleted', deleted_count,
    'blocked', blocked_count,
    'failed', failed_count,
    'results', results
  );
end;
$$;
