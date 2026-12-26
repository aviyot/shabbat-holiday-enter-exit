import type { Metadata, Viewport } from "next";
import { Noto_Sans_Hebrew } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import ServiceWorkerRegistration from "./ServiceWorkerRegistration";

const notoSansHebrew = Noto_Sans_Hebrew({
  subsets: ["hebrew", "latin"],
  weight: ["400", "600", "700"],
  display: "swap",
  variable: "--font-noto-hebrew",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://sh-time.vercel.app"),
  title: "כניסת ויציאת שבת וחג",
  description:
    "זמני כניסה ויציאת שבתות וחגים בערים ויישובים בישראל",
  keywords: [
    "שבת",
    "חג",
    "זמני כניסה",
    "זמני יציאה",
    "ירושלים",
    "תל אביב",
    "פרשת שבוע",
    "זמני שבת",
    "יישובים בישראל",
  ],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/icon-152x152.png", sizes: "152x152", type: "image/png" },
    ],
  },
  openGraph: {
    title: "כניסת ויציאת שבת וחג",
    description:
      "זמני כניסה ויציאת שבתות וחגים בערים ויישובים בישראל",
    locale: "he_IL",
    type: "website",
    url: "/",
    images: [
      {
        url: "/cover.jpg",
        width: 643,
        height: 429,
        alt: "נרות שבת, חלות וגביע קידוש",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "כניסת ויציאת שבת וחג",
    description:
      "זמני כניסה ויציאת שבתות וחגים בערים ויישובים בישראל",
    images: [
      {
        url: "/cover.jpg",
        alt: "נרות שבת, חלות וגביע קידוש",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "כניסה יציאה שבת",
  },
};

export const viewport: Viewport = {
  themeColor: "#1d1714",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="he" dir="rtl" className={notoSansHebrew.variable}>
      <body
        style={{
          display: "grid",
          gridTemplateRows: "auto auto 1fr auto auto",
          minHeight: "100dvh",
          rowGap: "8px",
          textAlign: "right",
        }}
      >
        {children}
        <ServiceWorkerRegistration />
        <Analytics />
      </body>
    </html>
  );
}
