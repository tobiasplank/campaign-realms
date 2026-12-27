-- Whoever leaves a group loses its views of maps with fog at once (plan
-- 20261225_plan_map_fog.md, section 3). Until now the server asked only for the
-- key of the view, which stays until a browser of a DM role gives out a new one.
-- The keys themselves stay untouched: that browser sees from them that somebody
-- left, and only then changes the key.

-- The group as audienceUsers in src/lib/wiki/audience.ts reckons it: owners of
-- player characters of the campaign that are the character itself or an active
-- member of the party, whatever the state of the character
create function private.plays_in_group(p_campaign_id uuid, p_user_id uuid, p_group_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.characters h
    where h.campaign_id = p_campaign_id
      and h.owner_id = p_user_id
      and h.kind = 'pc'
      and case left(p_group_key, 2)
            when 'c:' then h.id = substr(p_group_key, 3)::uuid
            when 'p:' then exists (
              select 1 from public.campaign_party_members m
              where m.party_id = substr(p_group_key, 3)::uuid and m.character_id = h.id and m.status = 'active'
            )
            else false
          end
  );
$$;
revoke all on function private.plays_in_group(uuid, uuid, text) from public, anon, authenticated;

create or replace function private.reads_map_view(p_view_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
     where c.id = p_view_id and c.kind = 'map_view'
       and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version)
       and (private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm'])
            or exists (select 1 from public.campaign_map_fogs f
                        where f.view_id = c.id and private.plays_in_group(c.campaign_id, (select auth.uid()), f.group_key)))
  );
$$;

-- Its pictures, as in 20261225090000_map_fog.sql; new: the group is asked as well
create or replace function public.can_read_media(p_user_id uuid, p_bucket_id text, p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- Thumbnails: any signed-in user, so invite previews show the cover.
    p_bucket_id = 'campaign-thumbnails'
    -- SRD images (phase I1): platform content for every signed-in user
    or p_bucket_id = 'srd-images'
    -- Profile pictures: public like the profile's name, for every signed-in user
    or p_bucket_id = 'user-avatars'
    -- Screenshots of the release notes: platform content for every signed-in user
    or p_bucket_id = 'release-images'
    or exists (
      select 1 from public.media_objects m
      where m.bucket_id = p_bucket_id
        and m.object_path = p_object_path
        and case when m.bucket_id = 'campaign-maps' then
          -- DM roles always, also before the map is saved; everyone else what they may read of the map itself
          private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm'])
          or exists (
            select 1 from public.campaign_content c
            where c.id = m.content_id
              and c.campaign_id = m.subject_id
              and c.kind in ('map', 'map_view')
              -- Of a view only what is uncovered now, also when a picture was left behind, and only for who is in its group now
              and (c.kind = 'map' or exists (select 1 from public.campaign_map_fogs f
                                      where f.view_id = c.id and m.object_path = any (f.files) and private.plays_in_group(f.campaign_id, p_user_id, f.group_key)))
              and private.user_has_campaign_role(c.campaign_id, p_user_id, array['player', 'guest'])
              and (c.visibility = 'party' or (c.visibility = 'selected' and exists (
                select 1 from public.campaign_content_key_grants g
                where g.content_id = c.id
                  and g.key_version = c.key_version
                  and g.recipient_kind = 'user'
                  and g.recipient_id = p_user_id
              )))
          )
        else (
          m.uploaded_by = p_user_id
          or (m.subject_type = 'user' and m.subject_id = p_user_id)
          or (m.subject_type = 'campaign'
              and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm', 'player', 'guest']))
          -- Encrypted portraits: readable by members of a campaign one of the
          -- uploader's characters plays in. The key is in the card section.
          or (m.bucket_id = 'character-avatars'
              and m.subject_type = 'user'
              and exists (
                select 1
                from public.characters c
                join public.campaign_members cm on cm.campaign_id = c.campaign_id
                where c.owner_id = m.subject_id
                  and cm.user_id = p_user_id
              ))
          -- A handed-over character's portrait: its new owner copies it while re-encrypting
          or (m.bucket_id = 'character-avatars'
              and m.subject_type = 'user'
              and exists (
                select 1 from public.characters c
                where c.owner_id = p_user_id and c.handover_from = m.subject_id
              ))
        ) end
    );
$$;
