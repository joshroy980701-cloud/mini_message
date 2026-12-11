import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";

async function loadCustomIconDataUrl(): Promise<string | null> {
  const candidates = [
    { file: "app-icon.jpg", mime: "image/jpeg" },
    { file: "app-icon.png", mime: "image/png" },
  ];

  for (const item of candidates) {
    try {
      const filePath = path.join(process.cwd(), "public", item.file);
      const buffer = await readFile(filePath);
      return `data:${item.mime};base64,${buffer.toString("base64")}`;
    } catch {
      // 檔案尚未上傳時繼續檢查下一個格式
    }
  }
  return null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ size: string }> | { size: string } }
) {
  const params = await Promise.resolve(context.params);
  const parsed = Number(params.size);
  const size = parsed === 192 ? 192 : 512;
  const customIcon = await loadCustomIconDataUrl();

  if (customIcon) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#07060a",
          }}
        >
          <img
            src={customIcon}
            width={size}
            height={size}
            style={{
              objectFit: "cover",
              transform: "scale(1.08)",
            }}
          />
        </div>
      ),
      { width: size, height: size }
    );
  }

  const bubbleBoxSize = Math.round(size * 0.58);
  const bubbleRadius = Math.round(size * 0.16);
  const svgSize = Math.round(size * 0.34);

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
            "radial-gradient(circle at 35% 30%, rgba(219, 39, 119, 0.32), rgba(147, 51, 234, 0.18) 46%, #07060a 80%)",
        }}
      >
        <div
          style={{
            width: bubbleBoxSize,
            height: bubbleBoxSize,
            borderRadius: bubbleRadius,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "linear-gradient(135deg, #db2777 0%, #9333ea 100%)",
            border: `${Math.max(2, Math.round(size * 0.008))}px solid rgba(255, 255, 255, 0.28)`,
          }}
        >
          <svg
            width={svgSize}
            height={svgSize}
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
      </div>
    ),
    { width: size, height: size }
  );
}
