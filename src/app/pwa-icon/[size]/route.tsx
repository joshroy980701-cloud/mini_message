import { ImageResponse } from "next/og";

export async function GET(
  _request: Request,
  { params }: { params: { size: string } }
) {
  const parsed = Number(params.size);
  const size = parsed === 192 ? 192 : 512;
  const iconSize = Math.round(size * 0.56);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#3b82f6",
        }}
      >
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        </svg>
      </div>
    ),
    { width: size, height: size }
  );
}
