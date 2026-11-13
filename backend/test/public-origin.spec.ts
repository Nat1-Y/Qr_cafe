import { isAllowedPublicOrigin } from "../src/common/tenant/public-path";

describe("isAllowedPublicOrigin", () => {
  const saved = { origin: process.env.WEB_ORIGIN, lan: process.env.WEB_ORIGIN_LAN_PORT };
  afterEach(() => {
    process.env.WEB_ORIGIN = saved.origin;
    if (saved.lan === undefined) delete process.env.WEB_ORIGIN_LAN_PORT;
    else process.env.WEB_ORIGIN_LAN_PORT = saved.lan;
  });

  it("allows only listed origins when no LAN port is set", () => {
    process.env.WEB_ORIGIN = "http://localhost:3100,https://menu.example.com";
    delete process.env.WEB_ORIGIN_LAN_PORT;
    expect(isAllowedPublicOrigin("http://localhost:3100")).toBe(true);
    expect(isAllowedPublicOrigin("https://menu.example.com/")).toBe(true);
    expect(isAllowedPublicOrigin("http://192.168.1.8:3100")).toBe(false);
    expect(isAllowedPublicOrigin(undefined)).toBe(false);
  });

  it("with WEB_ORIGIN_LAN_PORT, allows any private Wi-Fi address on that port", () => {
    process.env.WEB_ORIGIN = "http://localhost:3100";
    process.env.WEB_ORIGIN_LAN_PORT = "3100";
    for (const ok of ["http://192.168.1.8:3100", "http://192.168.1.10:3100", "http://10.0.0.5:3100", "http://172.20.3.4:3100"]) {
      expect(isAllowedPublicOrigin(ok)).toBe(true);
    }
    for (const bad of [
      "http://192.168.1.8:3000", // other port
      "https://192.168.1.8:3100", // other scheme
      "http://8.8.8.8:3100", // public address
      "http://172.32.0.1:3100", // outside 172.16/12
      "http://192.168.1.300:3100",
      "http://evil.com:3100",
      "http://192.168.1.8.evil.com:3100",
    ]) {
      expect(isAllowedPublicOrigin(bad)).toBe(false);
    }
  });
});
