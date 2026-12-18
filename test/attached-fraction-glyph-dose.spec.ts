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

describe("a numeral with an attached fraction glyph owns the dose", () => {
  it.each([
    ["Take 1½ tablets BID", 1.5, "tab"],
    ["Take 2½ tablets daily", 2.5, "tab"],
    ["Take 1½ mL BID", 1.5, "mL"]
  ])("reads %s as a valued dose", (source, value, unit) => {
    checkAmount(source, value, unit);
  });

  it("keeps cadence and clock slots with the attached fraction", () => {
    for (const dosage of views("Take 1½ tablets BID")) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
    }
  });

  it("matches the bare glyph and separated mixed-number forms", () => {
    checkAmount("Take ½ tablet BID", 0.5, "tab");
    checkAmount("Take 2 1/2 tablets BID", 2.5, "tab");
  });

  it("preserves the authored spelling in source evidence", () => {
    const parsed = parseSig("Take 1½ tablets BID");
    expect(JSON.stringify(parsed)).toContain("1½");
    expect(parsed.leftoverText ?? "").not.toContain("1½");
  });

  it("does not treat a non-numeral prefix as an attached fraction", () => {
    const rows = importCanonicalCourse(views("Take x½ tablets BID")[0]).stages
      .flatMap(stage => stage.administrations);
    expect(rows[0]?.amounts?.[0]?.quantity?.value).not.toBe(1.5);
  });
});
