import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
const immediate = ["2027-01-01T00:00:00+00:00"];

function views(source: string, options?: Parameters<typeof parseSig>[1]) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "1 tablet now, repeat 2 tablets after 6 hours, up to 3 doses", amount: 2, cap: 3 },
  { source: "1 tablet now then repeat 2 tablets after 6 hours up to 3 doses", amount: 2, cap: 3 },
  { source: "1 tablet now. Repeat 1 tablet after 6 hours max 3 doses", amount: 1, cap: 3 },
  { source: "กิน 1 เม็ดทันที. กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง ไม่เกิน 3 ครั้ง.", amount: 2, cap: 3 },
  { source: "1 tablet now repeat 2 tablets after 6 hours", amount: 2 },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", amount: 2 },
  { source: "1 เม็ดทันที กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", amount: 2 },
  { source: "1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง ไม่เกิน 3 ครั้ง", amount: 2, cap: 3 },
  { source: "ถ้าปวด กิน 1 เม็ดทันที กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง ไม่เกิน 3 ครั้ง", reason: "ปวด", amount: 2, cap: 3 },
  { source: "1 tablet now, repeat 2 tablets after 6 hours up to 3 times", amount: 2, cap: 3 },
  { source: "If pain take 1 tablet now repeat 1 tablet after 6 hours up to 3 doses", reason: "pain", amount: 1, cap: 3 },
  { source: "If pain take 1 tablet now then repeat 2 tablets in 6 hours up to 3 doses", reason: "pain", amount: 2, cap: 3 },
  { source: "If pain take 1 tablet now then repeat 2 tablets after 6 hours", reason: "pain", amount: 2 },
  { source: "Take 1 tablet now then repeat 2 tablets after 6 hours, up to 3 doses", amount: 2, cap: 3 },
  { source: "Take 1 tablet now, repeat 2 tablets after 6 hours", amount: 2 },
  { source: "ถ้าปวด กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", reason: "ปวด", amount: 2 },
  { source: "กิน 1 เม็ดทันทีเมื่อปวด แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", reason: "ปวด", amount: 2 },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง", amount: 2 }
])("keeps the elapsed repeat as a dependent dose in $source", ({ source, reason, amount, cap }) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "repeat" }, args: [
        { role: "amount", quantity: { value: amount, unit: "tab" } },
        { role: "duration", quantity: { value: 6, unit: "h" } }
      ] }
    ]);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/repeat/gi)).toHaveLength(1);
    expect(th.match(/ทำซ้ำ/g)).toHaveLength(1);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("preserves the first dose and a separate elapsed repeat under an authored daily limit", () => {
  const source = "Take 1 tablet now; Repeat 2 tablets after 6 hours maximum 3 doses per day.";
  for (const input of views(source)) {
    const [first, ...additional] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(additional).toEqual([]);
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(first.schedule?.recurrence?.occurrenceCap).toMatchObject({
      max: 3, period: 1, periodUnit: FhirPeriodUnit.Day
    });
    expect(first.schedule?.recurrence?.countMax).toBeUndefined();
    expect(first.syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { semanticClass: "repeat" }, args: [
        { role: "amount", quantity: { value: 2, unit: "tab" } },
        { role: "duration", quantity: { value: 6, unit: "h" } }
      ]
    }]);
    expect(first.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a period limit outside a repeat even with an explicit sequence", () => {
  const source = "If pain take 1 tablet now then repeat 2 tablets in 6 hours no more than 3 doses per day";
  for (const input of views(source)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 3, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it("keeps the second guard on the repeat across a sequence and comma", () => {
  const source = "If pain take 1 tablet now then if fever, repeat 2 tablets after 6 hours";
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const m = course.stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("pain");
    expect(m.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: "fever" })
    }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it("honors the configured Repeat's direct object valence", () => {
  const source = "If pain take 1 tablet now then retake 2 tablets after 6 hours";
  for (const acceptsAmount of [undefined, false]) {
    const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration" as const, acceptsAmount };
    for (const input of views(source, { instructionActionMap: { retake } })) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      const repeat = m.syntax?.instructionGraph?.actions[0];
      expect(repeat?.predicate.lemma).toBe("retry");
      expect(repeat?.args[0].role).toBe(acceptsAmount === false ? "object" : "amount");
      expect(nextDueDoses(input, query)).toEqual(immediate);
    }
  }
});

it("keeps a repeated test outside the medication calculation", () => {
  const source = "Take 1 tablet now, repeat blood test after 6 hours up to 3 doses";
  for (const input of views(source)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: "blood test" });
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it.each(["2 tests", "blood test"])("retains the procedural Object %s after a headless dose", object => {
  const source = "1 tablet now, repeat " + object + " after 6 hours, up to 3 doses";
  for (const input of views(source)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: object });
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it("keeps an unqualified ordered pair of measured points executable without an initial Method", () => {
  for (const input of views("1 tablet now then repeat 2 tablets after 6 hours")) {
    expect(nextDueDoses(input, query)).toEqual([...immediate, "2027-01-01T06:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it.each([
  { acceptsAmount: false, definesDose: false, role: "object", units: 1 },
  { acceptsAmount: true, definesDose: false, role: "amount", units: undefined },
  { acceptsAmount: true, definesDose: true, role: undefined, units: 3 }
])("distinguishes configured quantity and administration valence $acceptsAmount/$definesDose",
  ({ acceptsAmount, definesDose, role, units }) => {
    const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration" as const, acceptsAmount, definesDose };
    const source = "1 tablet now then retake 2 tablets after 6 hours";
    for (const input of views(source, { instructionActionMap: { retake } })) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(definesDose ? 2 : 1);
      const first = course.stages[0].administrations[0];
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (role) expect(first.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "retry" }, args: [
          { role, text: "2 tablets" }, { role: "duration", quantity: { value: 6, unit: "h" } }
        ]
      });
      if (definesDose)
        expect(course.stages[1].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual(definesDose ? [...immediate, "2027-01-01T06:00:00+00:00"] : immediate);
      const total = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
      if (units) expect(total()).toMatchObject({ totalUnits: units, unit: "tab" });
      else {
        expect(first.unresolvedFollowUpDose).toBe(true);
        expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
    }
  });

it("keeps an unpunctuated elapsed reference open when its own amount is omitted", () => {
  for (const input of views("กิน 1 เม็ดทันที กินซ้ำหลัง 6 ชั่วโมง ไม่เกิน 3 ครั้ง")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "duration", quantity: { value: 6, unit: "h" } }
    ]);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the period on the generic daily limit outside the measured repeat", () => {
  for (const input of views("กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง ไม่เกิน 3 ครั้งต่อวัน")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 3, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it("retains the postposed When condition on the actual timed repeat", () => {
  for (const input of views("1 เม็ดทันที กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมงเมื่อปวด")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "when", toActionIndex: 0, condition: expect.objectContaining({ text: "ปวด" })
    }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it("does not promote an implicit nominal to a provider-defined lexical dose", () => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, definesDose: true };
  const source = "1 tablet now retake 2 tablets after 6 hours up to 3 times";
  for (const input of views(source, { instructionActionMap: { retake } })) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({
      role: "amount", quantity: { value: 2, unit: "tab" }
    });
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
  }
});

it.each(["1 tablet now, repeat after 6 hours", "1 เม็ดทันที, กินซ้ำหลัง 6 ชั่วโมง"])(
  "keeps the initial dose across a comma before an unmeasured follow-up in %s", source => {
    for (const input of views(source)) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "duration", quantity: { value: 6, unit: "h" } }
      ]);
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(immediate);
    }
  });

const registered = { instructionActionMap: { retake: {
  code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true
} } };

it.each([
  { source: "1 tablet now retake 2 tablets after 6 hours", amount: 2 },
  { source: "1 tablet now, retake 2 tablets after 6 hours up to 3 doses", amount: 2, count: 3 },
  { source: "1 tablet now then retake 1 tablet after 6 hours no more than 3 times per day", amount: 1, daily: 3 },
  { source: "1 tablet now as needed for pain then retake 2 tablets after 6 hours if pain persists",
    amount: 2, reason: "pain", condition: "pain persists" },
  { source: "1 tablet now if pain persists retake 2 tablets after 6 hours", amount: 2, condition: "pain persists" }
])("keeps an explicitly licensed follow-up on its own action in $source", ({ source, amount, count, daily, reason, condition }) => {
  for (const input of views(source, registered)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const m = course.stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(count);
    if (daily) expect(m.schedule?.recurrence?.occurrenceCap)
      .toMatchObject({ max: daily, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "retry" }, args: [
      { role: "amount", quantity: { value: amount, unit: "tab" } },
      { role: "duration", quantity: { value: 6, unit: "h" } }
    ] });
    if (condition) expect(m.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: condition })
    }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("preserves both authored alternatives when a registered Repeat defines a dose", () => {
  for (const input of views("1 tablet now or retake 2 tablets after 6 hours", registered)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("after 6 hours");
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each([
  "repeat 2 tablets after 6 hours up to 3 times",
  "repeat 2 tablets in 6 hours, at most 3 times",
  "กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง ไม่เกิน 3 ครั้ง"
])("binds the measured dose independently without an antecedent in %s", source => {
  for (const input of views(source)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});

it("keeps a separate sentence's preposed event with its Repeat", () => {
  for (const input of views("Take 1 tablet. Immediately repeat after six hours")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "duration", quantity: { value: 6, unit: "h" } }, { role: "time", text: "Immediately" }
    ]);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("keeps a standalone provider administration and its own conditional indication", () => {
  for (const input of views("retake 2 tablets after 6 hours if pain persists", registered)) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(m.syntax?.prn?.reason?.text).toBe("pain persists");
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it.each(["", " if needed"])("retains two separately licensed doses across an explicit choice%s", tail => {
  for (const input of views("Take 1 tablet now or retake 2 tablets after 6 hours" + tail, registered)) {
    const [first, other] = importCanonicalCourse(input).stages[0].administrations;
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(other.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(first.syntax?.prn?.enabled).toBeFalsy();
    expect(Boolean(other.syntax?.prn?.enabled)).toBe(Boolean(tail));
    expect(other.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
      role: "duration", quantity: { value: 6, unit: "h" }
    });
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each([
  { source: "1 tablet now, repeat Zorbix 2 tablets after 6 hours", text: "Zorbix 2 tablets", hours: 6, unit: "tab" },
  { source: "1 tablet now, repeat Zorbix 2 tablets after 6 hours up to 3 times", text: "Zorbix 2 tablets", hours: 6, unit: "tab", cap: 3 },
  { source: "1 capsule now, repeat Alphora XR 1 tablet after 4 hours", text: "Alphora XR 1 tablet", hours: 4, unit: "cap" },
  { source: "1 capsule now, repeat Unnamed 1 to 2 tablets after 4 hours", text: "Unnamed 1 to 2 tablets", hours: 4, unit: "cap" },
  { source: "1 capsule now, repeat 2 tablets Alphora after 4 hours", text: "2 tablets Alphora", hours: 4, unit: "cap" },
  { source: "1 capsule now, repeat Alphora 1 tablet and 2 capsules after 4 hours", text: "Alphora 1 tablet and 2 capsules", hours: 4, unit: "cap" },
  { source: "1 เม็ดทันที, กินซ้ำ ยาซอร์บิกซ์ 2 เม็ดหลัง 4 ชั่วโมง", text: "ยาซอร์บิกซ์ 2 เม็ด", hours: 4, unit: "tab" }
])("retains an unidentified measured object and leaves the total open in $source", ({ source, text, hours, unit, cap }) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    const actions = m.syntax?.instructionGraph?.actions;
    expect(actions).toMatchObject([
      { predicate: { semanticClass: "repeat" }, args: [
        { role: "object", text },
        { role: "duration", quantity: { value: hours, unit: "h" } }
      ] }
    ]);
    expect(actions?.[0].args[0].quantity).toBeUndefined();
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"] as const) {
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(text.toLowerCase());
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each(["qwertyx", "blood test", "2 tests", "2 test kits", "random 2", "Alphora 2 blargs", "water 5 mL"])(
  "keeps the known initial total for an independent object such as %s", text => {
    for (const input of views("1 capsule now, repeat " + text + " after 4 hours")) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.unresolvedFollowUpDose).toBeUndefined();
      expect(m.syntax?.instructionGraph?.actions?.[0].args[0]).toMatchObject({ role: "object", text });
      expect(nextDueDoses(input, query)).toEqual(immediate);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "cap" });
    }
  }
);

it("respects negation and provider refusal of an Amount inside a nominal", () => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration", acceptsAmount: false } as const;
  for (const head of ["do not repeat", "retake"]) {
    for (const input of views("1 capsule now, " + head + " Alphora 2 tablets after 4 hours", { instructionActionMap: { retake } })) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.syntax?.instructionGraph?.actions?.[0].args[0]).toMatchObject({ role: "object", text: "Alphora 2 tablets" });
      expect(m.unresolvedFollowUpDose).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(immediate);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "cap" });
    }
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets after 6 hours and call the clinic." },
  { source: "Take 1 tablet now, repeat 2 tablets after 6 hours and call the clinic." },
  { source: "If pain take 1 tablet now, repeat 2 tablets after 6 hours and call the clinic.", reason: "pain" },
  { source: "Take 1 tablet now repeat 2 tablets after 6 hours and call the clinic" },
  { source: "Take 1 tablet now, repeat 2 tablets after 6 hours and call the clinic if pain persists", callGuard: true },
  { source: "Take 1 tablet now, repeat 1 to 2 tablets after 6 hours and call the clinic", range: true },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง และโทรหาแพทย์" },
  { source: "ถ้าปวด กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง และโทรหาแพทย์", reason: "ปวด" }
])("keeps a repeat and a coordinated call attached to one administration in $source", ({ source, reason, callGuard, range }) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.amounts?.[0].range).toBeUndefined();
    expect(m.delayMinutes).toBeUndefined();
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    const graph = m.syntax?.instructionGraph;
    const quantity = range ? { range: { low: 1, high: 2 }, unit: "tab" } : { value: 2, unit: "tab" };
    expect(graph?.actions).toMatchObject([
      { predicate: { semanticClass: "repeat" }, args: [
        { role: "amount", quantity }, { role: "duration", quantity: { value: 6, unit: "h" } }
      ] },
      { predicate: { lemma: "call" } }
    ]);
    if (callGuard) expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 1 }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/2 tablets/gi)).toHaveLength(1);
    expect(th.match(/2 เม็ด/g)).toHaveLength(1);
    expect(en).toMatch(/repeat .*after 6 hours and call/i);
    expect(th).toMatch(/ทำซ้ำ.*6 ชั่วโมง.*โทร/);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([1, 2])("keeps an independent bedtime dose outside the repeat of %i tablets", amount => {
  const source = "1 tablet now, repeat " + amount + (amount === 1 ? " tablet" : " tablets") +
    " after 6 hours and take 1 tablet at bedtime";
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].unresolvedFollowUpDose).toBe(true);
    expect(members[0].syntax?.instructionGraph?.actions[0].args[0].quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[1].delayMinutes).toBeUndefined();
    expect(nextDueDoses(input, { ...query, eventClock: { HS: "22:00" }, limit: 2 }))
      .toEqual([...immediate, "2027-01-01T22:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([true, false])("respects the registered repeat Amount slot (%s) beside a call", acceptsAmount => {
  const retake = { ...registered.instructionActionMap.retake, acceptsAmount, definesDose: acceptsAmount };
  const source = "1 tablet now, retake 2 tablets after 6 hours and call the clinic";
  for (const input of views(source, { instructionActionMap: { retake } })) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions?.[0].args[0].role).toBe(acceptsAmount ? "amount" : "object");
    expect(members[0].unresolvedFollowUpDose).toBe(acceptsAmount ? true : undefined);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    const total = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
    if (acceptsAmount) expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it.each(["5 mL", "Take 5 mL", "If pain take 5 mL"])(
  "keeps the dotted range on Repeat after %s now", initial => {
    const source = initial + " now, repeat 1 to 2 mL. after 4 hours and call the clinic";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const m = members[0];
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(m.amounts?.[0].range).toBeUndefined();
      expect(m.syntax?.prn?.reason?.text).toBe(initial === "If pain take 5 mL" ? "pain" : undefined);
      expect(m.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { semanticClass: "repeat" }, args: [
          { role: "amount", quantity: { range: { low: 1, high: 2 }, unit: "mL" } },
          { role: "duration", quantity: { value: 4, unit: "h" } }
        ] },
        { predicate: { lemma: "call" } }
      ]);
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(immediate);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
);

it.each([
  { tail: "retake 2 tablets after 6 hours if needed" },
  { tail: "retake 2 tablets after 6 hours if needed up to 3 doses", cap: 3 },
  { tail: "retake 2 tablets after 6 hours if needed or repeat in 4 hours", choice: true },
  { tail: "retake 2 tablets after 6 hours if needed or call the clinic", choice: true, anonymous: true },
  { tail: "retake 2 tablets after 6 hours if needed and call the clinic", both: true },
  { tail: "retake 1 tablet in 30 minutes if pain persists or call the clinic", pain: true, choice: true },
  { tail: "retake 1 tablet in 30 minutes if pain persists or repeat in 4 hours", then: true, pain: true, choice: true }
])("keeps the registered repeat's own predicate in $tail", ({ tail, cap, choice, both, anonymous, pain, then }) => {
  const source = (anonymous ? "" : "Take ") + "1 tablet now" + (then ? " then " : ", ") + tail;
  for (const input of views(source, registered)) {
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const m = course.stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: "retry" }, args: [
      { role: "amount", quantity: { value: pain ? 1 : 2, unit: "tab" } },
      { role: "duration", relation: pain ? "in" : "after",
        quantity: pain ? { value: 30, unit: "min" } : { value: 6, unit: "h" } }
    ] });
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: pain ? { coding: { code: "22253000" } } : { conceptId: "needed" }
    });
    if (choice || both) expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: choice ? "disjunction" : "conjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain((pain ? "if pain persists" : "if needed") + (choice ? " or " : ""));
    expect(th).toContain((pain ? "ถ้ายังปวด" : "ถ้าจำเป็น") + (choice ? " หรือ " : ""));
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps a separately qualified PRN dose outside the registered repeat choice", () => {
  const source = "Take 1 tablet as needed for pain now, retake 2 tablets after 6 hours if needed or call the clinic";
  for (const input of views(source, registered)) {
    const [initial, other] = importCanonicalCourse(input).stages[0].administrations;
    expect(initial.syntax?.prn?.reason?.text).toBe("pain");
    expect(other.asNeeded).toBe(true);
    expect(other.syntax?.instructionGraph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(" or call");
  }
});

