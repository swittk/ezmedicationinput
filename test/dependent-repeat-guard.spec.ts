import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z", timeZone: "UTC",
  limit: 5, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

const start = "2026-10-21T01:00:00+00:00";
const head = "Take 1 tablet now then ";

describe("dependent Repeat guard and cadence", () => {
  it.each([
    [head + "if needed repeat after 6 hours", "after", 6, undefined],
    [head + "if needed, repeat in 6 hours", "in", 6, undefined],
    [head + "if pain persists repeat after 6 hours up to 3 doses", "after", 6, 3],
    [head + "if needed repeat after 2 hours, up to 3 doses.", "after", 2, 3],
    ["กิน 1 เม็ดทันที แล้วถ้ายังปวดให้กินซ้ำหลัง 2 ชั่วโมง", "after", 2, undefined],
    ["กิน 1 เม็ดทันที แล้วถ้าจำเป็นกินซ้ำหลัง 2 ชั่วโมง", "after", 2, undefined]
  ] as const)("keeps the initial dose outside the following predicate in %s", (source, relation, value, cap) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax?.instructionGraph;
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.countMax).toBe(cap);
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
        args: [{ role: "duration", relation, quantity: { value, unit: "h" } }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/immediately.*if .*repeat/i);
      expect(th).toMatch(/ทันที.*ถ้า.*ทำซ้ำ/);
      if (cap) {
        expect(en).toContain("up to " + cap + " doses");
        expect(th).toContain("ไม่เกิน " + cap + " ครั้ง");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "if needed repeat every 6 hours", "if pain persists repeat every 6 hours",
    "repeat every 6 hours if needed", "may repeat every 6 hours", "can repeat every 6 hours",
    "if needed may repeat every 6 hours"
  ])("does not give the initial dose the cadence in %s", tail => {
    for (const input of views(head + tail)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
        args: [{ role: "time", coding: { code: "Q6H" } }] }]);
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/immediately.*repeat every 6 hours/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ทันที.*ทำซ้ำทุก 6 ชั่วโมง/);
    }
  });

  it.each(["may", "can", "should", "could", "might"])("keeps %s as modality on the elapsed follow-up", modal => {
    for (const input of views(head + modal + " repeat after 6 hours up to 3 doses")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.countMax).toBe(3);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ modality: modal,
        args: [{ role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }] }]);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each(["do not repeat every 6 hours", "may not repeat after 6 hours", "may cause nausea",
    "if needed repeat blood test after 6 hours", "if needed call clinic"])("does not count %s as medication", tail => {
    for (const input of views(head + tail)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).not.toBe(true);
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
    }
  });

  it("resolves the registered head and keeps the unknown predicate on that head", () => {
    for (const semanticClass of ["repeat", "test"]) {
      const options = { instructionActionMap: { retake: { code: "retry", display: "Retake",
        semanticClass, procedural: true, realizer: "relation-duration" as const } } };
      const source = head + "if Zorbix flares retake after 2 hours";
      const result = parseSig(source, options);
      const freshR6 = JSON.parse(JSON.stringify(result.fhirNext));
      for (const payload of [result.meta.canonical.course!, result.fhir, freshR6, toFhirR5Dosages(freshR6)]) {
        const input = JSON.parse(JSON.stringify(payload));
        const [m, ...extra] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(extra).toEqual([]);
        expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(m.asNeeded).not.toBe(true);
        const g = m.syntax?.instructionGraph;
        expect(g?.actions[0].predicate.lemma).toBe("retry");
        expect(g?.relations?.find(edge => edge.kind === "if")?.condition?.text).toBe("Zorbix flares");
        expect(!!m.unresolvedFollowUpDose).toBe(semanticClass === "repeat");
        for (const condition of [undefined, false, true]) {
          const scoped = condition === undefined ? query : { ...query, evaluateCondition: () => condition };
          expect(nextDueDoses(input, scoped)).toEqual([start]);
          if (semanticClass === "test") expect(calculateTotalUnits({ ...scoped, dosage: input }).totalUnits).toBe(1);
          else expect(() => calculateTotalUnits({ ...scoped, dosage: input }))
            .toThrowError(expect.objectContaining({ code: "timing-required" }));
        }
      }
    }
  });
});

