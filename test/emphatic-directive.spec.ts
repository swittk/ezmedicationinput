import { expect, it } from "vitest";
import { FhirPeriodUnit } from "../src/types";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig } from "../src/index";

function readings(source: string) {
  const parsed = parseSig(source, { locale: "en" });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(input => {
    const value = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(value);
    const members = course.stages.flatMap(stage => stage.administrations);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    return { value, members, actions, th: formatSig(value, "long", { locale: "th", realizationMode: "normalized" }) };
  });
}

it.each(["Do not ever", "Don't ever", "Don’t ever", "Never ever", "Must not ever"])(
  "keeps the tablet quantity within the prohibition introduced by %s",
  prefix => {
    for (const { members, actions, th } of readings(prefix + " take 2 tablets")) {
      expect(members).toHaveLength(1);
      expect(members[0].amounts ?? []).toHaveLength(0);
      expect(members[0].method).toBeUndefined();
      expect(actions).toMatchObject([{
        polarity: "negate", predicate: { lemma: "take" },
        args: [{ role: "amount", quantity: { value: 2, unit: "tab" } }]
      }]);
      if (prefix === "Must not ever") expect(actions[0].modality).toBe("must");
      expect(th).toContain("ห้ามรับประทาน 2 เม็ด");
    }
  }
);

it("prohibits use with water and leaves the separate rinse affirmative", () => {
  for (const { actions } of readings("Do not ever use with water; rinse with saline")) {
    expect(actions).toMatchObject([
      { predicate: { lemma: "use" }, polarity: "negate", args: [{ relation: "with", text: "water" }] },
      { predicate: { lemma: "rinse" }, args: [{ relation: "with", text: "saline" }] }
    ]);
    expect(actions[1].polarity).not.toBe("negate");
  }
});

it("keeps both coordinated warnings under their shared negative head", () => {
  for (const { actions } of readings("Do not ever mix with water or swallow")) {
    expect(actions).toMatchObject([
      { predicate: { lemma: "mix" }, polarity: "negate", args: [{ relation: "with", text: "water" }] },
      { predicate: { lemma: "swallow" }, polarity: "negate" }
    ]);
  }
});

it("retains the positive daily tablet and excludes the separate prohibition from supply", () => {
  for (const { value, actions } of readings("Use 1 tablet daily; do not ever take with water")) {
    expect(actions).toMatchObject([{
      predicate: { lemma: "take" }, polarity: "negate", args: [{ relation: "with", text: "water" }]
    }]);
    expect(calculateTotalUnits({
      dosage: value, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day
    })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
