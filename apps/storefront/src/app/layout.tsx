import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StoreHeader } from "@/components/StoreHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Tohfa Luxe | Thoughtful gifts",
    template: "%s | Tohfa Luxe",
  },
  description: "Thoughtful gifts, beautifully chosen.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fbf8f3] text-stone-900 antialiased">
        <StoreHeader />
        {children}
        <footer className="mt-20 border-t border-stone-200">
          <div className="mx-auto max-w-7xl px-4 py-8 text-sm text-stone-500 sm:px-6 lg:px-8">
            © {new Date().getFullYear()} Tohfa Luxe · UAE
          </div>
        </footer>
      </body>
    </html>
  );
}
