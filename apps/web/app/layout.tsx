import type { Metadata } from "next";
import { Inter, Lora, Caveat } from "next/font/google";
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

const caveat = Caveat({
  subsets: ["latin"],
  variable: "--font-caveat",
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
    <html lang="en" className={`${inter.variable} ${lora.variable} ${caveat.variable}`}>
      <body>
        {children}
        <Toaster
          position="bottom-right"
          duration={3000}
          toastOptions={{
            unstyled: true,
            classNames: {
              toast: "relative overflow-hidden flex items-start gap-3 bg-[#FDFBF7] border border-[#E7E5E4] rounded-xl p-4 shadow-[0_4px_12px_rgba(120,100,80,0.10)] min-w-[320px] max-w-[400px] font-sans text-sm text-[#1C1917] animate-toast-enter",
              title: "font-medium text-[14px]",
              description: "text-[13px] text-[#78716C]",
              success: "border-l-4 border-l-[#A3B18A]",
              error: "border-l-4 border-l-[#E8725C]",
              warning: "border-l-4 border-l-[#B8860B]",
              info: "border-l-4 border-l-[#A3B18A]",
            },
          }}
        />
      </body>
    </html>
  );
}
