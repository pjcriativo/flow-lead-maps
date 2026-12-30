-- Um número = um registro vivo por conta. Ao parear de novo o mesmo número, o registro antigo é
-- arquivado (deleted_at): as conversas e o histórico dele continuam, e ele sai de saúde,
-- rodízio e listas. O número não sai do sistema: o registro novo segue no rodízio.

create or replace function public.wa_arquivar_registros_antigos(p_instancia uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_nova record;
  v_total integer;
begin
  select id, org_id, criada_em, status, deleted_at,
         right(regexp_replace(coalesce(numero, ''), '\D', '', 'g'), 8) as fim
    into v_nova
    from public.wa_instancias where id = p_instancia;
  if not found or v_nova.deleted_at is not null or v_nova.status <> 'conectado'
     or length(v_nova.fim) < 8 then
    return 0;
  end if;
  update public.wa_instancias
     set deleted_at = now(), is_notification_chip = false
   where org_id = v_nova.org_id
     and id <> v_nova.id
     and deleted_at is null
     and criada_em < v_nova.criada_em
     and right(regexp_replace(coalesce(numero, ''), '\D', '', 'g'), 8) = v_nova.fim;
  get diagnostics v_total = row_count;
  return v_total;
end $$;
revoke all on function public.wa_arquivar_registros_antigos(uuid) from public, anon, authenticated;

create or replace function public.wa_instancia_sem_duplicata()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.wa_arquivar_registros_antigos(new.id);
  return new;
end $$;

drop trigger if exists wa_instancias_sem_duplicata on public.wa_instancias;
create trigger wa_instancias_sem_duplicata
  after insert or update of numero, status on public.wa_instancias
  for each row
  when (new.status = 'conectado' and new.deleted_at is null and new.numero is not null)
  execute function public.wa_instancia_sem_duplicata();

-- Acerto do que já existe: vale o registro mais novo de cada número.
select public.wa_arquivar_registros_antigos(id)
  from public.wa_instancias
 where deleted_at is null and status = 'conectado' and numero is not null
 order by criada_em desc;
