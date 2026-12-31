-- The cover of a campaign fills the head of its overview, which is as wide as
-- the window. The part shown there is chosen in the format of a real head
-- (`head`), phones may have a part of their own (`phone`), and `ratio` (width /
-- height of the picture) lets the page place it before the picture has
-- loaded. `banner`, the 8:1 strip of older releases, stays accepted: stored
-- ones are read as the part that has to stay visible, and an older release
-- may still write it.

create or replace function private.valid_image_crops(p_crops jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_crops) = 'object'
    and octet_length(p_crops::text) <= 1024
    and not exists (
      select 1
      from jsonb_each(p_crops) as e(use, crop)
      where case
        when e.use = 'ratio' then
          case when jsonb_typeof(e.crop) = 'number' then (e.crop #>> '{}')::numeric not between 0.05 and 20 else true end
        else
          e.use not in ('banner', 'card', 'head', 'phone')
          or jsonb_typeof(e.crop) <> 'object'
          or (select count(*) from jsonb_object_keys(e.crop)) <> 4
          or jsonb_typeof(e.crop -> 'x') is distinct from 'number'
          or jsonb_typeof(e.crop -> 'y') is distinct from 'number'
          or jsonb_typeof(e.crop -> 'width') is distinct from 'number'
          or jsonb_typeof(e.crop -> 'height') is distinct from 'number'
          or (e.crop ->> 'x')::numeric < 0
          or (e.crop ->> 'y')::numeric < 0
          or (e.crop ->> 'width')::numeric <= 0
          or (e.crop ->> 'height')::numeric <= 0
          or (e.crop ->> 'x')::numeric + (e.crop ->> 'width')::numeric > 1.0001
          or (e.crop ->> 'y')::numeric + (e.crop ->> 'height')::numeric > 1.0001
      end
    );
$$;

comment on column public.campaigns.thumbnail_crops is
  'Parts of thumbnail_url as fractions of the original image: head and phone (overview), card (lists, 16:9), banner (8:1, older releases), and ratio, the width / height of the image.';
