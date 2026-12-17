import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { SiteFooter } from "@/features/tools/SiteFooter";
import { SITE_URL } from "@/shared/site";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Craftik — документы готовы за минуту",
  alternates: { canonical: SITE_URL },
  openGraph: { siteName: "Craftik", locale: "ru_RU", type: "website" },
  description:
    "Бесплатная платформа для подготовки документов: правка PDF, фото → PDF, пароли, GIF. Без регистрации, файлы удаляются автоматически.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {children}
        <SiteFooter />
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
