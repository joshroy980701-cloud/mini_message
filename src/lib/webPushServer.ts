import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign,
} from "node:crypto";

export interface StoredPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  tag?: string;
  senderId?: string;
}

function buildVapidJwt(
  audience: string,
  subject: string,
  publicKeyBase64Url: string,
  privateKeyBase64Url: string
): string {
  const pubBuf = Buffer.from(publicKeyBase64Url, "base64url");
  const privBuf = Buffer.from(privateKeyBase64Url, "base64url");

  const privateKey = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: pubBuf.subarray(1, 33).toString("base64url"),
      y: pubBuf.subarray(33, 65).toString("base64url"),
      d: privBuf.toString("base64url"),
    },
    format: "jwk",
  });

  const header = Buffer.from(
    JSON.stringify({ typ: "JWT", alg: "ES256" })
  ).toString("base64url");

  const payload = Buffer.from(
    JSON.stringify({
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
      sub: subject,
    })
  ).toString("base64url");

  const unsigned = `${header}.${payload}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");

  return `${unsigned}.${signature}`;
}

function encryptAes128GcmPayload(
  subscription: StoredPushSubscription,
  payloadString: string
): ArrayBuffer {
  const uaPublic = Buffer.from(subscription.p256dh, "base64url");
  const authSecret = Buffer.from(subscription.auth, "base64url");

  const serverEcdh = createECDH("prime256v1");
  serverEcdh.generateKeys();
  const asPublic = serverEcdh.getPublicKey();
  const ecdhSecret = serverEcdh.computeSecret(uaPublic);

  const salt = randomBytes(16);

  const prkKey = createHmac("sha256", authSecret).update(ecdhSecret).digest();
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = createHmac("sha256", prkKey)
    .update(Buffer.concat([keyInfo, Buffer.from([1])]))
    .digest();

  const prk = createHmac("sha256", salt).update(ikm).digest();
  const cek = createHmac("sha256", prk)
    .update(
      Buffer.concat([
        Buffer.from("Content-Encoding: aes128gcm\0", "utf8"),
        Buffer.from([1]),
      ])
    )
    .digest()
    .subarray(0, 16);

  const nonce = createHmac("sha256", prk)
    .update(
      Buffer.concat([
        Buffer.from("Content-Encoding: nonce\0", "utf8"),
        Buffer.from([1]),
      ])
    )
    .digest()
    .subarray(0, 12);

  const paddedPlaintext = Buffer.concat([
    Buffer.from(payloadString, "utf8"),
    Buffer.from([2]),
  ]);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(paddedPlaintext),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const header = Buffer.alloc(86);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);

  const combined = Buffer.concat([header, ciphertext]);
  const arrayBuffer = new ArrayBuffer(combined.length);
  new Uint8Array(arrayBuffer).set(combined);
  return arrayBuffer;
}

export async function sendWebPushNotification(
  subscription: StoredPushSubscription,
  payload: WebPushPayload,
  vapidPublicKey: string,
  vapidPrivateKey: string
): Promise<{ ok: boolean; status: number }> {
  const endpointUrl = new URL(subscription.endpoint);
  const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;
  const jwt = buildVapidJwt(
    audience,
    "mailto:push@minimessage.app",
    vapidPublicKey,
    vapidPrivateKey
  );

  const encryptedBody = encryptAes128GcmPayload(
    subscription,
    JSON.stringify(payload)
  );

  const res = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: "86400",
      Urgency: "high",
      Authorization: `vapid t=${jwt}, k=${vapidPublicKey}`,
    },
    body: encryptedBody,
  });

  return { ok: res.ok, status: res.status };
}
