/**
 * Test seed helpers — populate the test database with fixture data.
 *
 * Used by integration tests. All helpers insert real rows via Drizzle and
 * return the created row so tests can reference IDs directly.
 *
 * Usage:
 *   const org = await seedOrg()
 *   const user = await seedUser({ orgId: org.id, role: 'owner' })
 *   const contract = await seedContract({ orgId: org.id, createdBy: user.id })
 *   const access = await seedContractAccess({ contractId: contract.id, email: 'bob@acme.com', grantedBy: user.id })
 *   const token = await seedInviteToken({ accessId: access.id })
 *
 * Cleanup: call truncateTables(['invite_tokens', 'contract_accesses', ...]) in
 * beforeEach. The full ordering is documented in cleanupAll() below.
 *
 * All helpers accept an optional `overrides` object so tests can control
 * specific fields without having to provide everything from scratch.
 *
 * Tests should point DATABASE_URL at the pact_test database, not production.
 * The integration test setup file (tests/integration/setup.ts) enforces this.
 */
import { randomUUID } from "node:crypto";
import {
  db,
  user,
  organization,
  member,
  contracts,
  contractAccesses,
  inviteTokens,
  redlines,
  comments,
  truncateTables,
} from "@pact/db";

// ─── Inferred insert types from Drizzle table definitions ────────────────────
// Using $inferInsert gives us a TypeScript type that exactly matches what
// Drizzle expects, so overrides are fully type-safe.

type UserInsert = typeof user.$inferInsert;
type OrgInsert = typeof organization.$inferInsert;
type MemberInsert = typeof member.$inferInsert;
type ContractInsert = typeof contracts.$inferInsert;
type ContractAccessInsert = typeof contractAccesses.$inferInsert;
type InviteTokenInsert = typeof inviteTokens.$inferInsert;
type RedlineInsert = typeof redlines.$inferInsert;
type CommentInsert = typeof comments.$inferInsert;

// ─── Return types exposed to test files ──────────────────────────────────────
// These are the full row shapes returned by `.returning()` after insert.
// We re-export them as named types so test files can annotate their variables
// without importing Drizzle internals directly.

export type SeededOrg = typeof organization.$inferSelect;
export type SeededUser = typeof user.$inferSelect;
export type SeededMember = typeof member.$inferSelect;
export type SeededContract = typeof contracts.$inferSelect;
export type SeededContractAccess = typeof contractAccesses.$inferSelect;
export type SeededInviteToken = typeof inviteTokens.$inferSelect;
export type SeededRedline = typeof redlines.$inferSelect;
export type SeededComment = typeof comments.$inferSelect;

// ─── Seed helpers ─────────────────────────────────────────────────────────────

/**
 * Insert an organization row.
 *
 * Generates a unique name and slug by default so tests don't collide even
 * when run in parallel.
 */
