import type { Metadata } from "next";
import { Inter, Lora } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const lora = Lora({
  subsets: ["latin"],
  variable: "--font-lora",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Pact", template: "%s | Pact" },
  description: "Contract negotiation with institutional memory",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${lora.variable}`}>
      <body>
        {children}
        <Toaster
          position="top-center"
          duration={3000}
          toastOptions={{
            style: {
              background: "oklch(0.87 0.04 145)",
              color: "oklch(0.32 0.10 145)",
              border: "none",
              borderRadius: "24px",
              width: "min(475px, 90vw)",
              textAlign: "center" as const,
              justifyContent: "center",
              fontSize: "13px",
            },
          }}
        />
      </body>
    </html>
  );
}
