-- Historique des notifications envoyées (07/12/2026). Accès uniquement par le serveur (clé service) :
-- RLS activé, aucune politique publique. Conservation : 90 jours (nettoyage quotidien). PAPER uniquement, LIVE OFF.
create table if not exists public.cloud_push_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) <= 300),
  body text not null check (char_length(body) <= 2000),
  tag text check (tag is null or char_length(tag) <= 200),
  delivered integer not null default 0 check (delivered >= 0),
  created_at timestamptz not null default now()
);
create index if not exists cloud_push_history_user_idx on public.cloud_push_history (user_id, created_at desc);
alter table public.cloud_push_history enable row level security;

select cron.unschedule('cloud-push-history-cleanup') where exists (select 1 from cron.job where jobname = 'cloud-push-history-cleanup');
select cron.schedule('cloud-push-history-cleanup', '17 3 * * *', $$delete from public.cloud_push_history where created_at < now() - interval '90 days'$$);
