import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const timing = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

const query = { ...timing, frequencyDefaults: {
  byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
  byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
} };
const week = { durationUnit: "d" as const, durationValue: 7 };
const daily = ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];
const pressure = { predicate: { lemma: "press" }, args: [
  { role: "object", coding: { code: "733005001" } },
  { role: "site", coding: { code: "181469002" } },
  { role: "duration", quantity: { value: 10, unit: "s" } },
  { role: "time", coding: { code: "BID" } }
] };

it("assigns one complete recurrence to the measured pressure technique in both languages", () => {
  for (const source of [
    "Press patch on skin 10 seconds twice daily.", "กดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง"
  ]) for (const input of views(parseSig(source))) {
    const [procedure] = importCanonicalCourse(input).stages[0].administrations;
    expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([pressure]);
    expect(procedure.schedule).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toThrow(expect.objectContaining({ code: "missing-dose" }));
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(/^กดแผ่นแปะบนผิวหนัง 10 วินาทีวันละ( 2 ครั้ง|สองครั้ง)\.$/);
  }
});

it("preserves each independent daily tablet beside a twice daily pressure technique", () => {
  for (const source of [
    "Press patch on skin 10 seconds twice daily then take 1 tablet daily.",
    "Press patch on skin 10 seconds twice daily and take 1 tablet daily.",
    "Take 1 tablet daily then press patch on skin 10 seconds twice daily.",
    "กดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง แล้วรับประทานครั้งละ 1 เม็ด วันละครั้ง"
  ]) for (const input of views(parseSig(source))) {
    const original = structuredClone(input);
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.syntax?.instructionGraph?.actions?.[0]).toMatchObject(pressure);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
    expect(input).toEqual(original);
  }
});

it("keeps both the period and the frequency off an untimed tablet", () => {
  for (const input of views(parseSig("Press patch on skin 10 seconds twice daily then take 1 tablet."))) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.syntax?.instructionGraph?.actions?.[0]).toMatchObject(pressure);
    expect(member.schedule).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("requires a choice of technique or tablet and keeps the explicit condition on its procedure", () => {
  const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
  for (const [source, index, guarded] of [
    ["Press patch on skin 10 seconds twice daily or take 1 tablet daily.", 0, false],
    ["Take 1 tablet daily or press patch on skin 10 seconds twice daily.", 1, false],
    ["If dizzy, press patch on skin 10 seconds twice daily or take 1 tablet daily.", 0, true]
  ] as const) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    const graph = members[index].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([pressure]);
    if (guarded) expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    const procedure = members[index].choice!, medication = members[1 - index].choice!;
    expect(procedure.groupId).toBe(medication.groupId);
    expect(procedure.branchId).not.toBe(medication.branchId);
    expect(() => nextDueDoses(input, query)).toThrow(unresolved);
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week })).toThrow(unresolved);
    const select = (branch: typeof procedure) => ({
      ...query, alternativeChoices: { [branch.groupId]: branch.branchId }
    });
    expect(nextDueDoses(input, select(procedure))).toEqual([]);
    expect(nextDueDoses(input, select(medication))).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...select(medication), ...week }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("retains both prohibited actions when the negative head governs the disjunction", () => {
  for (const input of views(parseSig("Do not press patch on skin 10 seconds twice daily or take 1 tablet daily."))) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([
      { predicate: { lemma: "press" }, polarity: "negate" },
      { predicate: { lemma: "take" }, polarity: "negate" }
    ]);
  }
});

it.each([
  ["procedure first", "กดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง หรือกิน 1 เม็ด วันละครั้ง", false],
  ["tablet first", "กิน 1 เม็ด วันละครั้ง หรือกดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง", false],
  ["local clinical guard", "ถ้าเวียนศีรษะ, กดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง หรือกิน 1 เม็ด วันละครั้ง", true],
] as const)("keeps each authored Thai alternative and only the tablet executable: %s", (_label, source, guarded) => {
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const input = structuredClone(form);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    const care = members.find(member => member.syntax?.instructionGraph?.actions?.[0]?.predicate.lemma === "press")!;
    const medication = members.find(member => member.amounts?.[0].quantity?.unit === "tab")!;
    expect(care.amounts?.length ?? 0).toBe(0);
    expect(care.schedule).toBeUndefined();
    expect(care.syntax?.instructionGraph?.actions).toMatchObject([pressure]);
    expect(care.syntax?.instructionGraph?.relations?.filter(relation => relation.kind === "if")?.length ?? 0)
      .toBe(guarded ? 1 : 0);
    expect(medication.predicate).toBeUndefined();
    expect(medication.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(care.choice?.groupId).toBe(medication.choice?.groupId);
    expect(care.choice?.branchId).not.toBe(medication.choice?.branchId);
    expect(() => nextDueDoses(input, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const evaluateCondition of [() => false, () => true]) {
      const select = (member: typeof care) => ({
        ...query, evaluateCondition, alternativeChoices: { [member.choice!.groupId]: member.choice!.branchId }
      });
      expect(nextDueDoses(input, select(care))).toEqual([]);
      expect(nextDueDoses(input, select(medication))).toEqual(daily);
      expect(calculateTotalUnits({ dosage: input, ...select(medication), ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});
