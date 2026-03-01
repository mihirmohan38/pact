import { z } from "zod";

// ─── Feature Flags ────────────────────────────────────────────────────────────

export const FEATURE_FLAGS = [
  "editor",
  "comments",
  "realtime",
  "redlines",
  "sharing",
  "snapshots",
  "ai",
  "ai_suggestions",
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

export type OrgFeatures = Partial<Record<FeatureFlag, boolean>>;

// ─── Roles ───────────────────────────────────────────────────────────────────

export const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const CONTRACT_ROLES = ["owner", "editor", "commenter", "viewer"] as const;
export type ContractRole = (typeof CONTRACT_ROLES)[number];

// ─── Comment Visibility ───────────────────────────────────────────────────────

export const COMMENT_VISIBILITY = ["internal", "external", "group"] as const;
export type CommentVisibility = (typeof COMMENT_VISIBILITY)[number];

// ─── Contract Status ──────────────────────────────────────────────────────────

export const CONTRACT_STATUSES = [
  "draft",
  "in_review",
  "negotiating",
  "executed",
  "archived",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

// ─── Redline ──────────────────────────────────────────────────────────────────

export const REDLINE_CHANGE_TYPES = ["insert", "delete", "modify"] as const;
export type RedlineChangeType = (typeof REDLINE_CHANGE_TYPES)[number];

export const REDLINE_PARTIES = ["internal", "counterparty"] as const;
export type RedlineParty = (typeof REDLINE_PARTIES)[number];

export const REDLINE_STATUSES = ["pending", "accepted", "rejected"] as const;
export type RedlineStatus = (typeof REDLINE_STATUSES)[number];

// ─── Snapshot ─────────────────────────────────────────────────────────────────

export const SNAPSHOT_TYPES = [
  "manual",
  "pre_share",
  "post_negotiation",
  "auto",
] as const;
export type SnapshotType = (typeof SNAPSHOT_TYPES)[number];

// ─── Link Permissions ─────────────────────────────────────────────────────────

export const LINK_PERMISSIONS = ["view", "comment", "redline"] as const;
export type LinkPermission = (typeof LINK_PERMISSIONS)[number];

// ─── Negotiation ──────────────────────────────────────────────────────────────

export const NEGOTIATION_DECISIONS = ["accepted", "rejected", "modified"] as const;
export type NegotiationDecision = (typeof NEGOTIATION_DECISIONS)[number];

// ─── Zod Schemas (API validation) ─────────────────────────────────────────────

export const CreateContractSchema = z.object({
  title: z.string().min(1).max(500),
  contractType: z.string().max(100).optional(),
});

export const UpdateContractSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  contractType: z.string().max(100).optional(),
  status: z.enum(CONTRACT_STATUSES).optional(),
});

export const CreateCommentSchema = z.object({
  anchorMarkId: z.string().uuid(),
  visibility: z.enum(COMMENT_VISIBILITY),
  groupId: z.string().uuid().optional(),
  body: z.string().min(1),
});

export const CreateRedlineSchema = z.object({
  markId: z.string().uuid(),
  changeType: z.enum(REDLINE_CHANGE_TYPES),
  party: z.enum(REDLINE_PARTIES),
  originalText: z.string().optional(),
  proposedText: z.string().min(1),
});

export const ResolveRedlineSchema = z.object({
  status: z.enum(["accepted", "rejected"]),
});

export const CreateShareLinkSchema = z.object({
  permission: z.enum(LINK_PERMISSIONS),
  expiresAt: z.string().datetime().optional(),
});

export const CreateSnapshotSchema = z.object({
  name: z.string().min(1).max(255),
  snapshotType: z.enum(SNAPSHOT_TYPES).default("manual"),
});
