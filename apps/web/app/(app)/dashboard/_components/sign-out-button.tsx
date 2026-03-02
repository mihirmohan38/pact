"use client";

import { signOut } from "@/lib/auth-client";
import { useRouter } from "next/navigation";

export function SignOutButton() {
  const router = useRouter();

  return (
    <button
      className="text-sm text-gray-500 hover:text-gray-900"
      onClick={() => signOut({ fetchOptions: { onSuccess: () => router.push("/login") } })}
    >
      Sign out
    </button>
  );
}
