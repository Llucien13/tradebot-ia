-- Notifications iPhone / PC (Web Push) et journal des trades manuels. PAPER uniquement, LIVE OFF.
-- Accès uniquement par le serveur (clé service) : RLS activé, aucune politique publique.

create table if not exists public.cloud_push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://'),
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index if not exists cloud_push_subscriptions_user_idx on public.cloud_push_subscriptions (user_id);
alter table public.cloud_push_subscriptions enable row level security;

create table if not exists public.cloud_manual_trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 20),
  side text not null check (side in ('BUY', 'SELL')),
  lots numeric not null check (lots > 0 and lots <= 100),
  entry numeric not null check (entry > 0),
  exit numeric check (exit is null or exit > 0),
  opened_at timestamptz not null,
  closed_at timestamptz,
  pnl_eur numeric,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists cloud_manual_trades_user_idx on public.cloud_manual_trades (user_id, opened_at desc);
alter table public.cloud_manual_trades enable row level security;

-- Chien de garde : toutes les heures (minute 8), le serveur vérifie que le cycle M15 tourne
-- et envoie une notification s'il est arrêté pendant les heures de marché.
create or replace function private.trigger_cloud_paper_watchdog()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if secret is null then
    raise warning 'cron_secret absent du Vault';
    return;
  end if;
  perform net.http_get(
    url := 'https://tradebot-ia-1ab6.vercel.app/api/cloud-paper/watchdog',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function private.trigger_cloud_paper_watchdog() from public;

select cron.unschedule('cloud-paper-watchdog') where exists (select 1 from cron.job where jobname = 'cloud-paper-watchdog');
select cron.schedule('cloud-paper-watchdog', '8 * * * *', 'select private.trigger_cloud_paper_watchdog();');
