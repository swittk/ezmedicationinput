import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("PRN reason ends at a detached course multiplication marker", () => {
  for (const [sig, reason, days] of [
    ["1 tab q8h prn pain x 5 days", "pain", 5],
    ["1 tab po q8h prn nausea x 3 days", "nausea", 3],
    ["1 tab q8h prn pain x 5 days then stop", "pain", 5]
  ] as const) {
    it(sig, () => {
      const item = parseSig(sig).items[0];
      expect(item.fhir.asNeededFor?.[0]?.text).toBe(reason);
      expect(item.fhir.timing?.repeat?.boundsDuration?.value).toBe(days);
      expect(item.longText).not.toMatch(/\bx\b/);
    });
  }
});
