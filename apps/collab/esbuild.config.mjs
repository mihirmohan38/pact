import { build } from "esbuild";

await build({
  entryPoints: ["src/server.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  outfile: "dist/server.bundle.cjs",
  // Externalize only native/binary packages that can't be bundled.
  // Everything else (workspace packages, pure-JS deps) gets inlined.
  external: [
    "pg-native", // optional native addon for pg
  ],
  // Suppress warnings about require() of ESM packages — esbuild handles it.
  logLevel: "info",
});
