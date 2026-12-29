-- Notes of DM roles about an NPC (plan 20261229_plan_npc_like_characters.md,
-- phase 1): campaign content of kind 'npc_secret', one row per NPC, read by DM
-- roles only. A character that became an NPC may bring such notes along in its
-- story. Only a browser of a DM role can read them there and move them, so the
-- database notes whether that has happened and gives the assigned member the
-- story afterwards.

-- ------------------------------------------------------------------------------
-- 1. The kind joins whatever list is in force; a second run changes nothing
-- ------------------------------------------------------------------------------
do $$
declare
  v_kinds text[];
begin
  select array_agg(m[1]) into v_kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.campaign_content'::regclass and c.conname = 'campaign_content_kind_check';
  if coalesce(cardinality(v_kinds), 0) < 40 then
    raise exception 'campaign_content_kind_check not found as expected';
  end if;
  if 'npc_secret' = any (v_kinds) then
    return;
  end if;
  alter table public.campaign_content drop constraint campaign_content_kind_check;
  execute 'alter table public.campaign_content add constraint campaign_content_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ') from unnest(v_kinds || 'npc_secret'::text) as k) || '))';
end;
$$;

alter table public.campaign_content
  add constraint campaign_content_npc_secret_scope check (kind <> 'npc_secret' or visibility = 'gm');

-- ------------------------------------------------------------------------------
-- 2. Whether a DM role has looked at the story of a character that became an NPC
-- ------------------------------------------------------------------------------
alter table public.campaign_npcs add column story_checked boolean not null default true;

comment on column public.campaign_npcs.story_checked is
  'False for a character that became an NPC until a DM role confirmed its story (confirm_npc_story); the assigned member reads the story only afterwards.';

-- An NPC made as one keeps key version 1; the conversion always takes the next
update public.campaign_npcs n
   set story_checked = false
  from public.characters c
 where c.id = n.character_id and c.key_version > 1;

create index idx_campaign_npcs_unchecked on public.campaign_npcs (campaign_id) where not story_checked;

create function private.mark_npc_story()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.story_checked := not exists (select 1 from public.characters c where c.id = new.character_id and c.key_version > 1);
  return new;
end;
$$;

revoke all on function private.mark_npc_story() from public, anon, authenticated;

create trigger mark_npc_story
  before insert on public.campaign_npcs
  for each row execute function private.mark_npc_story();

-- As in 20261211160000_npc_characters.sql; new: the story waits for the assigned member
create or replace function private.can_read_character_section(p_character_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.characters c
    where c.id = p_character_id
      and (
        c.owner_id = (select auth.uid())
        or (
          c.campaign_id is not null
          and exists (
            select 1
            from public.character_key_grants g
            where g.character_id = c.id
              and g.section = p_section
              and g.key_version = c.key_version
              and (
                (g.recipient_id = c.campaign_id and g.recipient_kind = 'campaign' and private.is_campaign_member(c.campaign_id))
                or (g.recipient_id = c.campaign_id and g.recipient_kind = 'campaign_gm' and private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm']))
                or (
                  g.recipient_kind = 'controller' and g.recipient_id = (select auth.uid()) and private.is_campaign_member(c.campaign_id)
                  and (p_section <> 'story' or exists (select 1 from public.campaign_npcs n where n.character_id = c.id and n.story_checked))
                )
              )
          )
        )
      )
  );
$$;

/*
 * A DM role has looked at the story at this revision (0: there is none). When
 * someone saved another one in between, this is refused and the browser looks
 * again. Once confirmed it stays so: no form writes such notes into a story.
 */
create function public.confirm_npc_story(p_character_id uuid, p_revision integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision integer;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles confirm the story of an NPC' using errcode = '42501';
  end if;
  select s.revision into v_revision
    from public.character_sections s
   where s.character_id = p_character_id and s.section = 'story'
     for share;
  if coalesce(v_revision, 0) is distinct from p_revision then
    raise exception 'revision_conflict' using errcode = '40001';
  end if;
  update public.campaign_npcs n set story_checked = true
   where n.character_id = p_character_id and not n.story_checked;
end;
$$;

revoke all on function public.confirm_npc_story(uuid, integer) from public, anon;
grant execute on function public.confirm_npc_story(uuid, integer) to authenticated;
