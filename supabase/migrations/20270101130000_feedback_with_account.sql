-- Feedback belongs to the account that sent it and goes with it. Text and
-- notes may say who wrote it, and nobody can be answered any more. Anonymous
-- feedback names no account and stays; feedback_reports_anonymous stays too.

alter table public.feedback_reports
  drop constraint feedback_reports_user_id_fkey,
  add constraint feedback_reports_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;
