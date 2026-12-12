-- =============================================================================
-- Spell lists live in the spell data, not in a join table
--
-- SRD 5.2.1 names the classes of every spell in its header, e.g.
-- "Level 3 Evocation (Sorcerer, Wizard)". The seed stores them in
-- spells.data.classes, and homebrew classes keep their own spell list in their
-- (encrypted) data. A join table would be a second source of truth that
-- campaign content cannot use, so it is removed while it is still empty.
-- =============================================================================

drop table if exists public.class_spells;
