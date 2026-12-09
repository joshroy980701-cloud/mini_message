import { createECDH } from "node:crypto";
import { NextResponse } from "next/server";

export async function GET() {
  const existingPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (existingPublic) {
    return NextResponse.json({
      configured: true,
      publicKey: existingPublic,
    });
  }

  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();

  return NextResponse.json({
    configured: false,
    message: "請將以下兩組金鑰貼到 Vercel 的 Environment Variables 並重新部署：",
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
    VAPID_PRIVATE_KEY: ecdh.getPrivateKey().toString("base64url"),
  });
}
