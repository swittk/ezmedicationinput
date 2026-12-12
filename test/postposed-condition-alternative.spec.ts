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
  { tail: "may repeat if needed after 6 hours or call the clinic" },
  { tail: "repeat 1 tablet after 6 hours if needed or call the clinic" },
  { tail: "may repeat if pain persists every 6 hours or call the clinic", pain: true },
  { tail: "may repeat if needed after 6 hours or repeat in 4 hours", second: true },
  { tail: "may retake 2 tablets if needed after 6 hours or call the clinic", custom: true },
  { tail: "อาจกินซ้ำถ้าจำเป็นหลัง 6 ชั่วโมง หรือโทรหาแพทย์", thai: true }
])("preserves both selected endpoints across the postposed predicate in $tail", ({ tail, thai, custom, pain, second }) => {
  const source = (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const graph = m.syntax?.instructionGraph;
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0 });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split(" or ")).toHaveLength(2);
    expect(th.split("หรือ")).toHaveLength(2);
    expect(en).toContain((pain ? "if pain persists" : "if needed") + (second ? " or repeat" : " or call"));
    expect(th).toContain((pain ? "ถ้ายังปวด" : "ถ้าจำเป็น") + (second ? " หรือ ทำซ้ำ" : " หรือ โทร"));
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("preserves conjunction when the call is an additional instruction", () => {
  for (const view of views("Take 1 tablet now, may repeat if needed after 6 hours and call the clinic")) {
    const graph = importCanonicalCourse(view).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "conjunction" }));
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).not.toContain(" or ");
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("หรือ");
  }
});

it.each([
  { tail: "repeat if pain persists every 6 hours or call the clinic" },
  { tail: "repeat the dose if pain persists every 6 hours or call the clinic" },
  { tail: "repeat 1 tablet if pain persists every 6 hours or call the clinic", amount: true },
  { tail: "repeat 1 tablet every 6 hours if needed or repeat in 4 hours", amount: true, needed: true },
  { tail: "repeat 1 tablet every 6 hours if needed and call the clinic", amount: true, needed: true, both: true },
  { tail: "กินซ้ำ 1 เม็ด ถ้าปวด ทุก 6 ชั่วโมง หรือโทรหาแพทย์", amount: true, thai: true }
])("keeps the cadence before another action on its own repeat in $tail", ({ tail, amount, needed, both, thai }) => {
  for (const view of views((thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail)) {
    const course = importCanonicalCourse(view);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const m = course.stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions).toHaveLength(2);
    const firstAction = graph!.actions[0];
    expect(firstAction.predicate.semanticClass).toBe("repeat");
    if (amount) expect(firstAction.args[0]).toMatchObject({ role: "amount", quantity: { value: 1, unit: "tab" } });
    expect(firstAction.args.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: needed ? { conceptId: "needed" } : { coding: { code: "22253000" } }
    });
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: both ? "conjunction" : "disjunction",
      actionEndpoints: expect.objectContaining({ leftActionIndex: 0, rightActionIndex: 1 })
    }));
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split(" or ")).toHaveLength(both ? 1 : 2);
    expect(th.split("หรือ")).toHaveLength(both ? 1 : 2);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the time of a lab procedure off the preceding immediate prescription", () => {
  for (const view of views("Take 1 tablet now, repeat blood test if pain persists every 6 hours or call the clinic")) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "blood test" }, { role: "time", coding: { code: "Q6H" } }
    ]);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  { tail: "repeat 1 tablet after 6 hours if needed or repeat in 4 hours" },
  { tail: "repeat 2 tablets after 30 minutes if pain persists or repeat in 4 hours", pain: true },
  { tail: "repeat 1 tablet after 6 hours if needed or repeat after 2 hours", after: 2 },
  { tail: "repeat 1 tablet after 6 hours if needed and repeat in 3 hours", both: true },
  { tail: "กินซ้ำ 1 เม็ดหลัง 6 ชั่วโมงถ้าจำเป็น หรือกินซ้ำหลัง 4 ชั่วโมง", thai: true },
  { tail: "กินซ้ำ 2 เม็ดหลัง 30 นาทีถ้าปวด หรือกินซ้ำหลัง 4 ชั่วโมง", thai: true, pain: true }
])("keeps both measured intervals on their selected actions in $tail", ({ tail, thai, pain, after, both }) => {
  for (const view of views((thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail)) {
    const course = importCanonicalCourse(view);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const m = course.stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(m.asNeeded).not.toBe(true);
    expect(graph?.relations?.some(edge => edge.kind === "after")).toBe(false);
    expect(graph?.relations?.find(edge => edge.kind === "if")).toMatchObject({ toActionIndex: 0 });
    expect(graph?.actions).toHaveLength(2);
    expect(graph!.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: pain ? 2 : 1, unit: "tab" } },
      { role: "duration", relation: "after", quantity: pain ? { value: 30, unit: "min" } : { value: 6, unit: "h" } }
    ]);
    expect(graph!.actions[1].args).toMatchObject([
      { role: "duration", relation: thai || after ? "after" : "in", quantity: { value: after ?? (both ? 3 : 4), unit: "h" } }
    ]);
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: both ? "conjunction" : "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.startsWith("Take 1 tablet")).toBe(true);
    expect(en.split(" or ")).toHaveLength(both ? 1 : 2);
    expect(th.split("หรือ")).toHaveLength(both ? 1 : 2);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
