-- The campaign banner changes from 21:9 to a narrow 8:1 strip, so it takes
-- little room on the campaign dashboard. Stored banner crops keep their
-- width and center and lose height: an 8:1 crop is 7/24 as high as a 21:9
-- crop of the same width ((21/9) / 8 = 7/24), so it always stays inside
-- the image.

update public.campaigns
set thumbnail_crops = jsonb_set(
  thumbnail_crops,
  '{banner}',
  jsonb_build_object(
    'x', (thumbnail_crops -> 'banner' ->> 'x')::numeric,
    'y', round((thumbnail_crops -> 'banner' ->> 'y')::numeric + (thumbnail_crops -> 'banner' ->> 'height')::numeric * 17 / 48, 4),
    'width', (thumbnail_crops -> 'banner' ->> 'width')::numeric,
    'height', round((thumbnail_crops -> 'banner' ->> 'height')::numeric * 7 / 24, 4)
  )
)
where thumbnail_crops ? 'banner';

comment on column public.campaigns.thumbnail_crops is
  'Crops of thumbnail_url per use (banner 8:1, card 16:9) as fractions of the original image (phase F8).';
