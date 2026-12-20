import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig } from "../src";

const twice = " twice daily";
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };

function first(source: string) {
  const parsed = parseSig(source);
  return { quantity: parsed.items[0].fhir.doseAndRate?.[0]?.doseQuantity,
    text: parsed.items[0].fhir.text ?? "" };
}

function check(source: string, strength: string, amount = 1, unit = "tab") {
  const parsed = parseSig(source);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const saved = structuredClone(dosage);
    const course = importCanonicalCourse(dosage);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: amount, unit } }]);
    const times = ["08", "20"].map(hour => "2027-01-01T" + hour + ":00:00+00:00");
    expect(nextDueDoses(dosage, query)).toEqual(times);
    expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4 * amount, unit });
    for (const locale of ["en", "th"]) for (const size of ["long", "short"] as const) {
      const label = formatSig(dosage, size, { locale, realizationMode: "normalized" });
      expect(label.split(strength)).toHaveLength(2);
    }
    expect(dosage).toStrictEqual(saved);
  }
}

describe("a registered presentation multiplier does not steal the product strength", () => {
  it.each([["x", "x"], ["×", "×"], ["*", "*"]])("keeps the tablet across a spaced %s", (name, sign) => {
    check(`Take 2 ${sign} 500 mg tablets` + twice, "500 mg", 2);
  });


  it("keeps the administered capsule count with a separate strength", () => {
    check("Give 2 x 250 mg capsules" + twice, "250 mg", 2, "cap");
  });

  it.each(["po BID", "po twice daily", "po BID cc"])("keeps dose and cadence with %s", tail => {
    const result = first("Take 2 x 500 mg tablets " + tail);
    expect(result.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(result.text).toContain("Product strength 500 mg");
    expect(result.text).toContain("twice daily");
  });

  it("keeps both counted strengths across a staged schema with an explicit second take", () => {
    const parsed = parseSig("Take 2 x 500 mg tablets daily then take 1 x 250 mg tablet daily");
    const rows = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "tab" }, { value: 1, unit: "tab" }
    ]);
  });

  it("does not invent a tablet dose for a bare count-times-cadence", () => {
    for (const [source, expected] of [["Take 5 x daily", "5 times daily"],
      ["q2h x7d", "every 2 hours for 7 days"]]) {
      const parsed = parseSig(source);
      const label = formatSig(parsed.fhir as never, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toContain(expected);
      expect(label).not.toContain("Product strength");
    }
  });
});
