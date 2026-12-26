-- ── Per-user PDF reading mode ────────────────────────────────────────────────
-- BookVault 2.0 adds a continuous vertical scroll mode next to the classic
-- single-page mode. The preference is stored per user; 'continuous' is the
-- default for new users (spec: vertical mode is the preferred default).
--
-- Reversible with: alter table public.profiles drop column if exists reading_mode;

alter table public.profiles
  add column if not exists reading_mode text not null default 'continuous'
    check (reading_mode in ('single', 'continuous'));
