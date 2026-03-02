"use client";

// This must be a Client Component ("use client") for two reasons:
//   1. It uses useRouter() which is a browser-only React hook.
//   2. signOut() makes a fetch() call to /api/auth/sign-out with Content-Type: application/json.
//      A plain <form method="POST"> would send application/x-www-form-urlencoded,
//      which better-auth rejects with 415 Unsupported Media Type.
import { signOut } from "@/lib/auth-client";
import { useRouter } from "next/navigation";

export function SignOutButton() {
  const router = useRouter();

  return (
    <button
      className="text-sm text-gray-500 hover:text-gray-900"
      onClick={() =>
        // fetchOptions.onSuccess fires after the server confirms the session was deleted.
        // We then navigate to /login — router.push() handles the client-side redirect.
        signOut({ fetchOptions: { onSuccess: () => router.push("/login") } })
      }
    >
      Sign out
    </button>
  );
}
