import { createHmac, timingSafeEqual } from "node:crypto";

function sign(secret: string, purpose: string, payload: string) {
  if (!secret) throw Error("Signing key is not configured");
  return createHmac("sha256", secret)
    .update("rental:dsp:v1:" + purpose + "\0" + payload)
    .digest("base64url");
}
export function dspToken(secret: string, accessId: string) {
  return sign(secret, "access", accessId);
}
export function dspAllowed(
  header: string | null,
  secret: string,
  settings: { enabled: boolean; access_id: string },
) {
  if (!settings.enabled || !header || !/^Bearer [A-Za-z0-9_-]{43}$/.test(header)) return false;
  return timingSafeEqual(Buffer.from(header.slice(7)), Buffer.from(dspToken(secret, settings.access_id)));
}
export function dspEtag(
  secret: string,
  settings: { access_id: string; version: number },
  source: { case_key: string; source_stamp: string; revision: number },
) {
  return sign(
    secret,
    "version",
    JSON.stringify([
      settings.access_id,
      settings.version,
      source.case_key,
      source.source_stamp,
      source.revision,
    ]),
  );
}
