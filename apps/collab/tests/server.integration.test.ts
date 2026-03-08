/**
 * Integration tests for the Hocuspocus collab server
 *
 * Spins up a real Hocuspocus server in-process with the same auth + write guard
 * hooks as production. Connects multiple HocuspocusProvider clients over real
 * WebSockets to verify:
 *
 *   1. Two clients can connect and sync edits via Yjs CRDT
 *   2. Write guard rejects edits from viewers
 *   3. Write guard rejects edits from commenters
 *   4. Stateless messages are relayed to peers (but not sender)
 *   5. Invalid/missing tokens are rejected
 *   6. Expired tokens are rejected
 *   7. Contract ID mismatch is rejected
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { Server } from "@hocuspocus/server";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { createHmac } from "node:crypto";
import * as Y from "yjs";
import WebSocket from "ws";

// ─── Test helpers ─────────────────────────────────────────────────────────────

const TEST_SECRET = "test-secret-for-integration-tests-at-least-32-chars";
const TEST_PORT = 9876; // avoid conflicts with dev server on 1234
const TEST_URL = `ws://127.0.0.1:${TEST_PORT}`;

interface TokenPayload {
  userId: string;
  orgId: string;
  contractId: string;
  isExternal: boolean;
  party: string;
  role: string | null;
  displayName: string;
  iat?: number;
  exp?: number;
}

/** Creates a signed collab token (mirrors apps/web/lib/collab-token.ts). */
function createTestToken(
  payload: TokenPayload,
  { secret = TEST_SECRET, ttl = 300 } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const full = {
    ...payload,
    iat: payload.iat ?? now,
    exp: payload.exp ?? now + ttl,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("hex");
  return `${encoded}.${sig}`;
}

const DEFAULT_PAYLOAD: TokenPayload = {
  userId: "user_1",
  orgId: "org_1",
  contractId: "contract_1",
  isExternal: false,
  party: "internal",
  role: null,
  displayName: "Alice",
};

/** Waits for a provider to reach "connected" via the status event. */
function waitForConnect(
  provider: HocuspocusProvider,
  timeoutMs = 5000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for connect`)),
      timeoutMs,
    );

    provider.on("connect", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Waits for a Yjs text to contain the expected string. */
function waitForText(
  ytext: Y.Text,
  expected: string,
  timeoutMs = 5000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            `Timed out waiting for text "${expected}", got "${ytext.toString()}"`,
          ),
        ),
      timeoutMs,
    );

    const check = () => {
      if (ytext.toString() === expected) {
        clearTimeout(timer);
        ytext.unobserve(check);
        resolve();
      }
    };

    // Check immediately.
    check();
    ytext.observe(check);
  });
}

// ─── Server setup ─────────────────────────────────────────────────────────────

// We import the actual auth + guard modules to keep tests aligned with production.
// Set the secret before importing auth (it reads from process.env at call time).
process.env.COLLAB_AUTH_SECRET = TEST_SECRET;

// Dynamic imports after env setup.
const { verifyCollabToken } = await import("../src/auth");
const { checkWritePermission } = await import("../src/guards");

let server: ReturnType<typeof Server.configure>;
const activeProviders: HocuspocusProvider[] = [];

/** Creates a provider, tracks it for cleanup. */
function createProvider(
  documentName: string,
  token: string,
  opts: { connect?: boolean } = {},
): HocuspocusProvider {
  const ydoc = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: TEST_URL,
    name: documentName,
    document: ydoc,
    token,
    connect: opts.connect ?? true,
    // Provide WebSocket polyfill for Node.js (no browser global).
    WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
    // Disable automatic reconnect in tests — we want failures to stay failed.
    maxAttempts: 1,
  });
  activeProviders.push(provider);
  return provider;
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

beforeAll(async () => {
  server = Server.configure({
    port: TEST_PORT,
    // No persistence in tests — all in-memory.
    extensions: [],

    async onAuthenticate(data) {
      const token = data.token;
      if (!token) throw new Error("Missing authentication token");

      const payload = verifyCollabToken(token);
      if (!payload) throw new Error("Invalid or expired authentication token");

      if (payload.contractId !== data.documentName) {
        throw new Error("Token contract ID does not match document name");
      }

      data.context = {
        userId: payload.userId,
        orgId: payload.orgId,
        contractId: payload.contractId,
        isExternal: payload.isExternal,
        party: payload.party,
        role: payload.role,
        displayName: payload.displayName,
        tokenExp: payload.exp,
      };

      // Use Hocuspocus readOnly to block writes at message level.
      const writeResult = checkWritePermission({
        userId: payload.userId,
        contractId: payload.contractId,
        isExternal: payload.isExternal,
        party: payload.party,
        role: payload.role,
      });

      if (!writeResult.allowed) {
        data.connection.readOnly = true;
      }
    },

    async onStateless(data) {
      const senderSocketId = data.connection.socketId;
      data.document.broadcastStateless(
        data.payload,
        (conn) => conn.socketId !== senderSocketId,
      );
    },
  });

  await server.listen();
});

afterEach(() => {
  // Disconnect and clean up all providers created during the test.
  for (const p of activeProviders) {
    p.disconnect();
    p.destroy();
  }
  activeProviders.length = 0;
});

afterAll(async () => {
  await server.destroy();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("collab server integration", () => {
  // 1. Two clients sync edits
  it("syncs edits between two connected clients", async () => {
    const docName = "contract_sync_test";
    const tokenA = createTestToken({ ...DEFAULT_PAYLOAD, contractId: docName, displayName: "Alice" });
    const tokenB = createTestToken({ ...DEFAULT_PAYLOAD, contractId: docName, userId: "user_2", displayName: "Bob" });

    const providerA = createProvider(docName, tokenA);
    const providerB = createProvider(docName, tokenB);

    await waitForConnect(providerA);
    await waitForConnect(providerB);

    // Alice types into the shared document.
    const textA = providerA.document!.getText("default");
    const textB = providerB.document!.getText("default");

    textA.insert(0, "Hello from Alice");

    // Bob should see Alice's edit.
    await waitForText(textB, "Hello from Alice");
    expect(textB.toString()).toBe("Hello from Alice");

    // Bob appends text.
    textB.insert(textB.length, " and Bob");

    // Alice should see the combined text.
    await waitForText(textA, "Hello from Alice and Bob");
    expect(textA.toString()).toBe("Hello from Alice and Bob");
  });

  // 2. Write guard rejects viewer edits
  it("rejects document edits from viewers", async () => {
    const docName = "contract_viewer_test";

    // First connect an editor to create the document.
    const editorToken = createTestToken({ ...DEFAULT_PAYLOAD, contractId: docName });
    const editorProvider = createProvider(docName, editorToken);
    await waitForConnect(editorProvider);

    // Connect a viewer.
    const viewerToken = createTestToken({
      ...DEFAULT_PAYLOAD,
      contractId: docName,
      userId: "user_viewer",
      role: "viewer",
      isExternal: true,
      party: "counterparty",
      displayName: "Viewer",
    });
    const viewerProvider = createProvider(docName, viewerToken);
    await waitForConnect(viewerProvider);

    // Viewer tries to edit — the server should reject the update.
    const viewerText = viewerProvider.document!.getText("default");
    viewerText.insert(0, "unauthorized edit");

    // Give the server a moment to process the update.
    await new Promise((r) => setTimeout(r, 500));

    // The editor's document should NOT contain the viewer's edit.
    const editorText = editorProvider.document!.getText("default");
    expect(editorText.toString()).not.toContain("unauthorized edit");
  });

  // 3. Write guard rejects commenter edits
  it("rejects document edits from commenters", async () => {
    const docName = "contract_commenter_test";

    const editorToken = createTestToken({ ...DEFAULT_PAYLOAD, contractId: docName });
    const editorProvider = createProvider(docName, editorToken);
    await waitForConnect(editorProvider);

    const commenterToken = createTestToken({
      ...DEFAULT_PAYLOAD,
      contractId: docName,
      userId: "user_commenter",
      role: "commenter",
      isExternal: true,
      party: "counterparty",
      displayName: "Commenter",
    });
    const commenterProvider = createProvider(docName, commenterToken);
    await waitForConnect(commenterProvider);

    const commenterText = commenterProvider.document!.getText("default");
    commenterText.insert(0, "comment edit");

    await new Promise((r) => setTimeout(r, 500));

    const editorText = editorProvider.document!.getText("default");
    expect(editorText.toString()).not.toContain("comment edit");
  });

  // 4. Stateless messages are relayed to peers but not sender
  it("relays stateless messages to peers but not sender", async () => {
    const docName = "contract_stateless_test";
    const tokenA = createTestToken({ ...DEFAULT_PAYLOAD, contractId: docName, displayName: "Alice" });
    const tokenB = createTestToken({ ...DEFAULT_PAYLOAD, contractId: docName, userId: "user_2", displayName: "Bob" });

    const providerA = createProvider(docName, tokenA);
    const providerB = createProvider(docName, tokenB);

    await waitForConnect(providerA);
    await waitForConnect(providerB);

    // Track messages received by each provider.
    const messagesA: string[] = [];
    const messagesB: string[] = [];

    providerA.on("stateless", ({ payload }: { payload: string }) => {
      messagesA.push(payload);
    });
    providerB.on("stateless", ({ payload }: { payload: string }) => {
      messagesB.push(payload);
    });

    // Alice sends a stateless message.
    const msg = JSON.stringify({ type: "annotations-changed" });
    providerA.sendStateless(msg);

    // Give the message time to relay.
    await new Promise((r) => setTimeout(r, 500));

    // Bob should receive it, Alice should not (sender excluded).
    expect(messagesB).toHaveLength(1);
    expect(JSON.parse(messagesB[0]!)).toEqual({ type: "annotations-changed" });
    expect(messagesA).toHaveLength(0);
  });

  // 5. Invalid token is rejected
  it("rejects connections with invalid tokens", async () => {
    const docName = "contract_invalid_token";
    const provider = createProvider(docName, "totally-invalid-token");

    await new Promise<void>((resolve) => {
      provider.on("authenticationFailed", () => resolve());
    });

    expect(provider.isAuthenticated).toBe(false);
  });

  // 6. Expired token is rejected
  it("rejects connections with expired tokens", async () => {
    const docName = "contract_expired_token";
    const token = createTestToken(
      { ...DEFAULT_PAYLOAD, contractId: docName },
      { ttl: -300 }, // expired 5 minutes ago
    );

    const provider = createProvider(docName, token);

    await new Promise<void>((resolve) => {
      provider.on("authenticationFailed", () => resolve());
    });

    expect(provider.isAuthenticated).toBe(false);
  });

  // 7. Contract ID mismatch is rejected
  it("rejects connections when token contractId does not match document name", async () => {
    const token = createTestToken({ ...DEFAULT_PAYLOAD, contractId: "contract_A" });
    const provider = createProvider("contract_B", token);

    await new Promise<void>((resolve) => {
      provider.on("authenticationFailed", () => resolve());
    });

    expect(provider.isAuthenticated).toBe(false);
  });
});
