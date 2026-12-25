import { existsSync, readFileSync } from "node:fs";
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { config } from "../proxy";
import manifest from "./manifest";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function sizeOf(path: string) {
  const file = readFileSync(path);
  expect(file.subarray(0, 8)).toEqual(PNG);
  return `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`;
}
const { icons = [], screenshots = [], shortcuts = [], ...app } = manifest();

describe("the installable app", () => {
  it("has what Chrome asks for", () => {
    expect(app).toMatchObject({ short_name: "Iuno", display: "standalone", scope: "/" });
    expect(app.start_url?.startsWith(app.scope!)).toBe(true);
    expect(icons.map(({ sizes, purpose }) => `${purpose} ${sizes}`)).toEqual(["any 192x192", "any 512x512", "maskable 512x512"]);
  });

  it.each([...icons, ...screenshots].map(({ src, sizes }) => [src, sizes]))("has %s in the size that it declares", (src, sizes) => {
    expect(sizeOf(`public${src}`)).toBe(sizes);
  });

  it("has an icon for the home screen of an iPhone", () => {
    expect(sizeOf("app/apple-icon.png")).toBe("180x180");
  });

  it("shows screenshots of one shape per kind of device", () => {
    for (const formFactor of ["narrow", "wide"]) {
      const shapes = screenshots.filter(({ form_factor }) => form_factor === formFactor).map(({ sizes }) => { const [width, height] = sizes!.split("x").map(Number); return width! / height!; });
      expect(new Set(shapes).size).toBe(1);
      expect(shapes[0]! > 1).toBe(formFactor === "wide");
    }
  });

  it.each([app.start_url!, ...shortcuts.map(({ url }) => url)])("opens an existing page at %s, after signing in", (url) => {
    const { pathname } = new URL(url, "http://localhost");
    expect(existsSync(`app/(product)${pathname}/page.tsx`)).toBe(true);
    expect(doesProxyMatch({ config, nextConfig, url })).toBe(true);
  });
});
