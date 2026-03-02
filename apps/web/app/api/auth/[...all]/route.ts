// Catch-all route handler for better-auth.
//
// The [...all] dynamic segment means this file handles ALL requests to:
//   /api/auth/sign-in/email
//   /api/auth/sign-out
//   /api/auth/sign-up/email
//   /api/auth/callback/google   (OAuth callback)
//   /api/auth/session           (session refresh)
//   ... and every other better-auth endpoint.
//
// `toNextJsHandler` converts better-auth's internal request handler into
// standard Next.js GET and POST route handler functions.
// You never need to edit this file — configure auth behaviour in lib/auth.ts.
import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";

export const { GET, POST } = toNextJsHandler(auth);
