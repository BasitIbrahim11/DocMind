import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { SessionProvider } from "@/providers/session-provider";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "DocMind — Multimodal Document Intelligence", template: "%s · DocMind" },
  description: "Ask questions, extract structured data, compare and audit documents with a local vision-language model.",
};
export const viewport: Viewport = { themeColor: "#5b5bf0", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} dark`} style={{ colorScheme: "dark" }} suppressHydrationWarning>
      <body className="font-sans"><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
