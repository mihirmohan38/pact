// Better-Auth managed tables — schema must exactly match what better-auth expects.
// Do NOT rename columns or change types without also updating the better-auth
// config in apps/web/lib/auth.ts AND regenerating migrations.
//
// Docs: https://www.better-auth.com/docs/concepts/database
import {
  boolean,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// Core user identity. One row per person, regardless of how many
// social providers they've linked (those go in `account`).
export const user = pgTable("user", {
  id: text("id").primaryKey(),    // better-auth generates its own nanoid
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(),
  image: text("image"),           // avatar URL (from OAuth or Gravatar)
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

// A session represents a logged-in browser session.
// better-auth creates one on sign-in and deletes it on sign-out or expiry.
export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(), // opaque token stored in the session cookie
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  // Set by the organizations plugin when the user switches active org.
  // Lets the UI know which org context to show without an extra DB lookup.
  activeOrganizationId: text("active_organization_id"),
});

// Credentials and OAuth tokens for a linked sign-in method.
// One user can have multiple accounts (email/password + Google, for example).
export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),   // provider's own user ID
  providerId: text("provider_id").notNull(), // e.g. "google", "credential"
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  // Hashed password for the "credential" provider (email+password sign-in).
  // null for OAuth-only accounts.
  password: text("password"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

// Short-lived tokens used for email verification and password reset flows.
export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(), // usually the email address
  value: text("value").notNull(),           // the one-time token sent in the email
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

// An organization is the top-level multi-tenant unit.
// All contracts, members, and AI memory belong to an org.
//
// better-auth's organizations plugin manages the core fields.
// Pact extends it with `features` (per-org feature flags).
export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").unique(), // URL-safe org identifier (e.g. "acme-legal")
  logo: text("logo"),          // avatar URL
  createdAt: timestamp("created_at").notNull(),
  metadata: text("metadata"),  // arbitrary string, managed by better-auth
  // Per-org feature flag map, e.g. { editor: true, ai: false }.
  // Gated features are checked via hasFeature() in apps/web/lib/feature-flags.ts.
  // Defaults to empty {} (all features disabled until explicitly enabled).
  features: jsonb("features").$type<Record<string, boolean>>().default({}),
});

// Organization membership. Many-to-many between user and organization.
export const member = pgTable("member", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  // 'owner' | 'admin' | 'member' — defined in better-auth config in lib/auth.ts
  role: text("role").notNull(),
  createdAt: timestamp("created_at").notNull(),
});

// A pending org membership invite sent to an email address.
// Accepted invitations create a new `member` row via better-auth.
export const invitation = pgTable("invitation", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  // 'pending' | 'accepted' | 'rejected' | 'canceled'
  status: text("status").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  inviterId: text("inviter_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});
