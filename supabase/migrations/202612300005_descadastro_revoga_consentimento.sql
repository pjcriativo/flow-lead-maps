-- Descadastro revoga o consentimento em qualquer caminho (IA, tela, opt-out por link).
-- Reativar continua possível: a mesma gravação zera o opt-out e registra o novo consentimento.
create or replace function public.leads_descadastro_revoga_consentimento()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.whatsapp_opt_out is true then
    new.whatsapp_opt_in := false;
  end if;
  return new;
end;
$$;

drop trigger if exists leads_descadastro_revoga_consentimento on public.leads;
create trigger leads_descadastro_revoga_consentimento
before insert or update of whatsapp_opt_out, whatsapp_opt_in on public.leads
for each row execute function public.leads_descadastro_revoga_consentimento();

update public.leads set whatsapp_opt_in = false
where whatsapp_opt_out is true and whatsapp_opt_in is true;
