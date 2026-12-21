-- Mídia enviada pelo atendente (foto e áudio). Bucket PRIVADO: só a Edge (service role) grava e
-- gera link assinado de curta duração para o provedor buscar o arquivo.
insert into storage.buckets (id, name, public, file_size_limit)
values ('wa-midia', 'wa-midia', false, 16777216)
on conflict (id) do update set public = false, file_size_limit = 16777216;
