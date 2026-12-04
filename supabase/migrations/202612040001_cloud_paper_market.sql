-- Bougies XAU/USD M15 déjà récupérées par le cycle Cloud PAPER, conservées pour le graphique.
-- Aucune requête Twelve Data supplémentaire : le cycle enregistre ce qu'il a déjà téléchargé.
-- Lecture uniquement via la route serveur authentifiée /api/cloud-paper/market (service_role).
create table if not exists public.cloud_paper_market (
  id text primary key check (id ~ '^[A-Z]{3}/[A-Z]{3}:M15$'),
  candles jsonb not null check (jsonb_typeof(candles) = 'array'),
  last_bar timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.cloud_paper_market enable row level security;
revoke all on public.cloud_paper_market from anon, authenticated;
grant all on public.cloud_paper_market to service_role;
