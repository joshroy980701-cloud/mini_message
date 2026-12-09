import type { Metadata, Viewport } from "next";
import "./globals.css";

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
    <html lang="zh-TW" className="dark select-none">
      <body className="select-none bg-black text-white antialiased selection:bg-[#8b2cf5] selection:text-white">
        {children}
      </body>
    </html>
  );
}
