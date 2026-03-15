import { z } from "zod";

// This package is the single source of truth for shared TypeScript types and
// API validation schemas across all apps. No business logic lives here —
// only type definitions and Zod schemas.
//
// Rule: if two packages need the same type, it goes here. Never import a type
// from one app into another app directly.

// ─── Feature Flags ────────────────────────────────────────────────────────────
// Feature flags are per-org and stored as JSONB on the organization row.
// All features are disabled by default — they must be explicitly enabled.
// Use hasFeature() from apps/web/lib/feature-flags.ts to check them.

export const FEATURE_FLAGS = [
  // "editor" removed — the editor is available to all orgs from Phase 1.
  "comments",      // Internal + external comment system (Phase 2)
  "realtime",      // Hocuspocus live collaboration (Phase 3)
  "redlines",      // Tracked changes + accept/reject (Phase 4)
  "sharing",       // External share links (Phase 5)
  "snapshots",     // Point-in-time snapshots + compare (Phase 6)
  "ai",            // AI clause analysis pipeline (Phase 7)
  "ai_suggestions",// AI suggestions in the editor (Phase 8)
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
// A partial map of flags — missing key means the flag is disabled (not true).
export type OrgFeatures = Partial<Record<FeatureFlag, boolean>>;

// ─── Roles ───────────────────────────────────────────────────────────────────
// Org roles control what a user can do across the whole organization.
export const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

// Contract roles control what a user can do within a specific contract.
// More granular than org roles — an org "member" could be a contract "owner".
export const CONTRACT_ROLES = ["owner", "editor", "commenter", "viewer"] as const;
export type ContractRole = (typeof CONTRACT_ROLES)[number];

// ─── Comment / Thread Visibility ──────────────────────────────────────────────
// Controls who can see a comment or thread reply. Enforced at the SQL/API layer.
//
// Party-scoped model (Phase 5):
//   internal — visible only to the author's own party. Org members see org-only
//              notes; counterparty members see counterparty-only notes. The other
//              party NEVER receives these rows — not even metadata.
//   external — visible to BOTH parties (shared discussion).
//   group    — only members of the named comment group (Phase 2 schema, UI deferred).
//
// The `party` column on comments/threads records which party authored the item.
// The API filter logic: return rows where visibility='external' OR
//   (visibility='internal' AND party=callerParty).
export const COMMENT_VISIBILITY = ["internal", "external", "group"] as const;
export type CommentVisibility = (typeof COMMENT_VISIBILITY)[number];

// Thread reply visibility — same semantics as comment visibility but without
// the 'group' option (group-scoped thread replies are not supported in v1).
export const THREAD_VISIBILITY = ["internal", "external"] as const;
export type ThreadVisibility = (typeof THREAD_VISIBILITY)[number];

// ─── Contract Status ──────────────────────────────────────────────────────────
// Lifecycle states a contract moves through from creation to execution.
export const CONTRACT_STATUSES = [
  "draft",        // Being authored internally
  "in_review",    // Under internal review before sending out
  "negotiating",  // Active back-and-forth with counterparty
  "executed",     // Signed and binding
  "archived",     // No longer active
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

// ─── Redline ──────────────────────────────────────────────────────────────────
export const REDLINE_CHANGE_TYPES = ["insert", "delete", "modify"] as const;
export type RedlineChangeType = (typeof REDLINE_CHANGE_TYPES)[number];

// 'internal' = our side; 'counterparty' = the other party.
// Used by the AI to distinguish what we propose vs what they push back on.
export const REDLINE_PARTIES = ["internal", "counterparty"] as const;
export type RedlineParty = (typeof REDLINE_PARTIES)[number];

export const REDLINE_STATUSES = ["pending", "accepted", "rejected", "withdrawn"] as const;
export type RedlineStatus = (typeof REDLINE_STATUSES)[number];

// How the redline was created: 'manual' (user typed/pasted) or 'ai' (applied from AI review).
// Used for analytics — "what % of accepted redlines originated from AI suggestions?"
export const REDLINE_SOURCES = ["manual", "ai"] as const;
export type RedlineSource = (typeof REDLINE_SOURCES)[number];

// ─── Snapshot ─────────────────────────────────────────────────────────────────
export const SNAPSHOT_TYPES = [
  "manual",           // User-initiated
  "pre_share",        // Auto-created before generating an external share link
  "post_negotiation", // Auto-created when a negotiation round closes
  "auto",             // Periodic background auto-save
] as const;
export type SnapshotType = (typeof SNAPSHOT_TYPES)[number];

// ─── Link Permissions ─────────────────────────────────────────────────────────
// Permission level granted by an external share link.
// Additive: redline implies comment implies view.
export const LINK_PERMISSIONS = ["view", "comment", "redline"] as const;
export type LinkPermission = (typeof LINK_PERMISSIONS)[number];

// ─── Negotiation ──────────────────────────────────────────────────────────────
// The outcome of a resolved redline — stored in NegotiationRecord.
export const NEGOTIATION_DECISIONS = ["accepted", "rejected", "modified"] as const;
export type NegotiationDecision = (typeof NEGOTIATION_DECISIONS)[number];

// ─── Zod Schemas (API request body validation) ─────────────────────────────────
// These schemas are used in API route handlers to validate incoming JSON.
// safeParse() returns { success, data } or { success, error } — never throws.
//
// Pattern used in API routes:
//   const parsed = CreateContractSchema.safeParse(await request.json())
//   if (!parsed.success) return NextResponse.json({ error: parsed.error.issues }, { status: 400 })
//   // parsed.data is fully typed here

export const CreateContractSchema = z.object({
  title: z.string().max(500).optional(),
  contractType: z.string().max(100).optional(),
});

export const UpdateContractSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  contractType: z.string().max(100).optional(),
  status: z.enum(CONTRACT_STATUSES).optional(),
  fontFamily: z.string().min(1).max(100).optional(),
  // v2: Party names — set during import (regex detection) or via party confirmation dialog
  userPartyName: z.string().max(200).optional(),
  counterpartyName: z.string().max(200).optional(),
  // True after user explicitly confirms parties in the confirmation dialog
  partiesConfirmed: z.boolean().optional(),
});

