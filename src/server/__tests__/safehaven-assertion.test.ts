import { describe, expect, it } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { signClientAssertion } from "../rails/safehaven-assertion";

describe("Safe Haven client assertion", () => {
  for (const type of ["pkcs8", "pkcs1"] as const) {
    it(`signs a verifiable RS256 JWT from a ${type} key`, async () => {
      const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      const pem = privateKey.export({ type, format: "pem" }).toString();
      const jwt = await signClientAssertion({ privateKeyPem: pem, clientId: "cid", issuer: "https://x.io", audience: "https://api.safehavenmfb.com", nowSec: 1000 });
      const [h, p, s] = jwt.split(".");
      const payload = JSON.parse(Buffer.from(p!, "base64url").toString());
      expect(payload).toMatchObject({ iss: "https://x.io", sub: "cid", aud: "https://api.safehavenmfb.com", iat: 1000, exp: 4600 });
      const v = createVerify("RSA-SHA256"); v.update(`${h}.${p}`);
      expect(v.verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
    });
  }
});
