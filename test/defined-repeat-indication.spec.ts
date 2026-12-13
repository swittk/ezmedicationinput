import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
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

const defined = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
const first = lead + "retake 2 tablets ";
const thai = "กิน 1 เม็ดทันที, retake 2 เม็ด ";
const unresolved = expect.objectContaining({ code: "timing-required" });

it.each([
  [first + "before meals PRN", 25],
  [first + "after meals PRN for pain", 25],
  [first + "30 minutes before meals PRN", 25],
  [first + "PRN before meals", 25],
  [first + "after meals PRN for 3 days", 19],
  [first + "before exercise PRN", 0],
  [first + "at 18:00 PRN for 3 days", 7],
  [first + "at 08:00 and 20:00 PRN", 17],
  [first + "at 08:00 or 20:00 PRN", 0],
  [thai + "ก่อนนอน PRN", 9],
  [thai + "ก่อนอาหาร PRN", 25],
  [thai + "ก่อนออกกำลังกาย PRN", 0],
  [thai + "เวลา 18:00 PRN", 9]
] as const)("attaches PRN only to the separately licensed dose in %s", (source, total) => {
  for (const dosage of views(source, defined)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [initial, repeat] = stages[0].administrations;
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(initial.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
    if (source.endsWith("3 days")) expect(repeat.schedule?.recurrence?.courseLength?.value).toBe(3);
    const args = repeat.syntax?.instructionGraph?.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({ role: "amount" }));
    for (const arg of args!) expect(arg.text).not.toMatch(/PRN/iu);
    const due = nextDueDoses(dosage, query);
    expect(due[0]).toBe(immediate);
    if (total) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    else {
      expect(due).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(unresolved);
    }
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/as needed|\bprn\b/giu)).toHaveLength(1);
    expect(label.indexOf("as needed")).toBeGreaterThan(label.indexOf("Retake"));
    if (source.includes("exercise")) expect(label.match(/exercise/giu)).toHaveLength(1);
    if (source.includes("pain")) expect(label.match(/pain/giu)).toHaveLength(1);
    if (source.includes(" or ")) expect(label).toContain("08:00 or 20:00");
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    if (source.includes("pain")) {
      expect(th.match(/ใช้เมื่อปวด/gu)).toHaveLength(1);
      expect(th).not.toMatch(/เมื่อจำเป็น|\bprn\b/iu);
    } else expect(th.match(/เมื่อจำเป็น|\bprn\b/giu)).toHaveLength(1);
  }
});

it("keeps a local PRN in its branch when the alternative has a different indication", () => {
  for (const dosage of views(first + "at bedtime PRN or take 1 tablet if dizzy", defined)) {
    const [initial, repeat, alternative] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(initial.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(alternative.asNeeded).toBe(true);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("retains a dependent Repeat when its definition selects only a procedural amount", () => {
  for (const dosage of views(first + "before meals PRN", { instructionActionMap: { retake } })) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    expect(stages[0].administrations[0].asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(unresolved);
  }
});

const windowLimit = "at most 3 times in 6 hours";
const thaiLimit = "ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง";

it.each([
  [first, windowLimit, ""],
  [first, windowLimit, " PRN"],
  [first, windowLimit, ", for pain"],
  [first, windowLimit, " then stop"],
  [first, windowLimit, " if vomiting"],
  [first, windowLimit, " for 2 days"],
  [first + "for 2 days ", windowLimit, " PRN"],
  [first, "up to 3 doses within 24 hours", ""],
  [first, "max 3 doses per day", " PRN"],
  [thai, thaiLimit, ""],
  [thai, thaiLimit, " PRN"],
  [thai, thaiLimit, " เป็นเวลา 2 วัน"]
])("retains the provider's measured follow-up without scheduling its ceiling in %s%s%s", (head, bound, tail) => {
  const source = head + bound + tail;
  for (const dosage of views(source, defined)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax!.instructionGraph!, action = graph.actions[0];
    expect(action.predicate.lemma).toBe("retry");
    expect(action.args.slice(0, 2)).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", text: bound, authoredPhrase: true, span: { start: head.length, end: head.length + bound.length } }
    ]);
    expect(action.args.some(a => a.role === "object")).toBe(false);
    if (source.includes("2 days") || source.includes("2 วัน"))
      expect(action.args.find(a => a.role === "duration")).toMatchObject({ quantity: { value: 2, unit: "d" } });
    else expect(action.args.some(a => a.role === "duration")).toBe(false);
    if (tail.endsWith("PRN")) expect(action.args.some(a => a.asNeeded)).toBe(true);
    if (tail.includes("pain")) expect(action.args.find(a => a.role === "manner")?.text).toBe("for pain");
    if (tail.includes("vomiting")) expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    if (tail.includes("stop")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(unresolved);
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.split(bound)).toHaveLength(2);
    }
  }
});

it.each([
  [windowLimit + " at bedtime", 9],
  [windowLimit + " every 8 hours", 23],
  ["every 8 hours " + windowLimit, 23]
] as const)("allows the provider's independent timing in %s", (tail, total) => {
  for (const dosage of views(first + tail, defined)) {
    const stages = importCanonicalCourse(dosage).stages;
    const rows = stages[0].administrations.slice();
    for (let i = 1; i < stages.length; i++) rows.push(...stages[i].administrations);
    expect(rows.map(dose => dose.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 3, period: 6, periodUnit: "h" });
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(total);
  }
});

it.each([
  [first, "in", windowLimit, ""],
  [first, "in", "max 3 times a day", " PRN"],
  [first, "in", "up to 3 doses", ", PRN"],
  [first, "in", "at most 3 times", ", for pain"],
  [first, "in", windowLimit, " if vomiting"],
  [first, "after", windowLimit, " then stop"],
  [first, "after", "up to 3 doses", " PRN"],
  [first, "after", "max 3 doses per day", ", PRN"],
  [first, "after", "no more than 3 times per day", ", for pain"],
  [thai, "ใน", thaiLimit, ""],
  [thai, "หลัง", thaiLimit, " PRN"],
  [thai, "ใน", thaiLimit, " แล้วหยุดยา"]
])("separates the provider's elapsed point and limit in %s%s 6h %s%s", (lead, relation, ceiling, tail) => {
  const hours = lead === thai ? "6 ชั่วโมง" : "6 hours";
  const start = lead + relation + " " + hours + " ";
  for (const dosage of views(start + ceiling + tail, defined)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(row.schedule?.recurrence?.countMax).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax!.instructionGraph!, action = graph.actions[0];
    expect(action.args.slice(0, 3)).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", text: ceiling, span: { start: start.length, end: start.length + ceiling.length } },
      { role: "duration", text: hours, relation: relation === "หลัง" || relation === "after" ? "after" : "in",
        quantity: { value: 6, unit: "h" } }
    ]);
    if (tail.endsWith("PRN")) expect(action.args.some(a => a.asNeeded)).toBe(true);
    if (tail.includes("pain")) expect(action.args.find(a => a.role === "manner")?.text).toBe("for pain");
    if (tail.includes("vomiting")) expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    if (tail.includes("stop") || tail.includes("หยุดยา")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(unresolved);
  }
});

