import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// 사용자별 Google Drive 토큰 암호화(AES-256-GCM). 키는 서버 환경변수 DRIVE_TOKEN_ENC_KEY(32바이트, base64 또는 hex).
// 암호문은 사용자 id를 추가 인증 데이터(AAD)로 묶는다 → 다른 사용자 행으로 옮기면 복호화되지 않는다.
// 키 값은 어떤 로그·응답에도 출력하지 않는다.

const VERSION = "v1";

export function getTokenKey(): Buffer | null {
  const raw = (process.env.DRIVE_TOKEN_ENC_KEY ?? "").trim();
  if (!raw) return null;
  const key = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function encryptForUser(plaintext: string, userId: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(userId, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, body]).toString("base64")}`;
}

/** 복호화 실패(키 변경·변조·다른 사용자 행)는 null. */
export function decryptForUser(ciphertext: string, userId: string, key: Buffer): string | null {
  const [version, payload] = ciphertext.split(":", 2);
  if (version !== VERSION || !payload) return null;
  try {
    const buf = Buffer.from(payload, "base64");
    if (buf.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    decipher.setAAD(Buffer.from(userId, "utf8"));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
