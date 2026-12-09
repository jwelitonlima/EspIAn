-- EspIAn · Fase 3 — endurecimento de segurança (rode depois do phase2.sql). Pode rodar mais de uma vez.

-- 1) search_path fixo nas funções (aviso "Function Search Path Mutable" do Supabase).
alter function public.is_espian_admin() set search_path = '';

-- 2) Limite de requisições compartilhado entre todas as instâncias da Vercel (usado por api/_limite.ts).
create table if not exists public.espian_rate_limits (
  chave  text primary key,          -- ex.: "collect:<hash do IP>" (nunca o IP puro)
  inicio timestamptz not null,
  total  integer not null
);
alter table public.espian_rate_limits enable row level security;
revoke all on public.espian_rate_limits from anon, authenticated;
grant select, insert, update, delete on public.espian_rate_limits to service_role;
drop policy if exists "service_all_rate_limits" on public.espian_rate_limits;
create policy "service_all_rate_limits" on public.espian_rate_limits for all to service_role using (true) with check (true);

-- Retorna TRUE quando a chave passou do limite na janela atual (requisição deve ser bloqueada).
create or replace function public.espian_rate_limit(p_chave text, p_max integer, p_janela_s integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  insert into public.espian_rate_limits as t (chave, inicio, total)
  values (left(p_chave, 120), now(), 1)
  on conflict (chave) do update set
    inicio = case when t.inicio < now() - make_interval(secs => p_janela_s) then now() else t.inicio end,
    total  = case when t.inicio < now() - make_interval(secs => p_janela_s) then 1 else t.total + 1 end
  returning t.total into v_total;
  return v_total > p_max;
end;
$$;
revoke execute on function public.espian_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.espian_rate_limit(text, integer, integer) to service_role;

-- 3) Expurgo: também apaga contadores antigos.
create or replace function public.espian_purge(days integer default 90)
returns void
language sql
set search_path = ''
as $$
  delete from public.events where created_at < now() - make_interval(days => days);
  delete from public.sessions where started_at < now() - make_interval(days => days);
  delete from public.espian_rate_limits where inicio < now() - interval '1 day';
$$;
