-- Origem não é autorização: nenhum cliente pode mais conceder opt-in em massa por esta função.
-- A tela deixou de chamá-la; esta revogação fecha também a chamada direta pela API.
revoke execute on function public.wa_grant_prospeccao_optin(uuid, uuid[], text) from authenticated, anon;
