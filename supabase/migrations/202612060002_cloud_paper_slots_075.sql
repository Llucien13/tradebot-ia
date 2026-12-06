-- Comptes PAPER à 0,75 % de risque par trade (20k, 40k, 80k), en parallèle des comptes à 0,5 %.
-- Test comparatif décidé le 06/12/2026. PAPER uniquement, LIVE OFF.
alter table public.cloud_paper_accounts drop constraint if exists cloud_paper_accounts_slot_check;
alter table public.cloud_paper_accounts add constraint cloud_paper_accounts_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075'));
alter table public.cloud_paper_events drop constraint if exists cloud_paper_events_slot_check;
alter table public.cloud_paper_events add constraint cloud_paper_events_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075'));
