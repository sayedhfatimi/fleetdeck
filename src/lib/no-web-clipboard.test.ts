import { describe, expect, it } from "vitest";

const files = import.meta.glob("/src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("web clipboard", () => {
  it("only clipboard.ts touches navigator.clipboard", () => {
    const offenders = Object.entries(files)
      .filter(([path]) => !path.endsWith("/src/lib/clipboard.ts"))
      .filter(([path]) => !path.endsWith("/src/lib/no-web-clipboard.test.ts"))
      .filter(([, src]) => src.includes("navigator.clipboard"))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
