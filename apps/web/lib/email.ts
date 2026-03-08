/**
 * Email dispatch wrapper — Resend integration.
 *
 * All email sending in Phase 5 goes through this module. Each function is
 * a thin wrapper around the Resend SDK that constructs the React Email
 * component and sends it.
 *
 * IMPORTANT — BACKLOG (Phase 7):
 * These functions are called fire-and-forget from API route handlers:
 *   void sendInvitationEmail({...}).catch(log.error)
 *
 * When apps/worker is deployed in Phase 7, replace each call site with a
 * pg-boss job dispatch:
 *   await boss.send('send-email', { template: 'share-invitation', to, data })
 *
 * The SendEmailJob type should be defined in packages/types for the worker:
 *   type SendEmailJob = {
 *     template: 'share-invitation' | 'counterparty-commented' | ...
 *     to: string
 *     data: Record<string, string>
 *   }
 *
 * This file will be deleted when Phase 7 migrates to the worker pattern.
 */
import { Resend } from "resend";
import { createElement } from "react";
import ShareInvitationEmail from "@/emails/share-invitation";
import CounterpartyCommentedEmail from "@/emails/counterparty-commented";
import CounterpartyRedlinedEmail from "@/emails/counterparty-redlined";
import RedlineRespondedEmail from "@/emails/redline-responded";
import AccessRevokedEmail from "@/emails/access-revoked";
import LinkExpiringSoonEmail from "@/emails/link-expiring-soon";

// Resend client — lazily initialised on first use to avoid crashing
// during Next.js build when RESEND_API_KEY is not set.
let _resend: Resend | null = null;
function getResend(): Resend {
  if (!_resend) {
    _resend = new Resend(process.env.RESEND_API_KEY);
  }
  return _resend;
}

const FROM_ADDRESS = process.env.EMAIL_FROM ?? "Pact <noreply@usepact.app>";

// ─── Invitation ──────────────────────────────────────────────────────────────

export async function sendInvitationEmail(params: {
  to: string;
  sharerName: string;
  contractTitle: string;
  role: string;
  magicLink: string;
}): Promise<void> {
  await getResend().emails.send({
    from: FROM_ADDRESS,
    to: params.to,
    subject: `${params.sharerName} shared "${params.contractTitle}" with you on Pact`,
    react: createElement(ShareInvitationEmail, params),
  });
}

// ─── Counterparty Commented ───────────────────────────────────────────────────

export async function sendCounterpartyCommentedEmail(params: {
  to: string;
  commenterName: string;
  contractTitle: string;
  commentBody: string;
  contractLink: string;
}): Promise<void> {
  await getResend().emails.send({
    from: FROM_ADDRESS,
    to: params.to,
    subject: `${params.commenterName} commented on "${params.contractTitle}"`,
    react: createElement(CounterpartyCommentedEmail, params),
  });
}

// ─── Counterparty Redlined ────────────────────────────────────────────────────

export async function sendCounterpartyRedlinedEmail(params: {
  to: string;
  commenterName: string;
  contractTitle: string;
  redlineText: string;
  contractLink: string;
}): Promise<void> {
  await getResend().emails.send({
    from: FROM_ADDRESS,
    to: params.to,
    subject: `${params.commenterName} proposed a change to "${params.contractTitle}"`,
    react: createElement(CounterpartyRedlinedEmail, params),
  });
}

// ─── Redline Responded ────────────────────────────────────────────────────────

export async function sendRedlineRespondedEmail(params: {
  to: string;
  responderOrgName: string;
  contractTitle: string;
  decision: "accepted" | "rejected";
  redlineText: string;
  contractLink: string;
}): Promise<void> {
  const decisionText = params.decision === "accepted" ? "accepted" : "rejected";
  await getResend().emails.send({
    from: FROM_ADDRESS,
    to: params.to,
    subject: `Your proposed change was ${decisionText} — "${params.contractTitle}"`,
    react: createElement(RedlineRespondedEmail, params),
  });
}

// ─── Access Revoked ───────────────────────────────────────────────────────────

export async function sendAccessRevokedEmail(params: {
  to: string;
  contractTitle: string;
}): Promise<void> {
  await getResend().emails.send({
    from: FROM_ADDRESS,
    to: params.to,
    subject: `Your access to "${params.contractTitle}" has been removed`,
    react: createElement(AccessRevokedEmail, params),
  });
}

// ─── Link Expiring Soon ───────────────────────────────────────────────────────

export async function sendLinkExpiringSoonEmail(params: {
  to: string;
  contractTitle: string;
  expiresAt: string;
  manageLink: string;
}): Promise<void> {
  await getResend().emails.send({
    from: FROM_ADDRESS,
    to: params.to,
    subject: `Share access for "${params.contractTitle}" expires tomorrow`,
    react: createElement(LinkExpiringSoonEmail, params),
  });
}
