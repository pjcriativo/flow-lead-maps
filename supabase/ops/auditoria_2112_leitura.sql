-- Conferência SOMENTE LEITURA dos testes de 21/12/2026 (nada é alterado).
-- Rodar: npx supabase db query --linked --read-only -f supabase/ops/auditoria_2112_leitura.sql
-- (um SELECT por vez se a CLI exigir). Final 4716 = cliente de teste; 4998 = chip de prospecção.

-- 1) Registros do mesmo celular em Leads (com e sem o 9): quais existem e qual tem histórico.
select id, business_name, status, whatsapp, phone, whatsapp_opt_out, created_at
from leads
where regexp_replace(coalesce(whatsapp, phone, ''), '\D', '', 'g') ~ '4716$'
order by created_at;

-- 2) Conversas do 4716 e a que campanha pertencem.
select c.id, c.campanha_id, c.contact_name, c.ai_enabled, c.ai_paused, c.ai_turns_count,
       c.lead_id, c.created_at, c.last_message_at
from wa_conversas c
where regexp_replace(coalesce(c.normalized_phone, ''), '\D', '', 'g') ~ '4716$'
order by c.created_at;

-- 3) Notas (alertas, descadastro, custo) dos testes de 21/12.
select n.created_at, left(n.body, 160) as nota, n.conversa_id
from wa_conversa_notas n
where n.created_at >= '2026-12-21'
order by n.created_at;

-- 4) Status do lead de teste e histórico no Pipeline.
select l.id, l.status, l.whatsapp_opt_out, l.whatsapp_opt_out_at, l.updated_at
from leads l
where regexp_replace(coalesce(l.whatsapp, l.phone, ''), '\D', '', 'g') ~ '4716$';

-- 5) Campanhas de WhatsApp: estado e fila (deve estar "concluida" quando a fila esvazia).
select c.id, c.nome, c.status, c.dispatch_enabled,
       (select count(*) from wa_envios e where e.campanha_id = c.id) as envios,
       (select count(*) from wa_envios e where e.campanha_id = c.id
          and e.status in ('scheduled','queued','processing')) as pendentes
from campanhas c
where c.canal = 'whatsapp'
order by c.criada_em desc
limit 20;

-- 6) Mensagens recebidas por campanha: mensagens x contatos distintos (explica o "300%").
select m.campanha_id, count(*) as mensagens, count(distinct m.conversa_id) as contatos
from wa_mensagens m
where m.direcao = 'in' and m.campanha_id is not null
group by m.campanha_id;
