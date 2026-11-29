-- EspIAn — fase 1: tabela de eventos brutos (rode ANTES do phase2.sql)
-- Colunas deduzidas do que api/collect.ts grava e do que o painel lê.
-- Se você já tem a tabela `events` em produção, compare com ela antes de rodar (o script é idempotente).

create table if not exists public.events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  session_id  text not null,
  visitor_id  text,
  type        text not null,
  path        text,
  label       text,
  value       double precision,
  meta        jsonb not null default '{}'::jsonb,
  city        text,
  region      text,
  country     text,
  browser     text,
  os          text
);

create index if not exists events_created_idx on public.events (created_at desc);

-- RLS: ligada em phase2.sql (só o e-mail do admin lê; o servidor grava com a service key).
