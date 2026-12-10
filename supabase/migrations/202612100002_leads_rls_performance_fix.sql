-- Corrige statement timeout (HTTP 500 / 57014) nas consultas paginadas e KPIs da tabela `leads`.
-- Causa: `pode_ver_lead(org_id, assigned_to)` e `acesso_ferramenta_liberado()` eram avaliadas
-- linha a linha (6.750+ chamadas por SELECT), impedindo o uso de índices por `org_id`.
-- Solução: mantém exatamente a mesma semântica multi-tenant/RBAC usando funções InitPlan
-- avaliadas 1x por query + índices compostos em `leads(org_id, created_at desc, id asc)` e `(org_id, status)`.

create or replace function public.user_lead_org_roles()
returns table(org_id uuid, papel text)
language sql
stable
security definer
set search_path = public
as $$
  select m.org_id, m.papel::text
  from public.memberships m
  where m.user_id = (select auth.uid());
$$;

grant execute on function public.user_lead_org_roles() to authenticated;

create index if not exists idx_leads_org_created_id
  on public.leads (org_id, created_at desc, id asc);

create index if not exists idx_leads_org_status
  on public.leads (org_id, status);

create index if not exists idx_memberships_user_org
  on public.memberships (user_id, org_id);

drop policy if exists "Acesso liberado à ferramenta" on public.leads;
create policy "Acesso liberado à ferramenta"
  on public.leads
  as restrictive
  for all
  to authenticated
  using ((select public.acesso_ferramenta_liberado()))
  with check ((select public.acesso_ferramenta_liberado()));

drop policy if exists leads_select on public.leads;
create policy leads_select
  on public.leads
  for select
  to authenticated
  using (
    (select public.eh_super_admin())
    or exists (
      select 1
      from public.user_lead_org_roles() r
      where r.org_id = leads.org_id
        and (
          r.papel in ('admin', 'gerente', 'suporte')
          or leads.assigned_to = (select auth.uid())
        )
    )
  );

drop policy if exists leads_upd on public.leads;
create policy leads_upd
  on public.leads
  for update
  to authenticated
  using (
    (select public.eh_super_admin())
    or exists (
      select 1
      from public.user_lead_org_roles() r
      where r.org_id = leads.org_id
        and (
          r.papel in ('admin', 'gerente', 'suporte')
          or leads.assigned_to = (select auth.uid())
        )
    )
  )
  with check (
    (select public.eh_super_admin())
    or exists (
      select 1
      from public.user_lead_org_roles() r
      where r.org_id = leads.org_id
        and (
          r.papel in ('admin', 'gerente', 'suporte')
          or leads.assigned_to = (select auth.uid())
        )
    )
  );