it.each([
  { source: "1 tablet now may repeat 2 tablets after 6 hours", modal: "may", amount: 2 },
  { source: "1 tablet now, may repeat 2 tablets after 6 hours up to 3 doses", modal: "may", amount: 2, cap: 3 },
  { source: "1 tablet now, may repeat 1 tablet in 6 hours if needed", modal: "may", amount: 1, guard: true, relation: "in" },
  { source: "Take 1 tablet now can repeat 2 tablets after 6 hours if pain persists", modal: "can", amount: 2, guard: true },
  { source: "Take 1 tablet now then should repeat 5 mL after 6 hours", modal: "should", amount: 5, unit: "mL" },
  { source: "1 tablet now may retake 2 tablets after 6 hours", modal: "may", amount: 2, custom: true },
  { source: "1 tablet now, may retake 2 tablets after 6 hours up to 3 doses", modal: "may", amount: 2, custom: true, cap: 3 },
  { source: "Take 1 tablet now then may retake 2 tablets after 6 hours up to 3 doses", modal: "may", amount: 2, custom: true, cap: 3 },
  { source: "1 เม็ดทันที, อาจกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมงถ้ายังปวด", modal: "may", amount: 2, guard: true },
  { source: "กิน 1 เม็ดทันที ควรทำซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", modal: "should", amount: 2 }
])("keeps the measured modal repeat dependent in $source", ({ source, modal, amount, unit, cap, custom, guard, relation }) => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };
  for (const input of views(source, custom ? { instructionActionMap: { retake } } : undefined)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.asNeeded).not.toBe(true);
    expect(member.unresolvedFollowUpDose).toBe(true);
    expect(member.schedule?.recurrence?.countMax).toBe(cap);
    const graph = member.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ modality: modal, args: [
      { role: "amount", quantity: { value: amount, unit: unit ?? "tab" } },
      { role: "duration", relation: relation ?? "after", quantity: { value: 6, unit: "h" } }
    ] }]);
    if (guard) expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    if (!source.includes("then")) expect(graph?.relations?.some(edge => edge.kind === "then")).not.toBe(true);
    expect(nextDueDoses(input, query)).toEqual([start]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(modal);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("6 ชั่วโมง");
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each(["may not repeat 2 tablets", "may repeat blood test", "may repeat 2 tests"])(
  "retains the immediate dose independently of %s", phrase => {
    for (const input of views("1 tablet now, " + phrase + " after 6 hours")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.unresolvedFollowUpDose).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions?.[0].args[0].role).toBe("object");
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
    }
  }
);

it.each([
  { source: "1 tablet now, may crush tablet", verb: "crush", modal: "may" },
  { source: "1 tablet now, cannot drive", verb: "drive", modal: "can", negative: true },
  { source: "1 tablet now, should not crush tablet", verb: "crush", modal: "should", negative: true },
  { source: "1 เม็ดทันที, อาจบดเม็ดยา", verb: "crush", modal: "may" },
  { source: "1 เม็ดทันที, ไม่ควรขับรถ", verb: "drive", modal: "should", negative: true },
  { source: "1 เม็ดทันที, ไม่ควรบดเม็ดยา", verb: "crush", modal: "should", negative: true }
])("retains an independent modal warning following a headless immediate dose in $source", ({ source, verb, modal, negative }) => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.unresolvedFollowUpDose).toBeUndefined();
    const graph = member.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: verb }, modality: modal }]);
    expect(graph?.actions?.[0].polarity).toBe(negative ? "negate" : undefined);
    expect(graph?.relations?.some(edge => edge.kind === "then")).not.toBe(true);
    expect(nextDueDoses(input, query)).toEqual([start]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
    if (negative && modal === "can") {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("cannot " + verb);
    }
  }
});

