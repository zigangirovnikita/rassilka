BEGIN;

CREATE FUNCTION pg_temp.remove_profile_picture_keys(payload JSONB)
RETURNS JSONB
LANGUAGE SQL
IMMUTABLE
STRICT
AS $cleanup$
  SELECT CASE jsonb_typeof(payload)
    WHEN 'object' THEN COALESCE((
      SELECT jsonb_object_agg(key, pg_temp.remove_profile_picture_keys(value))
      FROM jsonb_each(payload)
      WHERE key !~* '(profile.*pic|pic.*profile)'
    ), '{}'::jsonb)
    WHEN 'array' THEN COALESCE((
      SELECT jsonb_agg(pg_temp.remove_profile_picture_keys(value))
      FROM jsonb_array_elements(payload)
    ), '[]'::jsonb)
    ELSE payload
  END
$cleanup$;

UPDATE komentatory.vse_komentatory
SET raw_comment_json = CASE
      WHEN raw_comment_json IS NULL THEN NULL
      ELSE pg_temp.remove_profile_picture_keys(raw_comment_json)
    END,
    raw_source_json = CASE
      WHEN raw_source_json IS NULL THEN NULL
      ELSE pg_temp.remove_profile_picture_keys(raw_source_json)
    END,
    updated_at = now()
WHERE raw_comment_json::text ILIKE '%profile_pic%'
   OR raw_source_json::text ILIKE '%profile_pic%';

ALTER TABLE komentatory.vse_komentatory
  DROP COLUMN IF EXISTS source_author_profile_pic_url,
  DROP COLUMN IF EXISTS commenter_profile_pic_url;

COMMIT;
