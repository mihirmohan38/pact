/**
 * apps/worker — Background job processor (pg-boss)
 *
 * Phase 0: Stub — connects to DB and starts pg-boss.
 *
 * Phase 4: Add extract-negotiation-record + index-clause-embedding jobs.
 * Phase 5: Add send-email job (Resend).
 * Phase 6: Add export-pdf job (Puppeteer).
 * Phase 7: Wire Claude API for classify + summarize.
 */
import PgBoss from "pg-boss";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

const log = createChildLogger({ service: "worker" });

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for the worker");
  }

  const boss = new PgBoss({ connectionString });

  boss.on("error", (err) => {
    log.error({ event: "pgboss.error", err });
  });

  await boss.start();
  log.info({ msg: "pg-boss worker started" });

  // Jobs are registered here as they are built per phase.
  // Example structure (Phase 4+):
  //
  // await boss.work('extract-negotiation-record', async (job) => {
  //   log.info({ event: LOG_EVENTS.JOB_STARTED, jobId: job.id, name: job.name })
  //   await extractNegotiationRecord(job.data)
  //   log.info({ event: LOG_EVENTS.JOB_COMPLETE, jobId: job.id, name: job.name })
  // })

  log.info({ msg: "Worker ready — no jobs registered yet (Phase 0 stub)" });
}

main().catch((err) => {
  log.error({ msg: "Worker startup failed", err });
  process.exit(1);
});
