-- Teste de 17/12: a mensagem de um chip da própria empresa virava "lead respondeu", e a resposta
-- do contato nem sempre ficava ligada à campanha.

-- Telefone brasileiro comparável com e sem o 9.
create or replace function public.wa_fone_chave(p text)
returns text language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^(55\d{2})9(\d{8})$', '\1\2')
$$;

-- A resposta herda a campanha da conversa.
create or replace function public.wa_resposta_herda_campanha()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direcao = 'in' and new.campanha_id is null and new.conversa_id is not null then
    select c.campanha_id into new.campanha_id
      from public.wa_conversas c where c.id = new.conversa_id and c.org_id = new.org_id;
  end if;
  return new;
end $$;
revoke all on function public.wa_resposta_herda_campanha() from public, anon, authenticated;
drop trigger if exists wa_resposta_herda_campanha on public.wa_mensagens;
create trigger wa_resposta_herda_campanha before insert on public.wa_mensagens
  for each row execute function public.wa_resposta_herda_campanha();

-- Entre chips da própria empresa só conta como resposta se a conversa veio de uma campanha.
create or replace function public.lead_entrar_pipeline_resposta()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.campanha_id is null and exists (
    select 1 from public.wa_instancias i
     where i.org_id = new.org_id and i.numero is not null
       and public.wa_fone_chave(i.numero) = public.wa_fone_chave(new.numero)
  ) then
    return new;
  end if;
  update public.leads set pipeline_em = now()
   where id = new.lead_id and org_id = new.org_id and pipeline_em is null;
  return new;
end $$;
revoke all on function public.lead_entrar_pipeline_resposta() from public, anon, authenticated;
drop trigger if exists wa_resposta_entra_pipeline on public.wa_mensagens;
create trigger wa_resposta_entra_pipeline after insert or update of lead_id on public.wa_mensagens
  for each row when (new.direcao = 'in' and new.lead_id is not null)
  execute function public.lead_entrar_pipeline_resposta();

-- Histórico: liga as respostas já recebidas à campanha da conversa.
update public.wa_mensagens m set campanha_id = c.campanha_id
  from public.wa_conversas c
 where c.id = m.conversa_id and c.org_id = m.org_id
   and m.direcao = 'in' and m.campanha_id is null and c.campanha_id is not null;
