import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isLocal } from "@/db";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(24).toString("base64url");
export const newId = () => randomBytes(12).toString("base64url");

/** Local development only. A deployment without its own secrets refuses to start a session. */
const DEV_SECRET = "local-development-only-secret-not-used-when-deployed";
export const DEV_PASSPHRASE = "proof";

export function authSecret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return new TextEncoder().encode(s);
  if (isLocal() && !process.env.VERCEL) return new TextEncoder().encode(DEV_SECRET);
  throw new Error("AUTH_SECRET is missing or shorter than 32 characters.");
}

export function hashPassphrase(pass: string, salt = randomBytes(16).toString("hex")) {
  return `${salt}:${scryptSync(pass.normalize("NFKC"), salt, 32).toString("hex")}`;
}

export function passphraseHash(): string {
  const h = process.env.OWNER_PASSPHRASE_HASH;
  if (h) return h;
  if (isLocal() && !process.env.VERCEL) return hashPassphrase(DEV_PASSPHRASE, "local");
  throw new Error("OWNER_PASSPHRASE_HASH is not set.");
}

export function checkPassphrase(pass: string): boolean {
  const stored = passphraseHash();
  const [salt, want] = stored.split(":");
  const got = Buffer.from(hashPassphrase(pass, salt).split(":")[1], "hex");
  const expected = Buffer.from(want ?? "", "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

const sealKey = () => createHash("sha256").update("seal:").update(authSecret()).digest();

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", sealKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function unseal(sealed: string): string {
  const b = Buffer.from(sealed, "base64url");
  const d = createDecipheriv("aes-256-gcm", sealKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
