import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Starr Claims Copilot",
  description: "Officer workbench for Starr Health claims: extraction, deterministic adjudication, fraud signals, core sync",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <header className="border-b border-slate-200 bg-white">
          <nav className="mx-auto flex max-w-7xl items-center gap-6 px-6 py-3 text-sm">
            <a href="/" className="font-semibold tracking-tight text-slate-900">Starr Claims Copilot</a>
            <a href="/" className="text-slate-600 hover:text-slate-900">Queue</a>
            <a href="/new" className="text-slate-600 hover:text-slate-900">New claim</a>
            <a href="/metrics" className="text-slate-600 hover:text-slate-900">Metrics</a>
            <a href="/audit" className="text-slate-600 hover:text-slate-900">Audit</a>
            <a href="/rules" className="text-slate-600 hover:text-slate-900">Rules &amp; versions</a>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">{children}</main>
      </body>
    </html>
  );
}
