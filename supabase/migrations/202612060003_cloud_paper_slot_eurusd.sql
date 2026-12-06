-- Compte PAPER d'essai EUR/USD « repli dans la tendance » H4 (décidé le 06/12/2026). PAPER uniquement, LIVE OFF.
alter table public.cloud_paper_accounts drop constraint if exists cloud_paper_accounts_slot_check;
alter table public.cloud_paper_accounts add constraint cloud_paper_accounts_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075', 'eurusd-h4'));
alter table public.cloud_paper_events drop constraint if exists cloud_paper_events_slot_check;
alter table public.cloud_paper_events add constraint cloud_paper_events_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075', 'eurusd-h4'));
