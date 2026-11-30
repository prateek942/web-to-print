import type { Metadata } from "next";
import {
  Archivo_Black,
  Inter,
  JetBrains_Mono,
  Oswald,
  Space_Grotesk,
} from "next/font/google";
import "./globals.css";
import { AuthBar } from "@/components/auth/AuthBar";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const oswald = Oswald({ subsets: ["latin"], variable: "--font-oswald" });
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});
const archivoBlack = Archivo_Black({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-archivo-black",
});

export const metadata: Metadata = {
  title: "Web-to-Print Manufacturing Platform",
  description:
    "Multi-division custom print, race numbering, MTB boards, stamps, trophies, and laser cutting engine powered by Next.js and Supabase.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${oswald.variable} ${jetbrainsMono.variable} ${spaceGrotesk.variable} ${archivoBlack.variable}`}
    >
      <body className="min-h-screen bg-slate-950 text-slate-100">
        <AuthBar />
        {children}
      </body>
    </html>
  );
}
