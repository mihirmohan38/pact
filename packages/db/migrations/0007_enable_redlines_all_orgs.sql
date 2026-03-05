-- Enable the "redlines" feature flag for all existing organizations.
-- Uses jsonb || to merge without overwriting other flags already set.
UPDATE "organization"
SET "features" = COALESCE("features", '{}'::jsonb) || '{"redlines": true}'::jsonb;
