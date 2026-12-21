-- Exclusão de campanha em uma única operação no servidor (versão 2: solta os envios antes do delete).
-- Antes o navegador fazia DELETE direto e qualquer vínculo ou policy recusava com um erro opaco
-- ("Não foi possível excluir a campanha"). Agora: confere papel, cancela o que ainda não saiu da
-- fila, solta as mensagens já gravadas e apaga a campanha. Leads e listas NUNCA são apagados.
create or replace function public.excluir_campanha(p_campanha uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
  v_cancelados integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Faça login para excluir a campanha.' using errcode = '28000';
  end if;

  select org_id into v_org from public.campanhas where id = p_campanha;
  if not found then
    raise exception 'Campanha não encontrada (talvez já tenha sido excluída).' using errcode = 'P0002';
  end if;

  if not public.wa_role_allowed(v_org, array['admin', 'gerente']) then
    raise exception 'Só administrador ou gerente da organização pode excluir campanhas.'
      using errcode = '42501';
  end if;

  -- O que ainda estava na fila não pode sair depois de a campanha sumir. E TODO envio solta o
  -- vínculo ANTES do delete: o gatilho de integridade do WhatsApp (wa_validate_resource_tenant)
  -- recusa com "resource does not belong to organization" quando o ON DELETE SET NULL de
  -- campanha_leads atualiza um envio que ainda aponta para a campanha já removida.
  update public.wa_envios
     set status = case when status in ('draft', 'pending_approval', 'scheduled', 'queued')
                       then 'cancelled' else status end,
         cancelled_at = case when status in ('draft', 'pending_approval', 'scheduled', 'queued')
                             then now() else cancelled_at end,
         campanha_id = null,
         campanha_lead_id = null,
         updated_at = now()
   where campanha_id = p_campanha
     and org_id = v_org;
  get diagnostics v_cancelados = row_count;

  -- Histórico de conversas continua; só perde o vínculo com a campanha.
  update public.wa_mensagens set campanha_id = null
   where campanha_id = p_campanha and org_id = v_org;
  update public.wa_conversas set campanha_id = null
   where campanha_id = p_campanha and org_id = v_org;

  delete from public.campanhas where id = p_campanha and org_id = v_org;

  return jsonb_build_object('ok', true, 'envios_soltos', v_cancelados);
end;
$$;

revoke all on function public.excluir_campanha(uuid) from public;
grant execute on function public.excluir_campanha(uuid) to authenticated, service_role;
