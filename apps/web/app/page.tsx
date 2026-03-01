import { redirect } from "next/navigation";

// Root redirects to the authenticated dashboard.
// Better-Auth middleware handles the auth gate.
export default function HomePage() {
  redirect("/dashboard");
}
