-- Migrate findingActions from v1 to v2 format.
--
-- v1 format: { "¶7": "dismissed", "¶10": "applied" }
--   - Bare anchor keys (no source prefix)
--   - String values
--
-- v2 format: { "review:¶7": { "action": "dismissed" }, "review:¶10": { "action": "applied" } }
--   - Composite keys with source prefix ("review:" or "pre_signing:")
--   - Object values with { action, note? }
--
-- All v1 actions were for the review feature, so bare keys get "review:" prefix.
-- String values are wrapped in { "action": <value> }.
-- Already-compliant rows (object values) pass through unchanged.
--
-- The runtime normalizer in walkthrough.ts handles any rows missed by this
-- migration, so this is a best-effort bulk transform, not a hard requirement.

UPDATE contract_ai_analyses
SET finding_actions = (
  SELECT jsonb_object_agg(
    CASE
      WHEN key LIKE 'review:%' OR key LIKE 'pre_signing:%' THEN key
      ELSE 'review:' || key
    END,
    CASE
      WHEN jsonb_typeof(value) = 'string' THEN jsonb_build_object('action', value)
      ELSE value
    END
  )
  FROM jsonb_each(finding_actions)
)
WHERE finding_actions IS NOT NULL
  AND finding_actions != '{}'::jsonb;
