import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z", timeZone: "UTC", limit: 5 };
function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("guarded repeat amount", () => {
  it.each([
    ["Take 1 tab now then repeat 1 tab after 2 hours if migraine persists", 1, "1 tab", undefined],
    ["Take 1 tab now then repeat 2 tablets after 2 hours if migraine persists", 2, "2 tablets", undefined],
    ["กิน 1 เม็ดทันที แล้วกินซ้ำ 1 เม็ดหลัง 2 ชั่วโมงถ้ายังปวดไมเกรน", 1, "1 เม็ด", undefined],
    ["Take 1 tablet now then repeat 2 tablets after 2 hours only if pain persists", 2, "2 tablets", undefined],
    ["Take 1 tablet now then repeat 2 tablets after 2 hours, if needed", 2, "2 tablets", undefined],
    ["Take 1 tablet now. Repeat 1 tab after 2 hours if needed", 1, "1 tab", undefined],
    ["Take 1 tablet now then repeat 1 tablet after 2 hours if headache persists, up to 2 doses.", 1, "1 tablet", 2],
    ["Take 1 tablet now then repeat 1 tablet after 2 hours if needed up to 2 times", 1, "1 tablet", 2]
  ] as const)("keeps the elapsed action under its own predicate in %s", (source, value, text, cap) => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      expect(member.schedule?.recurrence?.countMax).toBe(cap);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      const repeat = graph!.actions[0];
      expect(repeat).toMatchObject({ predicate: { semanticClass: "repeat" }, relation: "after" });
      const amount = repeat.args.find(arg => arg.role === "amount");
      expect(amount?.quantity).toMatchObject({ value, unit: "tab" });
      expect(source.slice(amount!.span!.start, amount!.span!.end)).toBe(text);
      expect(repeat.args.find(arg => arg.role === "duration")?.quantity).toMatchObject({ value: 2, unit: "h" });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required",
          message: expect.stringContaining("relative follow-up dose") }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/after 2 hours/gi)).toHaveLength(1);
      expect(th.match(/หลัง 2 ชั่วโมง/g)).toHaveLength(1);
      expect(th).not.toMatch(/persists|needed|tablet/i);
    }
  });

  it("keeps a fractional quantity and a different delay on the dependent action", () => {
    for (const input of views("Take 1 tablet now then repeat half a tablet after 90 minutes if needed")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const action = member.syntax?.instructionGraph?.actions[0];
      expect(action?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 0.5, unit: "tab" }) }),
        expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 90, unit: "min" }) })
      ]));
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
    }
  });

  it("respects a provider's Repeat valence and preserves an unknown predicate", () => {
    const source = "Take 1 tablet now then retake 2 tablets after 2 hours if Zorbix flares";
    const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration" as const };
    const result = parseSig(source, { instructionActionMap: { retake: provider } });
    const member = result.meta.canonical.course!.stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "retry" },
      args: expect.arrayContaining([expect.objectContaining({ role: "amount",
        quantity: expect.objectContaining({ value: 2, unit: "tab" }) })]) });
    const guard = member.syntax?.instructionGraph?.relations?.find(r => r.kind === "if");
    expect(guard?.condition?.text).toBe("Zorbix flares");
    const condition = guard?.condition;
    expect(condition && "coding" in condition ? condition.coding : undefined).toBeUndefined();
    expect(member.unresolvedFollowUpDose).toBe(true);
    const disabled = parseSig(source, { instructionActionMap: { retake: { ...provider, acceptsAmount: false } } });
    let action;
    for (const clause of disabled.meta.canonical.clauses) {
      action = clause.instructionGraph?.actions.find(a => a.predicate.lemma === "retry");
      if (action) break;
    }
    expect(action?.args).toContainEqual(expect.objectContaining({ role: "object", text: "2 tablets" }));
    expect(action?.args.some(a => a.role === "amount")).toBe(false);
  });

  it("preserves both scheduled quantities for an unconditional interval", () => {
    for (const input of views("Take 1 tablet now then repeat 2 tablets after 2 hours")) {
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00", "2026-10-21T03:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  });
});

it.each([
  ["Take 1 tablet now then repeat 2 tablets after 2 hours, when dizzy", "when", "after"],
  ["Take 1 tablet now, repeat 2 tablets in 2 hours, if vomiting", "if", "in"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 2 ชั่วโมง, เมื่อปวด", "when", "after"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 2 ชั่วโมง, ถ้าอาเจียน", "if", "after"]
])("keeps the measured Repeat as the target of a separated predicate in %s", (source, kind, relation) => {
  for (const input of views(source)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const initial = stages[0].administrations[0];
    expect(initial.asNeeded).toBeFalsy();
    expect(initial.unresolvedFollowUpDose).toBe(true);
    const graph = initial.syntax!.instructionGraph!;
    expect(graph.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "duration", relation, quantity: { value: 2, unit: "h" } }
    ]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind, toActionIndex: 0 }));
    expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