it.each([
  { source: "Take 1 tablet now, retake 2 tablets if needed after 6 hours" },
  { source: "1 tablet now, retake 2 tablets if needed after 6 hours or call the clinic", choice: true },
  { source: "Take 1 tablet now then retake 2 tablets if needed after 6 hours up to 3 doses", cap: 3 },
  { source: "Take 1 tablet now, retake 2 tablets if pain persists in 30 minutes", pain: true },
  { source: "Take 1 tablet now, retake 2 tablets if pain persists in 30 minutes or repeat in 4 hours", pain: true, choice: true }
])("selects the interval after the registered repeat predicate in $source", ({ source, pain, choice, cap }) => {
  for (const input of views(source, registered)) {
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const m = course.stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.delayMinutes).toBeUndefined();
    expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: "retry" }, args: [
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "duration", relation: pain ? "in" : "after",
        quantity: pain ? { value: 30, unit: "min" } : { value: 6, unit: "h" } }
    ] });
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: pain ? { coding: { code: "22253000" } } : { conceptId: "needed" }
    });
    if (choice) expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain((pain ? "in 30 minutes if pain persists" : "after 6 hours if needed") + (choice ? " or " : ""));
    expect(th).toContain((pain ? "ในอีก 30 นาที ถ้ายังปวด" : "หลัง 6 ชั่วโมง ถ้าจำเป็น") + (choice ? " หรือ " : ""));
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { wording: "if needed after 6 hours", value: 6, unit: "h" },
  { wording: "if pain persists in 30 minutes", value: 30, unit: "min" }
])("keeps the registered interval on one side of an explicit choice for $wording", ({ wording, value, unit }) => {
  for (const input of views("Take 1 tablet now or retake 2 tablets " + wording, registered)) {
    const [initial, other] = importCanonicalCourse(input).stages[0].administrations;
    expect(initial.delayMinutes).toBeUndefined();
    expect(initial.asNeeded).not.toBe(true);
    expect(other.asNeeded).toBe(true);
    expect(other.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({ role: "duration", quantity: { value, unit } });
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each(["", "Take 1 tablet as needed for pain now, "])("bounds the independently indicated retake after %s", lead => {
  for (const input of views(lead + "retake 2 tablets if needed after 6 hours up to 3 doses", registered)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(lead ? 2 : 1);
    if (lead) {
      expect(members[0].syntax?.prn?.reason?.text).toBe("pain");
      expect(members[0].delayMinutes).toBeUndefined();
    }
    const repeat = members[members.length - 1];
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.schedule?.recurrence?.countMax).toBe(3);
    expect(repeat.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
      role: "duration", relation: "after", quantity: { value: 6, unit: "h" }
    });
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: lead ? 7 : 6, unit: "tab", quantityKind: "maximum" });
    if (!lead) expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it.each([
  { wording: "every 6 hours if needed", en: "every 6 hours", th: "ทุก 6 ชั่วโมง", period: 6, units: 16 },
  { wording: "every 4 hours if pain persists", en: "every 4 hours", th: "ทุก 4 ชั่วโมง", period: 4, units: 24 },
  { wording: "twice daily if needed", en: "twice daily", th: "วันละ 2 ครั้ง", daily: 2, units: 8 },
  { wording: "daily if pain persists", en: "once daily", th: "วันละครั้ง", daily: 1, units: 4 },
  { wording: "ทุก 6 ชั่วโมง if needed", en: "every 6 hours", th: "ทุก 6 ชั่วโมง", period: 6, units: 16 }
])("gives a registered standalone administration one cadence in $wording", ({ wording, en, th, period, daily, units }) => {
  for (const input of views("retake 2 tablets " + wording, registered)) {
    const course = importCanonicalCourse(input), m = course.stages[0].administrations[0];
    expect(m.asNeeded).toBe(true);
    expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } }
    ]);
    expect(m.schedule?.recurrence).toMatchObject(daily ? { frequency: daily, period: 1, periodUnit: "d" }
      : { period, periodUnit: "h" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split(en)).toHaveLength(2);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(th)).toHaveLength(2);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: units, unit: "tab", quantityKind: "maximum" });
  }
});

