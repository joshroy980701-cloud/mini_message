import type { Metadata, Viewport } from "next";
import { Noto_Sans_TC, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
  adjustFontFallback: true,
});

const notoSansTC = Noto_Sans_TC({
  weight: ["400", "500", "700"],
  preload: false,
  variable: "--font-noto-tc",
  display: "swap",
  adjustFontFallback: true,
});

export const metadata: Metadata = {
  title: "Mini Message",
  description: "即時深色私人通訊空間",
  manifest: "/manifest.json?v=4",
  icons: {
    icon: [
      { url: "/pwa-icon-512.png", type: "image/png", sizes: "512x512" },
      { url: "/pwa-icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Mini Message",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-TW"
      className={`${plusJakartaSans.variable} ${notoSansTC.variable} dark select-none`}
    >
      <body className="jp-font-sans select-none bg-[#07060a] text-white antialiased selection:bg-[#d946ef] selection:text-white">
        {children}
      </body>
    </html>
  );
}
