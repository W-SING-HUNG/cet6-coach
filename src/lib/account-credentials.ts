import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export class AccountError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const opaqueId = () => randomBytes(16).toString("hex");
export const digest = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
export function equalDigests(a: string, b: string) {
  return /^[0-9a-f]{64}$/.test(a) && /^[0-9a-f]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function newCode() {
  return opaqueId().toUpperCase().match(/.{4}/g)!.join("-");
}
export const codeDigest = (value: string) => digest(value.replace(/[-\s]/g, "").toUpperCase());

// scrypt parameters are versioned in the stored string. Never take KDF costs
// from a request. Bound simultaneous memory use separately from attempt limits.
const version = "scrypt-17-8-1";
let inFlight = 0;
async function derive(value: string, salt: string) {
  if (inFlight >= 2) throw new AccountError("登录请求较多，请稍后重试。", 429);
  inFlight++;
  try {
    return await new Promise<string>((resolve, reject) =>
      scrypt(value, Buffer.from(salt, "hex"), 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
        (error, result) => error ? reject(error) : resolve(result.toString("hex"))));
  } finally {
    inFlight--;
  }
}

export async function protect(value: string) {
  const salt = opaqueId();
  return [version, salt, await derive(value, salt)].join("$");
}

export async function verifyCredential(value: string, stored?: string) {
  const [format, savedSalt, savedDigest] = stored?.split("$") ?? [];
  const valid = format === version && /^[0-9a-f]{32}$/.test(savedSalt);
  const key = await derive(value, valid ? savedSalt : opaqueId());
  return valid && equalDigests(key, savedDigest);
}
