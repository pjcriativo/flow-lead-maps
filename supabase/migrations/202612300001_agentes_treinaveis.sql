-- Treinamento do agente de WhatsApp (rodada 30/12).
-- Os 6 agentes-base vivem no código (modelo da Flow Genius, nunca editável pela conta). Ao usar um
-- agente, a conta ganha a CÓPIA dela nesta tabela, com o treinamento (campos simples + prompt final).
-- Editar a cópia nunca toca o modelo base nem a cópia de outra organização (RLS por org_id).

create table if not exists public.wa_agentes_conta (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  base_id text not null check (base_id in
    ('boas_vindas', 'qualificacao', 'follow_up', 'agendamento', 'recuperacao', 'atendimento')),
  nome text not null check (char_length(btrim(nome)) between 1 and 120),
  -- Campos simples: quem atende, empresa, oferta, serviços e preços, tom, perguntas, objeções,
  -- quando transferir e regra de agenda.
  campos jsonb not null default '{}'::jsonb,
  -- System prompt que o agente realmente usa. Composto dos campos; pode ser editado em texto livre.
  prompt text not null check (char_length(btrim(prompt)) between 1 and 12000),
  prompt_livre boolean not null default false,
  versao integer not null default 1 check (versao >= 1),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, base_id)
);

alter table public.wa_agentes_conta enable row level security;

drop policy if exists wa_agentes_conta_leitura on public.wa_agentes_conta;
create policy wa_agentes_conta_leitura on public.wa_agentes_conta
  for select to authenticated using (public.pertence_a_org(org_id) or public.eh_super_admin());
drop policy if exists wa_agentes_conta_insercao on public.wa_agentes_conta;
create policy wa_agentes_conta_insercao on public.wa_agentes_conta
  for insert to authenticated with check (public.pertence_a_org(org_id));
drop policy if exists wa_agentes_conta_edicao on public.wa_agentes_conta;
create policy wa_agentes_conta_edicao on public.wa_agentes_conta
  for update to authenticated
  using (public.pertence_a_org(org_id)) with check (public.pertence_a_org(org_id));
-- Sem DELETE: restaurar o padrão regrava a cópia; nada some e o histórico fica.

-- Cada edição sobe a versão e registra a hora, no banco, sem depender do navegador.
create or replace function public.wa_agentes_conta_versionar() returns trigger
language plpgsql as $$
begin
  if new.prompt is distinct from old.prompt or new.campos is distinct from old.campos then
    new.versao := old.versao + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists wa_agentes_conta_versionar on public.wa_agentes_conta;
create trigger wa_agentes_conta_versionar before update on public.wa_agentes_conta
  for each row execute function public.wa_agentes_conta_versionar();

-- A campanha aponta para o agente treinado da conta. Vale das próximas respostas em diante;
-- campanhas antigas continuam com o prompt que já tinham.
alter table public.campanhas
  add column if not exists agente_conta_id uuid references public.wa_agentes_conta(id) on delete set null;

-- Qual agente/versão respondeu por último em cada conversa (a nota [Agente IA] registra a troca).
alter table public.wa_conversas
  add column if not exists ai_agente_id uuid references public.wa_agentes_conta(id) on delete set null,
  add column if not exists ai_agente_versao integer;
