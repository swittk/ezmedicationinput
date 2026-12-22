import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("conditional PRN on a dose-less scheduled application", () => {
  const cases: Array<[string, string | undefined]> = [
    ["Apply twice daily when needed", undefined],
    ["Apply when needed", undefined],
    ["Apply twice daily when itchy", "itch"],
    ["Apply to the rash twice daily when itchy", "itch"],
    ["Apply thinly twice daily when itchy", "itch"],
    ["ทาวันละ 2 ครั้ง ถ้าคัน", "คัน"],
    ["ทาวันละ 2 ครั้ง เวลาคัน", "คัน"],
  ];
  it.each(cases)("%s is coded as needed with no leftover", (text, reason) => {
    const item: any = parseSig(text).items[0];
    expect(item.longText).toMatch(/as needed/);
    expect(item.fhir.asNeededFor?.[0]?.text).toBe(reason);
    expect(item.meta.canonical.clauses.flatMap((c: any) => c.leftovers ?? [])).toEqual([]);
    if (/twice|2 ครั้ง/.test(text)) {
      expect(item.fhir.timing.repeat.frequency).toBe(2);
      expect(item.fhir.timing.repeat.period).toBe(1);
    }
  });
});
