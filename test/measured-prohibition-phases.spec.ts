import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function checkLaterDose(source: string, verbs: string[]) {
  const p = parseSig(source);
  const timing = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
  };
  for (const dosage of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const before = structuredClone(dosage);
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const rows = stages.map(stage => stage.administrations[0]);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    const lengths = rows.map(row => row.schedule?.recurrence?.courseLength);
    if (dosage === p.meta.canonical.course) {
      expect(lengths).toMatchObject([{ value: 3, unit: "d" }, { value: 4, unit: "d" }]);
    } else {
      expect(lengths).toMatchObject([3, 4].map(value => ({
        value, unit: "days", system: "http://unitsofmeasure.org", code: "d"
      })));
    }
    const warnings = rows.map(row => (row.syntax?.instructionGraph?.actions ?? [])
      .filter(a => a.polarity === "negate"));
    expect(warnings.map(list => list.map(a => a.predicate.lemma))).toEqual([[], verbs]);
    expect(warnings[1][verbs.length - 1].args[0]).toMatchObject({
      role: "amount", quantity: { value: 2, unit: "tab" }
    });
    expect(nextDueDoses(dosage, { ...timing, limit: 8 })).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map(day => `2027-01-0${day}T08:00:00+00:00`));
    expect(calculateTotalUnits({ dosage, ...timing, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 11, unit: "tab", quantityKind: "scheduled" });
    expect(dosage).toEqual(before);
  }
}

it("keeps the measured warning off the earlier one-tablet phase", () => {
  checkLaterDose("Take 1 tablet daily for 3 days then take 2 tablets daily for 4 days; do not crush 2 tablets", ["crush"]);
});

it("keeps the Thai prohibition on the two-tablet phase", () => {
  checkLaterDose("รับประทาน 1 เม็ด วันละครั้ง 3 วัน จากนั้นรับประทาน 2 เม็ด วันละครั้ง 4 วัน; ห้ามบด 2 เม็ด", ["crush"]);
});

it("keeps both shared negative predicates on the later phase", () => {
  checkLaterDose("Take 1 tablet daily for 3 days then take 2 tablets daily for 4 days; do not crush or chew 2 tablets", ["crush", "chew"]);
});

it.each([
  ["XYZ. Do not take 1 tablet, then take 2 tablets at 10 pm.", "XYZ"],
  ["At 8 am. Do not take 1 tablet, then take 2 tablets at 10 pm.", "8 am"],
  ["XYZ. ห้ามรับประทาน 1 เม็ด จากนั้นรับประทาน 2 เม็ดเวลา 22:00", "XYZ"]
])("keeps an independently authored prohibition and following dose after retained text: %s", (source, leftover) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toContain(leftover);
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const warnings = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).filter(a => a.polarity === "negate");
    expect(warnings).toHaveLength(1);
    expect(warnings[0].predicate.lemma).toBe("take");
    expect(warnings[0].args.find(a => a.role === "amount")?.quantity?.value).toBe(1);
    expect(warnings[0].args.some(a => a.role === "time")).toBe(false);
    expect(rows.flatMap(r => r.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 }))
      .toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
  }
});

it.each([
  ["If dizzy, do not take 1 tablet, then take 2 tablets at 10 pm.", "dizzy", 1, undefined],
  ["Do not take 1 tablet if dizzy, then take 2 tablets at 10 pm.", "dizzy", 1, undefined],
  ["If dizzy, do not take 2 tablets, then take 2 tablets at 10 pm.", "dizzy", 2, undefined],
  ["ถ้าเวียนศีรษะ ห้ามรับประทาน 1 เม็ด จากนั้นรับประทาน 2 เม็ดเวลา 22:00", "เวียนศีรษะ", 1, undefined],
  ["If dizzy, do not take 1 tablet at 8 am, then take 2 tablets at 10 pm.", "dizzy", 1, "08:00:00"]
] as const)("keeps the selected condition, its measured warning, and the following independent dose: %s",
  (source, condition, held, time) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(value));
      const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      const guards = rows.flatMap(r => r.syntax?.instructionGraph?.relations ?? []);
      expect(guards).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0,
        condition: expect.objectContaining({ text: condition }) }));
      const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "take" } });
      expect(actions[0].args.find(a => a.role === "amount")?.quantity?.value).toBe(held);
      expect(actions[0].args.find(a => a.role === "time")?.normalized).toBe(time);
      expect(rows.flatMap(r => r.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
      const from = "2027-01-04T00:00:00Z";
      for (const dizzy of [true, false]) {
        const due = nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: "d", limit: 2,
          evaluateCondition: predicate => evaluateMedicationCondition(predicate, { dizzy }) });
        expect(due).toEqual(dizzy && held === 2 ? [] : ["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
      }
    }
});
it("does not release a measured warning from its actual fronted condition", () => {
  const parsed = parseSig("If dizzy, do not take 1 tablet, then take 2 tablets at 10 pm.");
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations);
    const guards = rows.flatMap(r => r.syntax?.instructionGraph?.relations ?? []);
    expect(guards).toContainEqual(expect.objectContaining({ kind: "if", condition: expect.objectContaining({ text: "dizzy" }) }));
  }
});
