-- 25/12/2026 : sauvegarde hebdomadaire des comptes PAPER et des trades manuels (le plan gratuit n'a pas de retour arrière).
create table if not exists public.cloud_paper_backups (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  accounts jsonb not null,
  manual_trades jsonb not null
);
alter table public.cloud_paper_backups enable row level security;
-- Aucune politique : accès refusé aux clients, seul le serveur (service role) lit.

create or replace function public.cloud_paper_backup_run() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cloud_paper_backups(accounts, manual_trades)
  select coalesce((select jsonb_agg(to_jsonb(a)) from public.cloud_paper_accounts a), '[]'::jsonb),
         coalesce((select jsonb_agg(to_jsonb(m)) from public.cloud_manual_trades m), '[]'::jsonb);
  -- On garde les 8 dernières sauvegardes (2 mois).
  delete from public.cloud_paper_backups where id not in (select id from public.cloud_paper_backups order by id desc limit 8);
end $$;
revoke all on function public.cloud_paper_backup_run() from public, anon, authenticated;

select cron.schedule('cloud-paper-backup-weekly', '23 3 * * 0', 'select public.cloud_paper_backup_run()');
select public.cloud_paper_backup_run();
