-- Compte « Tout-en-un 80k » : 6 sous-comptes à 0,25 % (06/12/2026). PAPER uniquement, LIVE OFF.
alter table public.cloud_paper_accounts drop constraint if exists cloud_paper_accounts_slot_check;
alter table public.cloud_paper_accounts add constraint cloud_paper_accounts_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075', 'eurusd-h4', 'eurusd-h4-40k', 'eurusd-h4-80k', 'xau-h1', 'xau-h1-40k', 'xau-h1-80k', 'asia-usdjpy', 'asia-gbpusd', 'asia-eurusd', 'asia-usdjpy-40k', 'asia-usdjpy-80k', 'asia-gbpusd-40k', 'asia-gbpusd-80k', 'asia-eurusd-40k', 'asia-eurusd-80k', 'mix-gold', 'mix-h1', 'mix-eurh4', 'mix-usdjpy', 'mix-gbpusd', 'mix-eurusd'));
alter table public.cloud_paper_events drop constraint if exists cloud_paper_events_slot_check;
alter table public.cloud_paper_events add constraint cloud_paper_events_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075', 'eurusd-h4', 'eurusd-h4-40k', 'eurusd-h4-80k', 'xau-h1', 'xau-h1-40k', 'xau-h1-80k', 'asia-usdjpy', 'asia-gbpusd', 'asia-eurusd', 'asia-usdjpy-40k', 'asia-usdjpy-80k', 'asia-gbpusd-40k', 'asia-gbpusd-80k', 'asia-eurusd-40k', 'asia-eurusd-80k', 'mix-gold', 'mix-h1', 'mix-eurh4', 'mix-usdjpy', 'mix-gbpusd', 'mix-eurusd'));
