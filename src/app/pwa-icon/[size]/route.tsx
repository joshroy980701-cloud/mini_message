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
      // 尚未上傳圖片檔時自動使用下方同款向量發光圖示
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

  const svgSize = Math.round(size * 0.78);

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
            "radial-gradient(circle at 48% 48%, rgba(219, 39, 119, 0.38) 0%, rgba(147, 51, 234, 0.22) 38%, #07060a 74%)",
        }}
      >
        <svg width={svgSize} height={svgSize} viewBox="0 0 120 120" fill="none">
          <defs>
            <linearGradient
              id="miniMsgGrad"
              x1="20"
              y1="26"
              x2="100"
              y2="88"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#f43f5e" />
              <stop offset="48%" stopColor="#db2777" />
              <stop offset="100%" stopColor="#8b5cf6" />
            </linearGradient>
          </defs>

          {/* 外層毛玻璃光暈外框 */}
          <path
            d="M34 22 H86 A18 18 0 0 1 104 40 V66 A18 18 0 0 1 86 84 H46 L31 98 C29.5 99.3 27 98.2 27 96.2 V83.2 A18 18 0 0 1 16 66 V40 A18 18 0 0 1 34 22 Z"
            fill="rgba(255, 255, 255, 0.07)"
            stroke="rgba(255, 255, 255, 0.34)"
            strokeWidth="2.8"
          />

          {/* 主體粉紫漸層對話框 */}
          <path
            d="M36 28 H84 A14 14 0 0 1 98 42 V64 A14 14 0 0 1 84 78 H47 L35.5 89 C34.2 90.2 32 89.2 32 87.4 V77.3 A14 14 0 0 1 22 64 V42 A14 14 0 0 1 36 28 Z"
            fill="url(#miniMsgGrad)"
            stroke="rgba(255, 255, 255, 0.58)"
            strokeWidth="2.2"
          />

          {/* 中央白色發光小對話框 */}
          <path
            d="M49 41 H71 A6 6 0 0 1 77 47 V57 A6 6 0 0 1 71 63 H55 L49.8 68 C49 68.7 47.8 68.1 47.8 67.1 V62.8 A6 6 0 0 1 43 57 V47 A6 6 0 0 1 49 41 Z"
            stroke="rgba(255, 255, 255, 0.94)"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 內部微笑折線 */}
          <path
            d="M53 50.5 L60 55.5 L67 50.5"
            stroke="rgba(255, 255, 255, 0.96)"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    ),
    { width: size, height: size }
  );
}
