"use client";

/**
 * AppHeader — top navigation bar for authenticated app pages (dashboard, etc.).
 *
 * Left:  Pact wordmark (Lora serif, forest green) that links back to /dashboard.
 * Right: "New contract" dialog trigger + user avatar dropdown (email + sign out).
 *
 * This is a Client Component because sign-out requires useRouter for the
 * post-sign-out redirect, and the user avatar initial is derived at render time.
 */

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut } from "@/lib/auth-client";
import { NewContractDialog } from "@/app/(app)/dashboard/_components/NewContractDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface AppHeaderProps {
  /** Authenticated user's email — shown in the dropdown and used to derive the avatar initial. */
  email: string;
  /** Active org ID — passed through to NewContractDialog. */
  orgId: string;
}

export function AppHeader({ email, orgId }: AppHeaderProps) {
  const router = useRouter();

  // Use the first character of the email as the avatar initial.
  const initial = email[0]?.toUpperCase() ?? "?";

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-white px-6 shadow-[0_1px_3px_rgba(120,100,80,0.08)]">
      {/* Pact logo */}
      <Link href="/dashboard" className="flex items-center">
        <Image src="/logo-black.png" alt="Pact" width={56} height={23} className="h-[23px] w-auto" priority />
      </Link>

      {/* Right: new contract + user menu */}
      <div className="flex items-center gap-3">
        <NewContractDialog orgId={orgId} />

        <DropdownMenu>
          {/* Avatar circle — shows the user's email initial */}
          <DropdownMenuTrigger className="flex h-8 w-8 select-none items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground outline-none ring-offset-background transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            {initial}
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-52">
            {/* Non-interactive email display */}
            <div className="truncate px-2 py-1.5 text-xs text-[var(--text-secondary)]">
              {email}
            </div>

            <DropdownMenuSeparator />

            <DropdownMenuItem
              className="cursor-pointer"
              onClick={() =>
                signOut({
                  fetchOptions: { onSuccess: () => router.push("/login") },
                })
              }
            >
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
