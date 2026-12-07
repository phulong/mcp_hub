import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { LocalKms, Vault, sha256 } from "./index.js";

describe("vault", () => {
  const vault = new Vault(new LocalKms(randomBytes(32).toString("base64")));
  it("round-trips access and refresh tokens", async () => {
    const s = await vault.seal("access-123", "refresh-456");
    expect(s.encryptedAccess.toString()).not.toContain("access-123");
    expect(await vault.open(s)).toEqual({ access: "access-123", refresh: "refresh-456" });
  });
  it("handles missing refresh token", async () => {
    expect((await vault.open(await vault.seal("a"))).refresh).toBeNull();
  });
  it("rejects tampered ciphertext", async () => {
    const s = await vault.seal("a");
    s.encryptedAccess[s.encryptedAccess.length - 1] ^= 1;
    await expect(vault.open(s)).rejects.toThrow();
  });
  it("rejects bad master key", () => {
    expect(() => new LocalKms("c2hvcnQ=")).toThrow();
  });
  it("hashes deterministically", () => expect(sha256("x")).toBe(sha256("x")));
});
