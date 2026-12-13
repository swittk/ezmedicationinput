import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

for (const phrase of ["PRN 30 minutes before exercise", "30 minutes before exercise PRN"]) {
  it.each(["repeat 2 tablets", "repeat the dose", "retake 2 tablets", "repeat 2 blood tests"])
  ("keeps the local indication and activity together on %s " + phrase, head => {
    const source = lead + head + " " + phrase;
    for (const dosage of views(source, head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0], args = row.syntax?.instructionGraph?.actions[0].args;
      expect(row.asNeeded).toBeFalsy();
      expect(args?.find(a => a.role === "manner")?.text).toBe("PRN");
      expect(args?.find(a => a.role === "duration")).toMatchObject({ relation: "before", quantity: { value: 30 } });
      expect(args?.find(a => a.role === "activity")?.conceptId).toBe("exercise");
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.split("30 minutes before exercise")).toHaveLength(2);
      expect(en.split("as needed")).toHaveLength(2);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head.endsWith("tests")) {
        expect(args?.[0]).toMatchObject({ role: "object", text: "2 blood tests" });
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      } else {
        expect(row.unresolvedFollowUpDose).toBe(true);
        expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
    }
  });

  it("preserves independently indicated provider doses with " + phrase, () => {
    const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
    for (const dosage of views(lead + "retake 2 tablets " + phrase, options)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[1].asNeeded).toBe(true);
    }
  });
}

it.each([lead + "repeat 2 tablets 6 hours before exercise if needed",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ก่อนออกกำลังกาย 30 นาที ถ้าจำเป็น"])
("keeps the final predicate on the measured Repeat in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBeFalsy();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions[0].args[0].role).toBe("amount");
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ conceptId: "needed" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it("keeps separate offset and course durations on the guarded Repeat", () => {
  for (const dosage of views(lead + "repeat 2 tablets if needed 30 minutes before exercise for 3 days")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ conceptId: "needed" });
    expect(graph?.actions[0].args.filter(a => a.role === "duration")).toMatchObject([
      { relation: "before", quantity: { value: 30, unit: "min" } },
      { relation: "for", quantity: { value: 3, unit: "d" } }
    ]);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("30 นาทีก่อนออกกำลังกาย เป็นเวลา 3 วันถ้าจำเป็น");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it("preserves a provider nominal containing the registered indication token", () => {
  const options = { instructionConceptMap: { "lab PRN": {
    role: AdviceArgumentRole.Object, code: "labprn", display: "LAB PRN"
  } } };
  for (const dosage of views(lead + "repeat lab PRN 30 minutes before exercise", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args[0].coding?.code).toBe("labprn");
  }
});

it.each([
  lead + "repeat 30 minutes before exercise PRN",
  lead + "repeat 30 minutes before exercise, PRN",
  lead + "repeat 30 minutes before exercise, for pain",
  lead + "repeat 6 hours after exercise PRN",
  lead + "repeat 2 tablets 30 minutes before exercise, PRN",
  lead + "repeat 2 tablets 6 hours after exercise, for pain",
  lead + "retake 2 tablets 30 minutes before exercise, for pain",
  lead + "repeat 2 blood tests 30 minutes before exercise, PRN",
  lead + "repeat 2 blood tests 30 minutes before exercise, for pain",
  "กิน 1 เม็ดทันที, กินซ้ำ 30 นาที ก่อนออกกำลังกาย PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด 30 นาที ก่อนออกกำลังกาย, PRN"
])("keeps the measured activity and trailing indication on one procedure in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  const after = source.includes("after"), relation = after ? "after" : "before";
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.asNeeded).toBeFalsy();
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.offset).toBeUndefined();
    const actions = a.syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(1);
    const args = actions[0].args;
    const tests = source.includes("blood tests"), measured = source.includes("2 tablets") || source.includes("2 เม็ด");
    expect(args).toHaveLength(measured || tests ? 4 : 3);
    if (measured) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    if (tests) expect(args[0]).toMatchObject({ role: "object", text: "2 blood tests" });
    expect(args.find(arg => arg.role === "duration")).toMatchObject({
      relation, quantity: after ? { value: 6, unit: "h" } : { value: 30, unit: "min" }
    });
    expect(args.find(arg => arg.role === "activity")).toMatchObject({ conceptId: "exercise", relation });
    expect(args.find(arg => arg.role === "manner")).toMatchObject({
      text: source.endsWith("PRN") ? "PRN" : "for pain", asNeeded: true
    });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (tests) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else {
      expect(a.unresolvedFollowUpDose).toBe(true);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});
