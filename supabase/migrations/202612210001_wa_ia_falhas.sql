-- Registro das falhas do provedor de IA do agente do WhatsApp (sobrecarga, saldo, chave).
-- Só a Edge (service role) escreve; só o admin interno lê, pela ação wa_agente_ler.
create table if not exists public.wa_ia_falhas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.orgs(id) on delete set null,
  provedor text not null,
  codigo text,
  motivo text,
  recuperado boolean not null default false,
  criado_em timestamptz not null default now()
);
create index if not exists idx_wa_ia_falhas_recentes on public.wa_ia_falhas (criado_em desc);
alter table public.wa_ia_falhas enable row level security;
-- Sem policies: nenhum usuário comum enxerga ou escreve.