export async function seedOrg(
  overrides: Partial<OrgInsert> = {}
): Promise<SeededOrg> {
  const suffix = randomUUID().slice(0, 8);
  const name = overrides.name ?? `Test Org ${suffix}`;
  // org.slug is unique — derive from name + suffix to guarantee uniqueness
  const slug = (overrides.slug ?? name)
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");

  const [row] = await db
    .insert(organization)
    .values({
      id: randomUUID(),
      name,
      slug,
      createdAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

/**
 * Insert a user row and — if orgId is provided — a corresponding member row.
 *
 * The created user has a unique email derived from a UUID so concurrent tests
 * don't produce unique-constraint violations.
 *
 * @param params.orgId    - Optional. When provided, a member row is also inserted.
 * @param params.role     - Org membership role. Defaults to 'member'.
 * @param params.overrides - Raw overrides forwarded to the user insert.
 */
export async function seedUser(
  params: {
    orgId?: string;
    role?: string;
    overrides?: Partial<UserInsert>;
  } = {}
): Promise<SeededUser> {
  const { orgId, role = "member", overrides = {} } = params;
  const suffix = randomUUID().slice(0, 8);

  const [row] = await db
    .insert(user)
    .values({
      id: randomUUID(),
      name: `Test User ${suffix}`,
      email: `user-${suffix}@test.pact.dev`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    })
    .returning();

  if (orgId) {
    await seedMember({ orgId, userId: row!.id, role });
  }

  return row!;
}

/**
 * Insert a member row that links an existing user to an existing org.
 *
 * Separated from seedUser so tests can create multi-member orgs without
 * creating unnecessary extra user rows.
 */
export async function seedMember(params: {
  orgId: string;
  userId: string;
  role?: string;
  overrides?: Partial<MemberInsert>;
}): Promise<SeededMember> {
  const { orgId, userId, role = "member", overrides = {} } = params;

  const [row] = await db
    .insert(member)
    .values({
      id: randomUUID(),
      organizationId: orgId,
      userId,
      role,
      createdAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

/**
 * Insert a contract row.
 *
 * The contract is created in the 'draft' status by default. Tests that need a
 * specific status (e.g. 'negotiating') can pass it via overrides.
 */
export async function seedContract(params: {
  orgId: string;
  createdBy: string;
  title?: string;
  overrides?: Partial<ContractInsert>;
}): Promise<SeededContract> {
  const { orgId, createdBy, title, overrides = {} } = params;

  const [row] = await db
    .insert(contracts)
    .values({
      orgId,
      title: title ?? `Test Contract ${randomUUID().slice(0, 8)}`,
      createdBy,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

/**
 * Insert a contract_accesses row representing an explicit invitation.
 *
 * By default:
 *   - role: 'reviewer' (the most common external role)
 *   - isExternal: true (counterparty)
 *   - expiresAt: null (no expiry — manual revocation only, per Phase 5 decision)
 *   - revokedAt: null (active access)
 *   - userId: null (not yet authenticated)
 *
 * Pass `expiresAt` in overrides to test expiry edge cases.
 * Pass `revokedAt` in overrides to test revocation edge cases.
 */
export async function seedContractAccess(params: {
  contractId: string;
  email: string;
  grantedBy: string;
  role?: "viewer" | "commenter" | "reviewer" | "editor";
  isExternal?: boolean;
  userId?: string;
  overrides?: Partial<ContractAccessInsert>;
}): Promise<SeededContractAccess> {
  const {
    contractId,
    email,
    grantedBy,
    role = "reviewer",
    isExternal = true,
    userId,
    overrides = {},
  } = params;

  const [row] = await db
    .insert(contractAccesses)
    .values({
      contractId,
      email,
      grantedBy,
      role,
      isExternal,
      ...(userId !== undefined ? { userId } : {}),
      createdAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

/**
 * Insert an invite_tokens row for the given access row.
 *
 * The token UUID is generated automatically by Drizzle's defaultRandom()
 * unless overridden. Tests that need a known token value should pass it via
 * overrides.
 *
 * @param params.expiresInDays - Days from now until the token expires.
 *   Defaults to 7 (matching the production behaviour). Pass a negative value
 *   to create an already-expired token for testing the 410 Gone path.
 */
export async function seedInviteToken(params: {
  accessId: string;
  expiresInDays?: number;
  usedAt?: Date | null;
  overrides?: Partial<InviteTokenInsert>;
}): Promise<SeededInviteToken> {
  const { accessId, expiresInDays = 7, usedAt, overrides = {} } = params;

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + expiresInDays);

  const [row] = await db
    .insert(inviteTokens)
    .values({
      accessId,
      expiresAt,
      ...(usedAt !== undefined ? { usedAt } : {}),
      createdAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

/**
 * Insert a redline row.
 *
 * Sets party and status to sensible defaults. Tests can override any field
 * to exercise different acceptance/rejection paths.
 */
export async function seedRedline(params: {
  contractId: string;
  authorId: string;
  party: "internal" | "counterparty";
  status?: "pending" | "accepted" | "rejected" | "withdrawn";
  changeType?: "insert" | "delete" | "modify";
  proposedText?: string;
  originalText?: string;
  overrides?: Partial<RedlineInsert>;
}): Promise<SeededRedline> {
  const {
    contractId,
    authorId,
    party,
    status = "pending",
    changeType = "insert",
    proposedText = "proposed change text",
    originalText,
    overrides = {},
  } = params;

  const [row] = await db
    .insert(redlines)
    .values({
      contractId,
      markId: randomUUID(),
      changeType,
      authorId,
      authorDisplayName: "Test User",
      party,
      status,
      proposedText,
      ...(originalText !== undefined ? { originalText } : {}),
      createdAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

/**
 * Insert a comment row.
 *
 * Defaults to internal visibility so tests that verify external filtering
 * can rely on the comment NOT showing up without extra setup.
 */
export async function seedComment(params: {
  contractId: string;
  authorId: string;
  visibility?: "internal" | "external" | "group";
  body?: string;
  overrides?: Partial<CommentInsert>;
}): Promise<SeededComment> {
  const {
    contractId,
    authorId,
    visibility = "internal",
    overrides = {},
  } = params;

  const [row] = await db
    .insert(comments)
    .values({
      contractId,
      anchorMarkId: randomUUID(),
      visibility,
      authorId,
      authorDisplayName: "Test User",
      isImported: false,
      createdAt: new Date(),
      ...overrides,
    })
    .returning();

  return row!;
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────

/**
 * Truncate all tables touched by Phase 5 tests, in dependency order
 * (leaf tables first so FK constraints are not violated).
 *
 * Call this in beforeEach (not afterEach) so that a failing test leaves its
 * data in the DB for post-mortem inspection, and the next test starts clean.
 *
 * If your test touches tables beyond Phase 5, call truncateTables() directly
 * with the specific table names you need.
 */
export async function cleanupSharingTables(): Promise<void> {
  await truncateTables([
    "invite_tokens",
    "contract_accesses",
    "redlines",
    "comments",
    "contracts",
    "member",
    "organization",
    "user",
  ]);
}

/**
 * Convenience re-export so test files can call truncateTables without a
 * separate import from @pact/db.
 */
export { truncateTables };
