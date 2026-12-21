-- Concede permissão total ao Super Admin para excluir usuários elegíveis
-- (incluindo contas liberadas ou com histórico: leads, campanhas, buscas, consumo, instâncias e org solo),
-- limpando referências não-cascateadas sem afetar dados de outros usuários.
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

      if to_regclass('public.leads') is not null then
        update public.leads set assigned_to = null where assigned_to = target_id;
        delete from public.leads where user_id = target_id;
      end if;
      if to_regclass('public.notificacoes') is not null then
        update public.notificacoes set criado_por = null where criado_por = target_id;
      end if;
      if to_regclass('public.config_chaves') is not null then
        update public.config_chaves set atualizado_por = null where atualizado_por = target_id;
      end if;
      if to_regclass('public.config_chaves_auditoria') is not null then
        update public.config_chaves_auditoria set alterado_por = null where alterado_por = target_id;
      end if;
      if to_regclass('public.apify_chaves') is not null then
        update public.apify_chaves set criado_por = null where criado_por = target_id;
      end if;
      if to_regclass('public.apify_chaves_auditoria') is not null then
        update public.apify_chaves_auditoria set alterado_por = null where alterado_por = target_id;
      end if;
      if to_regclass('public.campanhas') is not null then
        update public.campanhas set dispatch_released_by = null where dispatch_released_by = target_id;
        delete from public.campanhas where user_id = target_id;
      end if;
      if to_regclass('public.convites') is not null then
        execute 'delete from public.convites where de_user_id = $1 or para_user_id = $1 or por_user_id = $1' using target_id;
      end if;

      delete from public.wa_instancias where user_id = target_id;
      delete from public.redes_buscas where user_id = target_id;
      delete from public.sites_publicados where user_id = target_id;
      delete from public.api_consumption_logs where user_id = target_id;

      if solo_org_ids is not null and array_length(solo_org_ids, 1) > 0 then
        delete from public.wa_instancias where org_id = any(solo_org_ids);
        delete from public.campanhas where org_id = any(solo_org_ids);
        delete from public.leads where org_id = any(solo_org_ids);
        delete from public.redes_buscas where org_id = any(solo_org_ids);
        delete from public.sites_publicados where org_id = any(solo_org_ids);
        delete from public.api_consumption_logs where org_id = any(solo_org_ids);
        delete from public.orgs where id = any(solo_org_ids);
      end if;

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
