-- Exclusão definitiva de UMA conta BLOQUEADA, mesmo com histórico (leads, campanhas, chips...).
-- A função 089 (admin_delete_pending_users) segue recusando contas com dados; esta é o caminho
-- explícito, irreversível e confirmado na tela, para o super admin limpar contas bloqueadas.
--
-- Garantias:
--   * só super admin (checado aqui, além da Edge);
--   * nunca a própria conta, outro super admin, nem conta com acesso LIBERADO (bloqueie antes);
--   * recusa se houver chip WhatsApp conectado (a sessão ficaria viva no servidor da Evolution);
--   * tudo ou nada: qualquer falha de FK desfaz a exclusão e devolve o motivo.
create or replace function public.admin_delete_blocked_user(
  p_actor_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  alvo public.profiles%rowtype;
  alvo_org_id uuid;
  chips_conectados integer;
  registros integer;
begin
  if not exists (
    select 1 from public.profiles where id = p_actor_id and is_super_admin = true
  ) then
    raise exception 'Acesso negado';
  end if;

  select * into alvo from public.profiles where id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'usuario_nao_encontrado');
  end if;

  if p_user_id = p_actor_id or alvo.is_super_admin then
    return jsonb_build_object('ok', false, 'reason', 'conta_protegida', 'email', alvo.email);
  end if;

  if alvo.acesso_liberado then
    return jsonb_build_object('ok', false, 'reason', 'conta_com_acesso', 'email', alvo.email);
  end if;

  select id into alvo_org_id from public.orgs where dono_user_id = p_user_id limit 1;

  select count(*) into chips_conectados
  from public.wa_instancias
  where (user_id = p_user_id or org_id = alvo_org_id)
    and status in ('conectado', 'aguardando');
  if chips_conectados > 0 then
    return jsonb_build_object(
      'ok', false, 'reason', 'chip_whatsapp_ativo', 'email', alvo.email,
      'chips', chips_conectados
    );
  end if;

  select
    (select count(*) from public.leads where user_id = p_user_id or org_id = alvo_org_id) +
    (select count(*) from public.campanhas where user_id = p_user_id or org_id = alvo_org_id) +
    (select count(*) from public.wa_instancias where user_id = p_user_id or org_id = alvo_org_id)
  into registros;

  begin
    delete from public.orgs where dono_user_id = p_user_id;
    delete from auth.users where id = p_user_id;
    if not found then
      raise exception 'Usuário não encontrado no Auth';
    end if;
  exception when others then
    return jsonb_build_object(
      'ok', false, 'reason', 'falha_deletar', 'email', alvo.email, 'detalhe', sqlerrm
    );
  end;

  return jsonb_build_object(
    'ok', true, 'status', 'deleted', 'user_id', p_user_id, 'email', alvo.email,
    'registros_apagados', registros
  );
end;
$$;

revoke all on function public.admin_delete_blocked_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_blocked_user(uuid, uuid) to service_role;
