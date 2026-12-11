import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const first = ["2027-01-01T00:00:00+00:00"];
const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { tail: "may repeat if needed after 6 hours" },
  { tail: "repeat if needed in 30 minutes", minutes: true },
  { tail: "repeat 1 tablet if pain persists after 6 hours", amount: 1, pain: true },
  { tail: "may repeat 2 tablets if needed after 6 hours", amount: 2 },
  { tail: "repeat 1 tablet if needed after 6 hours up to 3 doses", amount: 1, cap: 3 },
  { tail: "repeat the dose if needed after 6 hours up to 3 doses", cap: 3 },
  { tail: "may retake 2 tablets if needed after 6 hours", amount: 2, custom: true },
  { tail: "อาจกินซ้ำถ้าจำเป็นหลัง 6 ชั่วโมง", thai: true },
  { tail: "กินซ้ำ 1 เม็ด ถ้าปวด หลัง 6 ชั่วโมง", thai: true, pain: true, amount: 1 },
  { tail: "อาจกินซ้ำ 2 เม็ดเมื่อจำเป็น หลัง 6 ชั่วโมง", thai: true, when: true, amount: 2 }
])("binds the elapsed interval to $tail", ({ tail, minutes, amount, pain, cap, thai, custom, when }) => {
  const source = (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(m.delayMinutes).toBeUndefined();
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions).toHaveLength(1);
    const action = graph!.actions[0], relation = minutes ? "in" : "after";
    expect(action).toMatchObject({ predicate: { semanticClass: "repeat" }, relation });
    if (amount) expect(action.args[0]).toMatchObject({ role: "amount", quantity: { value: amount, unit: "tab" } });
    expect(action.args.find(a => a.role === "duration")).toMatchObject({
      relation, quantity: minutes ? { value: 30, unit: "min" } : { value: 6, unit: "h" }
    });
    const condition = graph?.relations?.find(r => r.kind === (when ? "when" : "if"));
    expect(condition).toMatchObject({ toActionIndex: 0, condition: pain
      ? { coding: { code: "22253000" } } : { conceptId: "needed" } });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain(minutes ? "in 30 minutes" : "after 6 hours");
    expect(th).toContain(minutes ? "ในอีก 30 นาที" : "หลัง 6 ชั่วโมง");
    expect(en).toContain(pain ? thai ? "if painful" : "if pain persists" : when ? "when needed" : "if needed");
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it.each(["repeat blood test", "do not repeat", "do not take another tablet"])(
  "keeps the time on %s without delaying or adding a dose", action => {
    for (const view of views("Take 1 tablet now, " + action + " if needed after 6 hours")) {
      const m = importCanonicalCourse(view).stages[0].administrations[0];
      expect(m.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: "duration", relation: "after", quantity: expect.objectContaining({ value: 6, unit: "h" })
      }));
      expect(m.delayMinutes).toBeUndefined();
      expect(nextDueDoses(view, query)).toEqual(first);
      expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
    }
  }
);

it("keeps a later planned stage separate from the guarded repeat", () => {
  for (const view of views("Take 1 tablet now, repeat 1 tablet if needed in 6 hours then take 1 capsule daily")) {
    const { stages } = importCanonicalCourse(view);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const initial = stages[0].administrations[0], later = stages[1].administrations[0];
    expect(initial.unresolvedFollowUpDose).toBe(true);
    expect(initial.delayMinutes).toBeUndefined();
    expect(initial.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
      role: "duration", relation: "in", quantity: { value: 6, unit: "h" }
    });
    expect(later.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
    expect(later.delayMinutes).toBeUndefined();
    expect(later.asNeeded).not.toBe(true);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