it.each([true, false])("uses the registered repeat's dose contract when definesDose is %s", definesDose => {
  const retake = { ...registered.instructionActionMap.retake, definesDose };
  const source = "Take 1 tablet now, retake 2 tablets every 6 hours if needed";
  for (const input of views(source, { instructionActionMap: { retake } })) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    const due = nextDueDosesDetailed(input, { ...query, limit: 3 });
    expect(members).toHaveLength(definesDose ? 2 : 1);
    expect(members[0].asNeeded).not.toBe(true);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
      .split("every 6 hours")).toHaveLength(2);
    const total = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
    if (definesDose) {
      expect(members[1].asNeeded).toBe(true);
      expect(due.map(item => [item.time, item.asNeeded])).toEqual([
        [immediate[0], false], [immediate[0], true], ["2027-01-01T06:00:00+00:00", true]
      ]);
      expect(total()).toMatchObject({ totalUnits: 17, unit: "tab", quantityKind: "maximum" });
    } else {
      expect(members[0].unresolvedFollowUpDose).toBe(true);
      expect(due.map(item => [item.time, item.asNeeded])).toEqual([[immediate[0], false]]);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([
  { source: "1 tablet now, retake 2 tablets every 6 hours if needed", provider: true },
  { source: "1 tablet now, retake 2 tablets if needed every 6 hours", provider: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours as needed", provider: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours if needed up to 3 doses", provider: true, cap: 3 },
  { source: "1 tablet now, take 2 tablets if needed every 6 hours" },
  { source: "1 tablet now, 2 tablets every 6 hours if needed" },
  { source: "1 เม็ดทันที, 2 เม็ด ถ้าจำเป็นทุก 6 ชั่วโมง" }
])("keeps the later indication and recurrence local in $source", ({ source, provider, cap }) => {
  for (const input of views(source, provider ? registered : undefined)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[0].schedule?.recurrence?.period).toBeUndefined();
    expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(members[1].schedule?.recurrence?.countMax).toBe(cap);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("every 6 hours")).toHaveLength(2);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("ทุก 6 ชั่วโมง")).toHaveLength(2);
    expect(nextDueDosesDetailed(input, { ...query, limit: 3 }).map(item => [item.time, item.asNeeded])).toEqual([
      [immediate[0], false], [immediate[0], true], ["2027-01-01T06:00:00+00:00", true]
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: cap ? 7 : 17, unit: "tab", quantityKind: "maximum" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps an immediate alternative separate from a registered repeat calendar", () => {
  for (const input of views("1 tablet now or retake 2 tablets every 6 hours if needed", registered)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members[0].schedule?.recurrence?.period).toBeUndefined();
    expect(members[1].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("immediately or");
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("keeps a later measured interval and indication off the first immediate amount", () => {
  for (const input of views("Take 1 tablet now, 2 tablets after 6 hours if needed")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members[0].delayMinutes).toBeUndefined();
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[1].delayMinutes).toBe(360);
    expect(members[1].asNeeded).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps an elapsed procedure object out of the immediate dose and the repeat quantity", () => {
  const retake = { ...registered.instructionActionMap.retake, definesDose: false, acceptsAmount: false };
  for (const input of views("Take 1 tablet now, retake 2 tablets if needed after 6 hours", { instructionActionMap: { retake } })) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].delayMinutes).toBeUndefined();
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[0].unresolvedFollowUpDose).toBeUndefined();
    expect(members[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2 tablets" },
      { role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }
    ]);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it.each([
  { lead: "1 tablet now and", tail: "after 6 hours if needed", guard: "if" },
  { lead: "1 tablet now and", tail: "after 6 hours when needed", guard: "when" },
  { lead: "1 tablet now and", tail: "in 30 minutes if pain persists", guard: "if", minutes: true },
  { lead: "1 tablet now and", tail: "after 6 hours if Koryl", guard: "if", unknown: true },
  { lead: "1 tablet now and", tail: "after 6 hours up to 3 doses", count: 3 },
  { lead: "1 tablet now and", tail: "in 30 minutes up to 2 doses", count: 2, minutes: true },
  { lead: "1 tablet now and", tail: "after 6 hours maximum 3 doses per day", daily: true },
  { lead: "1 tablet now and", tail: "after 6 hours if needed maximum 3 doses per day", daily: true, guard: "if" },
  { lead: "1 tablet now and", tail: "if needed after 6 hours maximum 3 doses per day", daily: true, guard: "if" },
  { lead: "1 tablet now and", tail: "after 6 hours if needed up to 3 doses", count: 3, guard: "if" },
  { lead: "1 tablet now and", tail: "if needed after 6 hours up to 3 doses", count: 3, guard: "if" },
  { lead: "Take 1 tablet now and", tail: "after 6 hours if needed up to 3 doses", count: 3, guard: "if" },
  { lead: "Take 1 tablet now and", tail: "if needed after 6 hours up to 3 doses", count: 3, guard: "if" },
  { lead: "1 tablet now then", tail: "after 6 hours up to 3 doses", count: 3, omitted: true },
  { lead: "1 tablet now then", tail: "after 6 hours maximum 3 doses per day", daily: true, omitted: true },
  { lead: "1 tablet now then", tail: "in 30 minutes up to 2 doses", count: 2, minutes: true, omitted: true }
])("retains the unresolved elapsed follow-up for $lead ... $tail", ({ lead, tail, omitted, count, daily, minutes, guard, unknown }) => {
  const verb = omitted ? "repeat" : "retake 2 tablets";
  const retake = { ...registered.instructionActionMap.retake, acceptsAmount: true, definesDose: true };
  for (const input of views(lead + " " + verb + " " + tail, omitted ? undefined : { instructionActionMap: { retake } })) {
    const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const member = stages[0].administrations[0], graph = member.syntax?.instructionGraph;
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.delayMinutes).toBeUndefined();
    expect(member.asNeeded).not.toBe(true);
    expect(member.schedule?.recurrence?.countMax).toBe(count);
    if (daily) expect(member.schedule?.recurrence?.occurrenceCap).toMatchObject({
      max: 3, period: 1, periodUnit: FhirPeriodUnit.Day
    });
    expect(graph?.actions).toHaveLength(1);
    const action = graph!.actions[0];
    expect(action.predicate.semanticClass).toBe("repeat");
    expect(action.args).toHaveLength(omitted ? 1 : 2);
    if (!omitted) expect(action.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(action.args[omitted ? 0 : 1]).toMatchObject({
      role: "duration", relation: minutes ? "in" : "after",
      quantity: minutes ? { value: 30, unit: "min" } : { value: 6, unit: "h" }
    });
    if (guard) expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: guard, toActionIndex: 0 }));
    if (unknown) {
      const condition = graph?.relations?.find(a => a.kind === "if")?.condition;
      if (!condition || "operator" in condition) throw new Error("Expected one authored predicate");
      expect(condition.text).toBe("Koryl");
      expect(condition.coding).toBeUndefined();
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split(minutes ? "30 minutes" : "6 hours")).toHaveLength(2);
    expect(th.split(minutes ? "30 นาที" : "6 ชั่วโมง")).toHaveLength(2);
    expect(member.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { source: "1 tablet now and repeat blood test after 6 hours if needed up to 3 doses" },
  { source: "Take 1 tablet now and repeat blood test after 6 hours if needed up to 3 doses" },
  { source: "1 tablet now then repeat blood test after 6 hours if needed up to 3 doses" },
  { source: "1 tablet now, retake 2 tablets after 6 hours if needed up to 3 doses", custom: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours if needed up to 3 doses", custom: true }
])("keeps an occurrence ceiling out of the procedure's conditional object in $source", ({ source, custom }) => {
  const retake = { ...registered.instructionActionMap.retake, definesDose: false, acceptsAmount: false };
  for (const input of views(source, custom ? { instructionActionMap: { retake } } : undefined)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const member = stages[0].administrations[0], graph = member.syntax?.instructionGraph;
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.countMax).toBe(3);
    expect(member.delayMinutes).toBeUndefined();
    expect(member.asNeeded).not.toBe(true);
    expect(graph?.actions[0].args).toMatchObject([
      { role: "object", text: custom ? "2 tablets" : "blood test" },
      { role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }
    ]);
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    expect(member.unresolvedFollowUpDose).not.toBe(true);
    expect(nextDueDoses(input, query)).toEqual(immediate);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
