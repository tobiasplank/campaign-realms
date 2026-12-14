-- Closed alpha: registration needs a registration link from the first deploy
-- on. A fresh database used to start with registration_open = true, which left
-- sign-up open between the first deploy and the first admin step. The first
-- registration link is created with SQL (see documentation/20261212_plan_alpha_launch.md,
-- A5); admins open registration again from the admin console when wanted.
alter table public.system_settings alter column registration_open set default false;

update public.system_settings set registration_open = false where id = 1;
