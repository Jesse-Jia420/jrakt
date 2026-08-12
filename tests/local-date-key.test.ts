import { describe, it, expect } from "vitest";
import { localDateKey, localMonthKey, parseLocalDateKey } from "@/lib/utils";

describe("localDateKey", () => {
  it("keeps a local-midnight watch date on the same calendar day", () => {
    // Mirrors how WatchedDatePopover stores "watched on 2026-08-09":
    // `new Date(y, m-1, d)` → local midnight, which is the previous UTC day
    // in Asia/Shanghai. ISO slice would wrongly report Aug 8.
    const watched = new Date(2026, 7, 9); // Aug 9 local
    expect(localDateKey(watched)).toBe("2026-08-09");
    expect(watched.toISOString().slice(0, 10)).toBe("2026-08-08");
    expect(localMonthKey(watched)).toBe("2026-08");
  });

  it("round-trips through parseLocalDateKey without UTC drift", () => {
    const d = parseLocalDateKey("2026-08-09");
    expect(localDateKey(d)).toBe("2026-08-09");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(7);
    expect(d.getDate()).toBe(9);
  });
});