it.each([
  [first + "every 6 hours, PRN", 33, ""],
  [first + "every 6 hours, if vomiting", 33, "vomiting"],
  [first + "every 6 hours for 2 days, for pain", 17, "pain"],
  [first + "every 8 hours max 3 doses per day, PRN", 25, ""],
  [first + "at bedtime, PRN", 9, ""],
  [first + "at 08:00 and 20:00, if vomiting", 17, "vomiting"],
  [first + "30 minutes before meals, PRN", 25, ""],
  [first + "before exercise, for pain", 0, "pain"],
  [first + "30 minutes before exercise, if vomiting", 0, "vomiting"],
  [thai + "ทุก 6 ชั่วโมง, เมื่อปวด", 33, "pain"],
  [thai + "ก่อนนอน, PRN", 9, ""],
  [thai + "เวลา 18:00, ถ้าอาเจียน", 9, "vomiting"],
  [thai + "30 นาที ก่อนอาหาร, เมื่อปวด", 25, "pain"],
  [thai + "ก่อนออกกำลังกาย, PRN", 0, ""]
] as const)("keeps the marked indication local to the licensed schedule in %s", (source, total, reason) => {
  for (const input of views(source, defined)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [initial, repeat] = stages[0].administrations;
    expect(initial.asNeeded).toBeFalsy();
    expect(initial.amounts?.[0]?.quantity?.value).toBe(1);
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
    expect(repeat.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("retry");
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/Retake/giu)).toHaveLength(1);
    expect(label.match(/as needed|\bprn\b/giu)).toHaveLength(1);
    expect(label.indexOf("as needed")).toBeGreaterThan(label.indexOf("Retake"));
    if (reason) expect(label).toContain("as needed for " + reason);
    const due = nextDueDoses(input, query);
    expect(due[0]).toBe(immediate);
    if (total) expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(total);
    else {
      expect(due).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(unresolved);
    }
  }
});

