import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("getUnifiedAnticipated", () => {
  it("is exported from src/lib/feed.ts", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/lib/feed.ts"),
      "utf8"
    );
    expect(src).toMatch(/export async function getUnifiedAnticipated/);
    expect(src).toMatch(/status: "want"/);
    expect(src).toMatch(/isDefault: true/);
  });
});
