// instrumentation.ts is a special Next.js file. The exported `register()`
// function is called ONCE when the Next.js server boots — before any requests
// are served. It's the right place to initialise global singletons like Sentry.
//
// Why the NEXT_RUNTIME check?
// Next.js can run code in two different environments:
//   "nodejs" — the standard Node.js server (most API routes, Server Components)
//   "edge"   — the Edge Runtime (middleware, edge API routes — no Node.js APIs)
// We must import the correct Sentry config for each because they have different
// capabilities (e.g. the Node.js config can capture full stack traces).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.server.config");
  }
}
