import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 8, durationValue: 4, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = options ? parseSig(source, options) : parseSig(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["repeat at most 3 times in 6 hours, ", "PRN"],
  ["repeat 2 tablets at most 3 times in 6 hours, ", "for pain"],
  ["repeat the dose at most 3 times in 6 hours for 2 days, ", "for pain"],
  ["repeat after 6 hours, ", "PRN"],
  ["repeat 2 tablets after 6 hours, ", "as needed"],
  ["repeat 2 tablets in 6 hours max 3 times a day, ", "for pain"],
  ["repeat every 6 hours, ", "as needed"],
  ["repeat 2 tablets every 6 hours, ", "PRN for pain"],
  ["repeat every 6 hours for 2 days, ", "for pain"],
  ["repeat 2 tablets every 6 hours for 2 days, ", "PRN"],
  ["repeat at 8 am ", "PRN"],
  ["repeat at 8 am, ", "PRN"],
  ["repeat 2 tablets at bedtime, ", "for pain"],
  ["repeat 2 blood tests every 6 hours, ", "as needed"],
  ["repeat 2 blood tests at most 3 times in 6 hours, ", "for pain"],
  ["retake 2 tablets after 6 hours, ", "as needed"]
])("lets the timed action in %s select its own %s", (body, indication) => {
  const source = "Take 1 tablet now, " + body + indication;
  const options: ParseOptions | undefined = body.startsWith("retake") ? { instructionActionMap: {
    retake: { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration", acceptsAmount: true, definesDose: true }
  } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.amounts?.[0].quantity?.value).toBe(1);
    expect(a.asNeeded).toBeFalsy();
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
    const actions = a.syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.semanticClass).toBe("repeat");
    const args = actions[0].args;
    if (body.includes("2 tablets")) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    const manner = args.filter(arg => arg.role === "manner");
    expect(manner).toMatchObject([{ text: indication, asNeeded: true,
      span: { start: source.length - indication.length, end: source.length } }]);
    if (indication === "for pain") expect(manner[0].components?.[0].coding?.code).toBe("22253000");
    if (body.includes("after")) expect(args.find(arg => arg.relation === "after")).toMatchObject({ quantity: { value: 6, unit: "h" } });
    else expect(args.filter(arg => arg.role === "time")).toHaveLength(1);
    if (body.includes("for 2 days")) expect(args.find(arg => arg.relation === "for")).toMatchObject({ quantity: { value: 2, unit: "d" } });
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    if (body.includes("blood tests")) expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["เมื่อจำเป็น", "เมื่อปวด"])("retains the Thai conditional relation for %s", condition => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง, " + condition)) {
    const a = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(a.asNeeded).toBeFalsy();
    const g = a.syntax!.instructionGraph!;
    expect(g.actions[0].args).toMatchObject([{ role: "amount", quantity: { value: 2 } }, { role: "time", text: "ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง" }]);
    expect(g.relations?.find(r => r.kind === "when")?.toActionIndex).toBe(0);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["Take 1 tablet now, repeat 2 tablets 30 minutes before meals, PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด 30 นาที ก่อนอาหาร, PRN"])(
  "retains the complete measured point before the delimiter in %s", source => {
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const a = stages[0].administrations[0];
      expect(a.asNeeded).toBeFalsy();
      expect(a.schedule?.recurrence?.offset).toBeUndefined();
      expect(a.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "amount", quantity: { value: 2, unit: "tab" } },
        { role: "time", relation: "before", normalized: "C", quantity: { value: 30, unit: "min" } },
        { role: "manner", asNeeded: true }
      ]);
      expect(nextDueDoses(dosage, query)).toHaveLength(1);
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
