import type { Metadata, Viewport } from "next";
import "./globals.css";
import ViewportGuard from "@/components/ViewportGuard";

export const metadata: Metadata = {
  title: "Mini Message",
  description: "即時深色通訊軟體",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Mini Message",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-Hant"
      className="h-full w-full overflow-hidden bg-[#09090b] select-none"
      style={{
        touchAction: "pan-x pan-y",
        overscrollBehavior: "none",
        WebkitTextSizeAdjust: "100%",
      }}
    >
      <body
        className="h-[100dvh] w-full overflow-hidden bg-[#09090b] text-zinc-100 antialiased"
        style={{
          touchAction: "pan-x pan-y",
          overscrollBehavior: "none",
        }}
      >
        <ViewportGuard />
        {children}
      </body>
    </html>
  );
}
