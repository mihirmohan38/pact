import { requireSession } from "@/lib/auth-session";
import { redirect } from "next/navigation";
import Link from "next/link";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await requireSession().catch(() => null);
  if (!session) redirect("/login");

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Top navigation */}
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <span className="text-lg font-semibold text-gray-900">Pact</span>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-500">{session.user.email}</span>
          <form action="/api/auth/sign-out" method="POST">
            <button type="submit" className="text-sm text-gray-500 hover:text-gray-900">
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-semibold text-gray-900">Contracts</h1>
          <button className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
            New contract
          </button>
        </div>

        {/* Contract list — populated in Phase 1 when editor is built */}
        <div className="rounded-lg border border-gray-200 bg-white">
          <div className="px-6 py-12 text-center text-sm text-gray-400">
            <p className="font-medium text-gray-600 mb-1">No contracts yet</p>
            <p>Create your first contract or import a .docx file to get started.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
