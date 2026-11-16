import { openSecret, sealSecret } from "../src/common/crypto/secret-box";

// Payment gateway keys are sealed with AES-256-GCM before they're stored.
describe("secret box", () => {
  const before = process.env.SETTINGS_ENCRYPTION_KEY;
  afterEach(() => {
    if (before === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
    else process.env.SETTINGS_ENCRYPTION_KEY = before;
  });

  it("round-trips, never contains the plain value, and is different every time", () => {
    const value = { secret_key: "CHASECK-live-1234567890", password: "p@ss" };
    const a = sealSecret(value);
    const b = sealSecret(value);
    expect(a).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(a).not.toContain("CHASECK");
    expect(a).not.toBe(b);
    expect(openSecret(a)).toEqual(value);
    expect(openSecret(b)).toEqual(value);
  });

  it("refuses anything tampered with, or sealed under another key", () => {
    const sealed = sealSecret({ k: "v" });
    const [v, iv, tag, data] = sealed.split(":");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 1;
    expect(() => openSecret([v, iv, tag, flipped.toString("base64")].join(":"))).toThrow();
    expect(() => openSecret("plain text")).toThrow();
    process.env.SETTINGS_ENCRYPTION_KEY = "a-different-key-entirely-0123456789";
    expect(() => openSecret(sealed)).toThrow();
  });
});