it("keeps a modal repeat dependent when a separate instruction follows it", () => {
  for (const input of views("1 tablet now, may repeat 2 tablets after 6 hours and call the clinic.")) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.instructionGraph?.actions).toMatchObject([
      { modality: "may", predicate: { semanticClass: "repeat" }, args: [
        { role: "amount", quantity: { value: 2, unit: "tab" } },
        { role: "duration", quantity: { value: 6, unit: "h" } }
      ] },
      { predicate: { lemma: "call" } }
    ]);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual([start]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["1 tablet", "5 mL", "dose"])("keeps a repeat of %s unresolved when the reader may call instead", object => {
  for (const input of views("1 tablet now, may repeat " + object + " after 6 hours or call the clinic")) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.instructionGraph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual([start]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

const cadenceProvider = {
  code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true
};

it.each([
  { source: "1 tablet now, may repeat 2 tablets every 6 hours" },
  { source: "1 tablet now may repeat 2 tablets every 6 hours" },
  { source: "Take 1 tablet now, may repeat 2 tablets every 6 hours or call the clinic", choice: true },
  { source: "Take 1 tablet now, may repeat 2 tablets every 6 hours if needed", guarded: true },
  { source: "1 tablet now, may repeat 2 tablets every 6 hours up to 3 doses", cap: 3 },
  { source: "1 tablet now, may retake 2 tablets every 6 hours", registered: true },
  { source: "1 tablet now may retake 2 tablets every 6 hours", registered: true },
  { source: "1 เม็ดทันที, อาจกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง" },
  { source: "กิน 1 เม็ดทันที, อาจกินซ้ำ 2 เม็ดทุก 6 ชั่วโมงถ้าจำเป็น", guarded: true }
])("binds the modal cadence only to the repeat in $source", ({ source, registered, cap, guarded, choice }) => {
  const options = registered ? { instructionActionMap: { retake: cadenceProvider } } : undefined;
  for (const input of views(source, options)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions[0]).toMatchObject({ modality: "may", args: [
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", coding: { code: "Q6H" } }
    ] });
    if (guarded) expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/every 6 hours/gi)).toHaveLength(1);
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    if (choice) {
      expect(en).toContain("or call");
      expect(th).toContain("หรือ");
    }
    expect(nextDueDoses(input, query)).toEqual([start]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each(["", " and call the clinic"])("keeps the modal cadence duration on the same action%s", tail => {
  for (const input of views("Take 1 tablet now, may repeat 2 tablets every 4 hours for 3 days" + tail)) {
    const course = importCanonicalCourse(input);
    const m = course.stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", coding: { code: "Q4H" } },
      { role: "duration", relation: "for", quantity: { value: 3, unit: "d" } }
    ]);
    expect(nextDueDoses(input, query)).toEqual([start]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  { object: "blood test", review: false },
  { object: "2 tests", review: false },
  { object: "Zorbix 2 tablets", review: true }
])("retains the literal object of a modal cadence in $object", ({ object, review }) => {
  for (const input of views("1 tablet now, may repeat " + object + " every 6 hours")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: object }, { role: "time", coding: { code: "Q6H" } }
    ]);
    expect(!!m.unresolvedFollowUpDose).toBe(review);
    expect(nextDueDoses(input, query)).toEqual([start]);
    const total = () => calculateTotalUnits({ dosage: input, ...query });
    if (review) expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it("keeps a registered modal cadence outside the regular breakfast schedule even with a limit", () => {
  const source = "Take 1 tablet after breakfast, may retake 2 tablets every 6 hours up to 3 doses";
  const options = { instructionActionMap: { retake: cadenceProvider } };
  const detached = (text: string, locale?: "en" | "th") => {
    const p = parseSig(text, { ...options, locale });
    expect(p.meta.leftoverText).toBeFalsy();
    return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
      .map(value => JSON.parse(JSON.stringify(value)));
  };
  const times = { ...query, eventClock: { CM: "08:00" } };
  const days = [21, 22, 23, 24, 25].map(day => `2026-10-${day}T08:00:00+00:00`);
  const verify = (input: ReturnType<typeof detached>[number]) => {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const standing = members[0];
    expect(standing.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(standing.schedule?.recurrence?.countMax).toBeUndefined();
    expect(standing.unresolvedFollowUpDose).toBe(true);
    expect(standing.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ semanticClass: "repeat" }), modality: "may",
      args: [expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 2, unit: "tab" }) }),
        expect.objectContaining({ role: "time", coding: expect.objectContaining({ code: "Q6H" }) }),
        expect.objectContaining({ role: "time", quantity: expect.objectContaining({ value: 3, comparator: "<=" }) })]
    }));
    expect(nextDueDoses(input, times)).toEqual(days);
    expect(() => calculateTotalUnits({ dosage: input, ...times }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  };
  for (const input of detached(source)) {
    verify(input);
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      for (const rebuilt of detached(label, locale)) verify(rebuilt);
    }
  }
});
