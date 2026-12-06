-- Comptes PAPER d'essai « cassure du range asiatique » USD/JPY, GBP/USD, EUR/USD (06/12/2026). PAPER uniquement, LIVE OFF.
alter table public.cloud_paper_accounts drop constraint if exists cloud_paper_accounts_slot_check;
alter table public.cloud_paper_accounts add constraint cloud_paper_accounts_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075', 'eurusd-h4', 'eurusd-h4-40k', 'eurusd-h4-80k', 'xau-h1', 'xau-h1-40k', 'xau-h1-80k', 'asia-usdjpy', 'asia-gbpusd', 'asia-eurusd'));
alter table public.cloud_paper_events drop constraint if exists cloud_paper_events_slot_check;
alter table public.cloud_paper_events add constraint cloud_paper_events_slot_check
  check (slot in ('main', '40k', '80k', '20k-075', '40k-075', '80k-075', 'eurusd-h4', 'eurusd-h4-40k', 'eurusd-h4-80k', 'xau-h1', 'xau-h1-40k', 'xau-h1-80k', 'asia-usdjpy', 'asia-gbpusd', 'asia-eurusd'));
