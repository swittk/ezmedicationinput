import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

it("keeps the selected substance and each action’s own frequency", () => {
  for (const [source, cadence, totalUnits] of [
    ["Rinse mouth with water twice daily and take 5 mL once daily", "BID", 35],
    ["Rinse mouth with water once daily and take 5 mL twice daily", "QD", 70],
    ["บ้วนปากด้วยน้ำวันละสองครั้งและรับประทาน 5 มิลลิลิตรวันละครั้ง", "BID", 35]
  ] as const) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "rinse_mouth" },
        args: [{ role: "substance", normalized: "water", relation: "with" }, { role: "time", normalized: cadence }]
      });
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits, unit: "mL", quantityKind: "scheduled" });
    }
  }
});

it("keeps the governed meal distinct from the independent frequency on the same action", () => {
  for (const input of views(parseSig("Rinse mouth after breakfast twice daily and take 5 mL once daily"))) {
    const action = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action?.args).toMatchObject([
      { role: "time", relation: "after", normalized: "CM" }, { role: "time", normalized: "BID" }
    ]);
    expect(action?.args[1].relation).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/^Rinse mouth (?:twice daily after breakfast|after breakfast twice daily) and take 5 mL orally once daily\.$/);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("retains the complete dependent activity beyond the local recurrence", () => {
  const result = parseSig("Rinse mouth with water twice daily after using inhaler and take 5 mL once daily");
  for (const input of views(result)) {
    const first = importCanonicalCourse(input).stages[0].administrations[0];
    expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "substance", normalized: "water" }, { role: "time", normalized: "BID" },
      { role: "activity", relation: "after", text: "using inhaler" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("distinguishes the measured preparation vehicle from a tablet and keeps the guard", () => {
  const result = parseSig("If dizzy, mix with 30 mL water twice daily and take 1 tablet once daily");
  for (const input of views(result)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.asNeeded).toBe(true);
    expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "mix" },
      args: [{ role: "substance", normalized: "water", quantity: { value: 30, unit: "mL" } }, { role: "time", normalized: "BID" }]
    });
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "maximum" });
  }
});

it("keeps a selected treatment site for both actions without sharing their cadence", () => {
  for (const input of views(parseSig("If dizzy, clean wound twice daily and apply 1 g daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.target?.text).toBe("wound");
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "site", normalized: "wound" }, { role: "time", normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "g", quantityKind: "maximum" });
  }
});

it("keeps a selected removal interval off the tablet schedule", () => {
  for (const input of views(parseSig("Remove the patch after 12 hours twice daily and take 1 tablet daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", normalized: "patch" },
      { role: "duration", relation: "after", quantity: { value: 12, unit: "h" } },
      { role: "time", normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("does not fill an absent medication frequency from a procedure with its own complement", () => {
  for (const input of views(parseSig("Rinse mouth with water twice daily and take 5 mL"))) {
    expect(() => calculateTotalUnits({ ...week, dosage: input }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["บ้วนปากหลังอาหารเช้าวันละ 2 ครั้งและรับประทาน 5 มิลลิลิตรวันละครั้ง", "after", "CM", "BID", 1],
  ["Rinse mouth before dinner once daily and take 5 mL twice daily.", "before", "CV", "QD", 2],
] as const)("keeps the local meal and cadence separate from the measured conjunct: %s", (source, relation, meal, cadence, times) => {
  const expected = [];
  for (let day = 4; day < 11; day++) {
    const date = `2027-01-${String(day).padStart(2, "0")}`;
    expected.push(`${date}T08:00:00+00:00`);
    if (times === 2) expected.push(`${date}T20:00:00+00:00`);
  }
  for (const projection of views(parseSig(source))) {
    const input = JSON.parse(JSON.stringify(projection)) as typeof projection;
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const rinse = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "rinse_mouth");
    expect(rinse).toMatchObject([{ args: [{ role: "time", relation, normalized: meal }, { role: "time", normalized: cadence }] }]);
    expect(rinse[0].args[1].relation).toBeUndefined();
    expect(rows.flatMap(row => row.amounts ?? [])).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
    expect(nextDueDoses(input, { ...week, limit: expected.length })).toEqual(expected);
    expect(calculateTotalUnits({ ...week, dosage: input, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 35 * times, unit: "mL", quantityKind: "scheduled" });
  }
});

const device: ParseOptions = { instructionConceptMap: {
  "Luma device": { code: "luma-device", role: AdviceArgumentRole.Object, display: "Luma device" }
} };

it.each([
  ["the inhaler", "334980009", undefined],
  ["Luma device", "luma-device", device]
] as const)("keeps the original product inside the cadenced Activity: %s", (product, code, options) => {
  const text = `Rinse mouth with water twice daily after using ${product} and take 5 mL once daily.`;
  const parsed = parseSig(text, options);
  const r6 = structuredClone(parsed.fhirNext);
  for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    const rinses = actions.filter(action => action.predicate.lemma === "rinse_mouth");
    expect(rinses).toMatchObject([{ args: [
      { role: "substance", relation: "with", normalized: "water" },
      { role: "time", normalized: "BID" },
      { role: "activity", relation: "after", text: `using ${product}` }
    ] }]);
    const activity = rinses[0].args[2];
    expect(activity.components?.find(component => component.role === "qualifier"))
      .toMatchObject({ coding: { code } });
    const due = nextDueDosesDetailed(input, { ...week, limit: 7 });
    expect(due.map(dose => [dose.time.slice(11, 16), dose.administration.amounts?.[0]?.quantity?.value]))
      .toEqual(Array.from({ length: 7 }, () => ["08:00", 5]));
    expect(calculateTotalUnits({ ...week, dosage: input, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 35, unit: "mL", quantityKind: "scheduled" });
  }
});

it("retains an authored Thai removal interval and cadence without dosing the patch", () => {
  const parsed = parseSig("เอาแผ่นแปะออกหลัง 12 ชั่วโมง วันละ 2 ครั้ง และรับประทาน 1 เม็ดวันละครั้ง");
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view)) as typeof view;
    const owners = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const actions = owners.flatMap(administration => administration.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "remove" }),
      args: expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Object, conceptId: "patch" }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, relation: AdviceRelation.After,
          quantity: { value: 12, unit: "h" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "BID" })
      ])
    }));
    expect(owners.flatMap(administration => administration.amounts ?? []).map(amount => amount.quantity))
      .toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
    expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, durationUnit: FhirPeriodUnit.Day, dosage: input }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("does not commit a tablet dose through an unresolved alternative to removal", () => {
  const parsed = parseSig("Remove the patch after 12 hours twice daily or take 1 tablet daily.");
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view)) as typeof view;
    expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual([]);
  }
});
