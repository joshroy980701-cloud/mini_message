import { ImageResponse } from "next/og";

export async function GET(
  _request: Request,
  context: { params: Promise<{ size: string }> | { size: string } }
) {
  const params = await Promise.resolve(context.params);
  const parsed = Number(params.size);
  const size = parsed === 192 ? 192 : 512;
  const boxSize = Math.round(size * 0.64);
  const innerSize = Math.round(size * 0.36);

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
            "radial-gradient(circle at 48% 45%, #4c1d4b 0%, #1a0b24 52%, #07060a 88%)",
        }}
      >
        <div
          style={{
            width: boxSize,
            height: boxSize,
            borderRadius: Math.round(size * 0.18),
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background:
              "linear-gradient(135deg, #f43f5e 0%, #db2777 48%, #8b5cf6 100%)",
            border: `${Math.max(2, Math.round(size * 0.012))}px solid rgba(255,255,255,0.55)`,
            boxShadow: "0 16px 40px rgba(219, 39, 119, 0.55)",
          }}
        >
          <svg
            width={innerSize}
            height={innerSize}
            viewBox="0 0 64 64"
            fill="none"
          >
            <path
              d="M16 14 H48 A8 8 0 0 1 56 22 V38 A8 8 0 0 1 48 46 H26 L17 54 C15.8 55 14 54.1 14 52.6 V45.4 A8 8 0 0 1 8 38 V22 A8 8 0 0 1 16 14 Z"
              stroke="#ffffff"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M23 28 L32 34.5 L41 28"
              stroke="#ffffff"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
    ),
    { width: size, height: size }
  );
}
