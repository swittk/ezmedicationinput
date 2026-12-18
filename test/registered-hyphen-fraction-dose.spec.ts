import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

function checkAmount(source: string, value: number, unit: string) {
  for (const dosage of views(source)) {
    const saved = structuredClone(dosage);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value, unit } }]);
    expect(formatSig(dosage, "long", { realizationMode: "normalized" })).toContain(String(value));
    expect(dosage).toStrictEqual(saved);
  }
}

describe("registered hyphenated fractions own a partitive dose", () => {
  it.each([
    ["one-half of a tablet BID", 0.5, "tab"],
    ["one-quarter of a tablet BID", 0.25, "tab"],
    ["one-third of a tablet daily", 1 / 3, "tab"],
    ["two-thirds of a tablet BID", 2 / 3, "tab"],
    ["one-half of a capsule daily", 0.5, "cap"]
  ])("reads %s as a valued dose", (tail, value, unit) => {
    checkAmount("Take " + tail, value, unit);
  });

  it("keeps cadence and clock slots with a partitive fraction", () => {
    for (const dosage of views("Take one-half of a tablet BID")) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
    }
  });

  it("matches the spaced fraction words and the bare hyphenated form", () => {
    checkAmount("Take half of a tablet BID", 0.5, "tab");
    checkAmount("Take one quarter of a tablet BID", 0.25, "tab");
    checkAmount("Take one-half tablet BID", 0.5, "tab");
  });

  it("preserves the authored spelling in source evidence", () => {
    const parsed = parseSig("Take one-half of a tablet BID");
    expect(JSON.stringify(parsed)).toContain("one-half of a tablet");
    expect(parsed.leftoverText ?? "").not.toContain("one-half");
  });

  it("does not turn a non-dose expression into a fabricated amount", () => {
    const rows = importCanonicalCourse(views("Take one-half raw egg daily")[0]).stages
      .flatMap(stage => stage.administrations);
    expect(rows[0]?.amounts?.[0]?.quantity?.value).not.toBe(0.5);
  });
});
