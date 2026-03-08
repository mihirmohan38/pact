/**
 * apps/collab — Hocuspocus Database persistence extension
 *
 * Reads and writes the raw Yjs binary state (Uint8Array) for each contract
 * document to the `contract_documents` table in Postgres.
 *
 * The Hocuspocus `Database` extension calls:
 *   - `fetch` when a client connects and needs the current document state
 *   - `store`  when the document changes and needs to be persisted
 *
 * The `documentName` passed by Hocuspocus is the contractId UUID.
 * Hocuspocus guarantees these calls are serialised per document name,
 * so we don't need explicit row-level locking.
 */
import { Database } from "@hocuspocus/extension-database";
import { db, contractDocuments } from "@pact/db";
import { eq } from "drizzle-orm";
import { createChildLogger } from "@pact/logger";

const log = createChildLogger({ service: "collab", module: "persistence" });

export const databaseExtension = new Database({
  /**
   * Called when a client opens a document. Returns the stored Yjs state so
   * Hocuspocus can initialise the in-memory document. Returns `null` if the
   * document has never been persisted (first open — Hocuspocus starts empty).
   */
  async fetch({ documentName }) {
    const start = Date.now();
    try {
      const row = await db.query.contractDocuments.findFirst({
        where: eq(contractDocuments.contractId, documentName),
      });

      log.info({
        event: "collab.persistence_fetch",
        contractId: documentName,
        found: !!row,
        sizeBytes: row?.ydoc?.byteLength ?? 0,
        durationMs: Date.now() - start,
      });

      // Return null (not undefined) — Hocuspocus interprets null as "no data yet".
      return row ? row.ydoc : null;
    } catch (err) {
      log.error({
        event: "collab.persistence_fetch_error",
        contractId: documentName,
        err,
        durationMs: Date.now() - start,
      });
      throw err;
    }
  },

  /**
   * Called after every collaborative edit session when Hocuspocus has a new
   * document state to persist. Uses INSERT ... ON CONFLICT DO UPDATE so the
   * first save creates the row and subsequent saves update it atomically.
   */
  async store({ documentName, state }) {
    const start = Date.now();
    try {
      await db
        .insert(contractDocuments)
        .values({
          contractId: documentName,
          ydoc: state,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: contractDocuments.contractId,
          set: {
            ydoc: state,
            updatedAt: new Date(),
          },
        });

      log.info({
        event: "collab.persistence_store",
        contractId: documentName,
        sizeBytes: state.byteLength,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      log.error({
        event: "collab.persistence_store_error",
        contractId: documentName,
        sizeBytes: state.byteLength,
        err,
        durationMs: Date.now() - start,
      });
      throw err;
    }
  },
});
