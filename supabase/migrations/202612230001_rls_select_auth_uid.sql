-- 23/12/2026 : recommandation Supabase (auth_rls_initplan) : auth.uid() évalué une seule fois par requête
-- au lieu d'une fois par ligne. Même règle d'accès (chacun lit seulement ses lignes), plus rapide.
alter policy cloud_paper_accounts_read_own on public.cloud_paper_accounts using ((select auth.uid()) = user_id);
alter policy cloud_paper_events_read_own on public.cloud_paper_events using ((select auth.uid()) = user_id);
alter policy paper_monitor_snapshots_read_own on public.paper_monitor_snapshots using ((select auth.uid()) = user_id);
alter policy paper_monitor_trades_read_own on public.paper_monitor_trades using ((select auth.uid()) = user_id);