it.each([
  [first, "30 minutes before exercise", windowLimit, ", PRN", true],
  [first, "before exercise", "max 3 doses per day", "", true],
  [thai, "30 นาที ก่อนออกกำลังกาย", thaiLimit, " PRN", true],
  [lead + "repeat 2 tablets ", "30 minutes before exercise", windowLimit, " PRN", false],
  [lead + "repeat 2 tablets ", "at 18:00", windowLimit, ", PRN", false],
  [lead + "repeat 2 tablets ", "at bedtime", windowLimit, "", false],
  [lead + "repeat 2 tablets ", "30 minutes before meals", "max 3 doses per day", ", PRN", false]
] as const)("keeps the position and ceiling with the dependent action in %s%s %s%s", (head, position, ceiling, need, provider) => {
  for (const body of [position + " " + ceiling, ceiling + " " + position]) {
    for (const input of views(head + body + need, provider ? defined : undefined)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      const action = row.syntax!.instructionGraph!.actions[0];
      expect(action.predicate.lemma).toBe(provider ? "retry" : "repeat");
      expect(action.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      const begin = head.length + body.indexOf(ceiling);
      expect(action.args[1]).toMatchObject({ role: "time", text: ceiling, authoredPhrase: true,
        span: { start: begin, end: begin + ceiling.length } });
      if (position.includes("exercise") || position.includes("ออกกำลังกาย")) {
        expect(action.args.find(a => a.role === "activity")).toMatchObject({ relation: "before" });
        if (position.startsWith("30")) expect(action.args[2]).toMatchObject({
          role: "duration", relation: "before", quantity: { value: 30, unit: "min" } });
      } else if (position.includes("meals")) {
        expect(action.args[2]).toMatchObject({ role: "time", relation: "before", quantity: { value: 30, unit: "min" } });
      } else expect(action.args[2]).toMatchObject({ role: "time", text: position.slice(3) });
      expect(action.args.some(a => a.asNeeded)).toBe(Boolean(need));
      expect(nextDueDoses(input, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(unresolved);
    }
  }
});

it.each([
  [first, "at 18:00", windowLimit, ", PRN", 9],
  [first, "at 18:00", windowLimit, ", if vomiting", 9],
  [first, "every 8 hours", windowLimit, ", PRN", 25],
  [first, "30 minutes before meals", "max 3 doses per day", ", PRN", 25],
  [thai, "30 นาที ก่อนอาหาร", thaiLimit, ", เมื่อปวด", 25]
] as const)("keeps the provider schedule independent of maximum order in %s%s %s%s", (head, position, ceiling, need, total) => {
  for (const body of [position + " " + ceiling, ceiling + " " + position]) {
    for (const input of views(head + body + need, defined)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([2]);
      const [initial, repeat] = stages[0].administrations;
      expect(initial.asNeeded).toBeFalsy();
      expect(initial.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(repeat.asNeeded).toBe(true);
      expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
      expect(repeat.syntax?.instructionGraph?.actions[0].args.map(a => a.role)).toEqual(["amount"]);
      expect(repeat.schedule?.recurrence?.occurrenceCap).toMatchObject(ceiling === "max 3 doses per day"
        ? { max: 3, period: 1, periodUnit: "d" } : { max: 3, period: 6, periodUnit: "h" });
      expect(nextDueDoses(input, query)[0]).toBe(immediate);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(total);
    }
  }
});

it.each([
  [first, "30 minutes before exercise", windowLimit, " PRN", true],
  [first, "30 minutes before meals", windowLimit, "", true],
  [first, "at 18:00", windowLimit, " PRN", true],
  [first, "at bedtime", windowLimit, " PRN", true],
  [first, "every 8 hours", windowLimit, "", true],
  [first, "every 8 hours", windowLimit, " PRN", true],
  [lead + "repeat 2 tablets ", "30 minutes before exercise", windowLimit, " PRN", false],
  [lead + "repeat 2 tablets ", "at bedtime", windowLimit, "", false],
  [lead + "repeat 2 tablets ", "at 18:00", windowLimit, " PRN", false],
  [thai, "30 นาที ก่อนออกกำลังกาย", thaiLimit, " PRN", true],
  [thai, "เวลา 18:00", thaiLimit, " PRN", true]
] as const)("keeps both orders of the delimited position on one Repeat in %s%s, %s%s", (head, position, ceiling, prn, provider) => {
  const options = provider ? defined : undefined;
  const controls = views(head + position + " " + ceiling + prn, options);
  for (const body of [position + ", " + ceiling, ceiling + ", " + position]) {
    const inputs = views(head + body + prn, options);
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i], control = controls[i];
      const stages = importCanonicalCourse(input).stages;
      const initial = stages[0].administrations[0];
      expect(initial.asNeeded).toBeFalsy();
      expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(initial.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(stages.map(s => s.administrations.length))
        .toEqual(importCanonicalCourse(control).stages.map(s => s.administrations.length));
      expect(nextDueDoses(input, query)).toEqual(nextDueDoses(control, query));
      if (provider && !position.includes("exercise") && !position.includes("ออกกำลังกาย")) {
        const last = stages[stages.length - 1].administrations;
        expect(last[last.length - 1].schedule?.recurrence?.occurrenceCap)
          .toMatchObject({ max: 3, period: 6, periodUnit: "h" });
        expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits)
          .toBe(calculateTotalUnits({ ...query, dosage: control }).totalUnits);
      } else {
        const action = initial.syntax!.instructionGraph!.actions[0];
        expect(action.args[1]).toMatchObject({ role: "time", text: ceiling, authoredPhrase: true });
        expect(action.args.some(a => a.asNeeded)).toBe(Boolean(prn));
        expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(unresolved);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(formatSig(control, "long", { locale: "en", realizationMode: "normalized" }));
    }
  }
});