export const CreateCommentSchema = z.object({
  anchorMarkId: z.string().uuid(),
  visibility: z.enum(COMMENT_VISIBILITY),
  groupId: z.string().uuid().optional(), // required when visibility = 'group'
  body: z.string().min(1),
});

// Thread reply creation — visibility defaults to 'internal' (party-only) if omitted.
export const CreateThreadReplySchema = z.object({
  body: z.string().min(1),
  visibility: z.enum(THREAD_VISIBILITY).default("internal"),
});

// Bulk redline operations — single request instead of N parallel PATCHes.
export const BulkRedlineActionSchema = z.object({
  action: z.enum(["accept", "reject"]),
  redlineIds: z.array(z.string().uuid()).min(1).optional(), // omit = all pending
});

// NOTE: party is intentionally omitted — it is derived server-side from
// ContractAccessContext.party. The client must never send party directly.
// TODO(Phase 5): update useRedlines.ts to remove party from createRedline call
export const CreateRedlineSchema = z.object({
  markId: z.string().uuid(),
  changeType: z.enum(REDLINE_CHANGE_TYPES),
  originalText: z.string().optional(),
  proposedText: z.string().min(1),
  // Optional group ID linking a delete + insert pair into a single "replace".
  // Standalone inserts or deletes omit this field.
  groupId: z.string().uuid().optional(),
  // How the redline was created. Defaults to 'manual' if omitted.
  source: z.enum(REDLINE_SOURCES).default("manual"),
});

export const ResolveRedlineSchema = z.object({
  status: z.enum(["accepted", "rejected", "withdrawn"]),
});

/** PATCH body for extending a deletion/insertion run — updates text fields. */
export const UpdateRedlineTextSchema = z.object({
  originalText: z.string().optional(),
  proposedText: z.string(),
});

export const CreateShareLinkSchema = z.object({
  permission: z.enum(LINK_PERMISSIONS),
  expiresAt: z.string().datetime().optional(), // ISO 8601, e.g. "2025-12-31T00:00:00Z"
});

export const CreateSnapshotSchema = z.object({
  name: z.string().min(1).max(255),
  snapshotType: z.enum(SNAPSHOT_TYPES).default("manual"),
});

// ─── Contract Share Roles ─────────────────────────────────────────────────────
// Per-contract role for invited users (both internal team and counterparties).
// Editor is blocked for external users — enforced at the API layer.
export const CONTRACT_SHARE_ROLES = ["viewer", "commenter", "reviewer", "editor"] as const;
export type ContractShareRole = (typeof CONTRACT_SHARE_ROLES)[number];

// ─── Contract Access Context ──────────────────────────────────────────────────
// Returned by resolveContractAccess() — replaces the old { session, contract } tuple.
// Every API route receives this after auth + access resolution.
export type ContractAccessContext = {
  session: {
    user: { id: string; name: string | null; email: string; [key: string]: unknown }
    [key: string]: unknown
  }
  contract: {
    id: string
    orgId: string
    title: string
    createdBy: string
    contractType?: string | null
    userPartyName?: string | null
    counterpartyName?: string | null
    quickScan?: unknown
    [key: string]: unknown
  }
  isExternal: boolean               // true = counterparty, false = org member
  role: ContractShareRole | null    // null = org member (full access, no role restriction)
  party: "internal" | "counterparty"
}

// ─── Sharing Schemas ──────────────────────────────────────────────────────────

// Used by POST /api/contracts/[contractId]/share/invite to validate the request body.
// Each invitee carries their own role and party assignment.
// expiresAt is optional — null means access persists until manually revoked.
export const InviteSchema = z.object({
  invitees: z.array(z.object({
    email: z.string().email(),
    role: z.enum(CONTRACT_SHARE_ROLES),
    isExternal: z.boolean(),
    expiresAt: z.string().datetime().optional(),
  })).min(1),
});

// Used by PATCH /api/contracts/[contractId]/share/access/[accessId]
// to update role and/or expiry on an existing invite row.
// null expiresAt explicitly clears the expiry (access persists indefinitely).
export const UpdateAccessSchema = z.object({
  role: z.enum(CONTRACT_SHARE_ROLES).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});
