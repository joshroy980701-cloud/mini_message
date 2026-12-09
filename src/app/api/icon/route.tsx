import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawSize = Number(searchParams.get("size") || "512");
  const size = rawSize === 192 ? 192 : 512;
  const radius = Math.round(size * 0.22);
  const fontSize = Math.round(size * 0.44);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background:
            "linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%)",
          borderRadius: `${radius}px`,
          color: "#ffffff",
          fontSize: `${fontSize}px`,
          fontWeight: 800,
          fontFamily: "sans-serif",
        }}
      >
        M
      </div>
    ),
    {
      width: size,
      height: size,
    }
  );
}
