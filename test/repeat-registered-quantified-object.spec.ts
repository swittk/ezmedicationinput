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

it.each([
  // A count alone can begin a frequency. Its registered noun
  // still closes the Object before a medication can take that time.
  [lead + "repeat ", "2", "every morning at 08:00", true],
  [lead + "retake ", "2", "every night at 22:00", true],
  [lead + "repeat ", "3", "every Monday", true],
  [lead + "repeat ", "2", "every 6 hours", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2", "ทุกเช้า", true],
  [lead + "repeat ", "2 tablets", "every Monday", false],
  [lead + "repeat ", "2 tablets", "every Monday and Friday", false],
  [lead + "retake ", "2 tablets", "every Monday", false],
  [lead + "repeat ", "2 blood tests", "every Monday", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "ทุกวันจันทร์", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "ทุกเช้า", false]
] as const)("keeps the registered object intact in %s%s %s", (start, amount, name, procedure) => {
  const object = amount + " " + name + " PRN";
  const options: ParseOptions = {
    ...(start.includes("retake") ? { instructionActionMap: { retake } } : {}),
    instructionConceptMap: { [name]: { role: AdviceArgumentRole.Object, code: "map", display: "registered item" } }
  };
  for (const dosage of views(start + object, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "object", text: object }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(object.toLowerCase());
  }
});

it.each([
  [lead + "repeat 2 every morning", "2", "every morning"],
  [lead + "repeat 2 every morning PRN", "2", "every morning"],
  [lead + "repeat 2 every morning at 08:00 for 3 weeks PRN", "2", "every morning"],
  [lead + "repeat 2 every morning and evening with food PRN", "2", "every morning and evening"],
  [lead + "retake 2 every night with Zorbel PRN", "2", "every night"],
  [lead + "repeat two every morning for pain", "two", "every morning"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 ทุกเช้า พร้อม Zorbel PRN", "2", "ทุกเช้า"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 ทุกเช้า เป็นเวลา 3 วัน PRN", "2", "ทุกเช้า"]
] as const)("leaves an unmeasured repeat nominal open in %s", (source, numeral, time) => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    expect(args[0]).toMatchObject({ role: "object", text: numeral });
    expect(args[0].quantity).toBeUndefined();
    expect(args[1]).toMatchObject({ role: "time", text: time });
    if (source.includes("PRN")) expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.toLowerCase()).toContain((source.includes("retake") ? "retake " : "repeat ") + numeral);
    expect(en).not.toMatch(/2 tablets|two tablets/iu);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("2 เม็ด");
  }
});

it("does not infer medication supply when the provider disallows an amount", () => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false } } };
  for (const dosage of views(lead + "retake 2 every morning PRN", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2" }, { role: "time", text: "every morning" }, { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each([
  [lead + "repeat ", "2", "every 6 hours", " PRN"],
  [lead + "repeat ", "2", "every 6 hours", ""],
  [lead + "repeat ", "two", "every 6 hours", " PRN"],
  [lead + "repeat ", "2", "every 4-6 hours", " PRN"],
  [lead + "repeat ", "2", "every 6 hours", " for 3 days PRN"],
  [lead + "repeat ", "2", "daily", " PRN"],
  [lead + "repeat ", "2", "q6h", " PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2", "ทุก 6 ชั่วโมง", " PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2", "วันละครั้ง", " PRN"]
])("keeps %s%s separate from a complete cadence in %s%s", (start, count, time, tail) => {
  for (const dosage of views(start + count + " " + time + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args[0]).toMatchObject({ role: "object", text: count });
    expect(args[0].quantity).toBeUndefined();
    expect(args[1]).toMatchObject({ role: "time", text: time });
    if (tail.includes("3 days")) expect(args[2]).toMatchObject({ role: "duration", text: "for 3 days" });
    if (tail) expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label).not.toMatch(/(?:two|2)\s*(?:tablet|เม็ด)/iu);
    }
  }
});

it.each([[true, true], [true, false], [false, false]])(
  "keeps the provider's interval off the first dose with acceptsAmount=%s and definesDose=%s", (acceptsAmount, definesDose) => {
    const options = { instructionActionMap: { retake: { ...retake, acceptsAmount, definesDose } } };
    for (const dosage of views(lead + "retake 2 every 6 hours PRN", options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "object", text: "2" }, { role: "time", text: "every 6 hours" }, { role: "manner", text: "PRN" }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (!acceptsAmount) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each(["twice daily", "2 times daily"])("retains the complete marked frequency %s", text => {
  for (const dosage of views(lead + "repeat " + text + " PRN")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "time", text }, { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it.each([
  [lead + "repeat ", "2 times", "every morning", " PRN"],
  [lead + "repeat ", "two times", "every morning", " PRN"],
  [lead + "repeat ", "twice", "every morning", " PRN"],
  [lead + "repeat ", "twice", "every morning", ""],
  [lead + "repeat ", "once", "every night", " PRN"],
  [lead + "repeat ", "2 times", "every morning and evening", " PRN"],
  [lead + "repeat ", "twice", "every Monday", " PRN"],
  [lead + "repeat ", "twice", "every Monday and Friday", " PRN"],
  [lead + "repeat ", "2 times", "every morning", " for 3 days PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 ครั้ง", "ทุกเช้า", " PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "สองครั้ง", "ทุกเช้า", " PRN"]
])("keeps the marked occurrence off the first administration in %s%s %s%s", (start, count, time, tail) => {
  for (const dosage of views(start + count + " " + time + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args[0]).toMatchObject({ role: "object", text: count });
    expect(args[1]).toMatchObject({ role: "time", text: time });
    expect(args.some(a => a.role === "amount")).toBe(false);
    if (tail) expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    if (tail.includes("3 days")) expect(args[2]).toMatchObject({ role: "duration", text: "for 3 days" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: start === lead + "repeat " ? "en" : "th", realizationMode: "normalized" });
    expect(label.toLowerCase().split(count)).toHaveLength(2);
  }
});

it.each([[true, true], [true, false], [false, false]])(
  "does not let a marked count supply a second schedule with acceptsAmount=%s and definesDose=%s", (acceptsAmount, definesDose) => {
    const options = { instructionActionMap: { retake: { ...retake, acceptsAmount, definesDose } } };
    for (const dosage of views(lead + "retake twice every morning PRN", options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "object", text: "twice" }, { role: "time", text: "every morning" }, { role: "manner", text: "PRN" }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (!acceptsAmount) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  [lead + "repeat ", "2 tablets", "twice every morning", "PRN", "amount", true],
  [lead + "repeat ", "2 tablets", "2 times every morning", "PRN", "amount", true],
  [lead + "repeat ", "2 tablets", "twice every morning", "for pain", "amount", true],
  [lead + "repeat ", "2 tablets", "twice every morning", "for 3 days PRN", "amount", true],
  [lead + "repeat ", "2 blood tests", "twice every morning", "PRN", "object", false],
  [lead + "repeat ", "2", "twice every morning", "PRN", "object", true],
  [lead + "retake ", "2 tablets", "twice every morning", "PRN", "amount", true],
  [lead + "retake ", "2 tablets", "twice every night", "PRN", "object", false],
  [lead + "retake ", "2 tablets", "twice every morning and evening", "PRN", "object", false],
  [lead + "retake ", "2 tablets", "twice every morning or evening", "PRN", "object", false],
  [lead + "retake ", "2 tablets", "twice every morning and evening", "for pain", "object", false],
  [lead + "retake ", "2 tablets", "twice every monday and friday", "PRN", "amount", true],
  [lead + "retake ", "2 tablets", "twice every monday", "PRN", "object", false],
  [lead + "repeat ", "2 tablets", "twice every morning and evening", "for 3 days PRN", "amount", true],
  [lead + "repeat ", "2 tablets", "twice every monday", "PRN", "amount", true],
  [lead + "repeat ", "2 blood tests", "twice every morning and evening", "PRN", "object", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "2 ครั้ง ทุกเช้าและเย็น", "PRN", "amount", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "2 ครั้ง ทุกวันจันทร์และวันศุกร์", "PRN", "amount", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "2 ครั้ง ทุกเช้า", "PRN", "amount", true]
] as const)("keeps the count and event on the indicated action in %s%s %s %s", (start, object, time, tail, role, open) => {
  const source = start + object + " " + time + " " + tail;
  const options = start === lead + "retake " ? { instructionActionMap: {
    retake: { ...retake, acceptsAmount: role === "amount" }
  } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    // A procedural provider binds its accepted Amount after Time.
    const amountLast = options?.instructionActionMap.retake.acceptsAmount;
    expect(args[amountLast ? 1 : 0]).toMatchObject({ role, text: object });
    expect(args[amountLast ? 0 : 1]).toMatchObject({ role: "time", text: time, authoredPhrase: true });
    if (tail === "for 3 days PRN") expect(args[2]).toMatchObject({ role: "duration", text: "for 3 days" });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: tail === "for pain" ? tail : "PRN" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (open) expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const label = formatSig(dosage, "long", { locale: object === "2 เม็ด" ? "th" : "en", realizationMode: "normalized" });
    expect(label.toLowerCase().split(time)).toHaveLength(2);
  }
});

it("keeps a separate measured schedule when the registered repeat defines its own dose", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets twice every morning PRN", options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    expect(stages[0].administrations[0].asNeeded).toBeFalsy();
    const repeat = stages[0].administrations[1];
    expect(repeat.asNeeded).toBeTruthy();
    expect(repeat.schedule?.recurrence).toMatchObject({ frequency: 2, anchors: ["MORN"] });
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(17);
  }
});

it.each([
  [lead + "repeat ", "twice", "", "PRN", 2],
  [lead + "repeat ", "2 times", "", "for pain", 2],
  [lead + "repeat ", "twice", "", "for pain", 2],
  [lead + "repeat ", "once", "", "as needed", 1],
  [lead + "repeat ", "3 times", "", "as needed", 3],
  [lead + "repeat ", "two times", "for 3 days ", "PRN", 2],
  [lead + "repeat ", "twice", "for 3 days ", "PRN", 2],
  [lead + "retake ", "twice", "", "PRN", 2],
  [lead + "retake ", "2 times", "", "PRN", 2],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 ครั้ง", "", "PRN", 2],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "สองครั้ง", "", "PRN", 2],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 ครั้ง", "เป็นเวลา 3 วัน ", "PRN", 2]
] as const)("counts only the indicated repetitions in %s%s %s%s", (start, count, course, reason, value) => {
  const source = start + count + " " + course + reason;
  const options = start === lead + "retake " ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const recurrence = row.schedule?.recurrence;
    expect(recurrence?.anchors).toEqual(["IMD"]);
    expect(recurrence?.frequency).toBeUndefined();
    expect(recurrence?.period).toBeUndefined();
    expect(recurrence?.count).toBeUndefined();
    expect(recurrence?.countMax).toBeUndefined();
    expect(recurrence?.courseLength).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args).toHaveLength(course ? 3 : 2);
    expect(args[0]).toMatchObject({ role: "time", text: count, authoredPhrase: true, quantity: { value } });
    expect(args[0].quantity?.unit).toBeUndefined();
    if (course) expect(args[1]).toMatchObject({ role: "duration", text: course.trim(), quantity: { value: 3, unit: "d" } });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: reason, asNeeded: true });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain(value === 1 ? "once" : value === 2 ? "twice" : "3 times");
    expect(th).toContain(value + " ครั้ง");
  }
});

it("preserves a registered procedure whose entire name reads as an occurrence and indication", () => {
  const name = "twice PRN";
  const options = { instructionConceptMap: {
    [name]: { role: AdviceArgumentRole.Object, code: "check", display: "special check" }
  } };
  for (const dosage of views(lead + "repeat " + name, options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([{ role: "object", text: name }]);
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("keeps the clock with a counted procedural position without licensing a dose", () => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false } } };
  for (const dosage of views(lead + "retake 2 tablets twice every morning at 08:00 PRN", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: "object", text: "2 tablets" }, { role: "time", text: "twice every morning" },
      { role: "time", normalized: "08:00:00" }, { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each(["twice every morning and evening", "morning and evening", "morning at 08:00"])(
  "respects the registered name %s within a counted position", name => {
    const options = { instructionConceptMap: {
      [name]: { role: AdviceArgumentRole.Object, code: "check", display: "special check" }
    } };
    const nominal = "2 tablets twice every " + (name.includes("08:00") ? name : "morning and evening") + " PRN";
    for (const dosage of views(lead + "repeat " + nominal, options)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([{ role: "object", text: nominal }]);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
);

it("requires a choice between two separately measured indicated repeats", () => {
  const source = lead + "repeat 2 tablets twice every morning and evening PRN or repeat 1 tablet daily PRN";
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    for (const [i, time] of ["twice every morning and evening", "daily"].entries()) {
      expect(rows[i].syntax!.instructionGraph!.actions[0].args).toMatchObject([
        { role: "amount", quantity: { value: 2 - i, unit: "tab" } },
        { role: "time", text: time }, { role: "manner", text: "PRN" }
      ]);
    }
    const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(unresolved);
  }
});

it.each([
  [lead + "repeat ", "2 tablets", "amount", "twice", "", "PRN", true],
  [lead + "repeat ", "2 tablets", "amount", "2 times", "", "PRN", true],
  [lead + "repeat ", "2 tablets", "amount", "twice", "for 2 days ", "for pain", true],
  [lead + "repeat ", "the dose", "object", "twice", "", "PRN", true],
  [lead + "repeat ", "2", "object", "twice", "", "PRN", true],
  [lead + "repeat ", "2 blood tests", "object", "twice", "", "PRN", false],
  [lead + "retake ", "2 tablets", "amount", "twice", "", "PRN", true],
  [lead + "retake ", "2 tablets", "amount", "twice", "for 2 days ", "PRN", true],
  [lead + "retake ", "2 tablets", "object", "twice", "", "PRN", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "amount", "2 ครั้ง", "", "PRN", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "amount", "2 ครั้ง", "นาน 2 วัน ", "PRN", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "ยา", "theme", "2 ครั้ง", "", "PRN", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 รายการ", "object", "2 ครั้ง", "", "PRN", false]
] as const)("keeps %s%s (%s) and its %s %s%s on the same action", (start, noun, role, count, course, reason, open) => {
  const options = start === lead + "retake "
    ? { instructionActionMap: { retake: { ...retake, acceptsAmount: role === "amount" } } } : undefined;
  for (const dosage of views(start + noun + " " + count + " " + course + reason, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const recurrence = row.schedule?.recurrence;
    expect(recurrence?.anchors).toEqual(["IMD"]);
    expect(recurrence?.frequency).toBeUndefined();
    expect(recurrence?.count).toBeUndefined();
    expect(recurrence?.countMax).toBeUndefined();
    expect(recurrence?.courseLength).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args).toHaveLength(course ? 4 : 3);
    expect(args[0]).toMatchObject({ role, text: noun });
    if (role === "amount") expect(args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(args[1]).toMatchObject({ role: "time", text: count, authoredPhrase: true, quantity: { value: 2 } });
    expect(args[1].quantity?.unit).toBeUndefined();
    if (course) expect(args[2]).toMatchObject({ role: "duration", text: course.trim(), quantity: { value: 2, unit: "d" } });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: reason, asNeeded: true });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (open) expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("twice");
    // A provider-free unknown Object keeps the complete source action
    // for review. Its count still has the same bilingual lexical meaning.
    expect(args[1].i18n).toMatchObject({ en: "twice", th: "2 ครั้ง" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain(noun === "2 blood tests" ? "Repeat 2 blood tests twice PRN" : "2 ครั้ง");
  }
});

it("keeps a predicate after a bounded count on the measured Repeat", () => {
  for (const dosage of views(lead + "repeat 2 tablets twice for 2 days if vomiting")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions[0].args.map(a => a.text)).toEqual(["2 tablets", "twice", "for 2 days"]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a daily maximum distinct from an indicated count", () => {
  for (const dosage of views(lead + "repeat 2 tablets twice PRN max 3 times per day")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.countMax).toBeUndefined();
    expect(row.syntax!.instructionGraph!.actions[0].args.map(a => a.text))
      .toEqual(["2 tablets", "twice", "PRN", "max 3 times per day"]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
it.each(["repeat twice", "repeat 2 tablets twice", "repeat the dose twice", "retake 2 tablets twice"])(
  "requires choice for %s PRN or a daily indicated repeat", first => {
    const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false } } };
    for (const dosage of views(lead + first + " PRN or repeat 1 tablet daily PRN", options)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[0].syntax!.instructionGraph!.actions[0].args.slice(-2)).toMatchObject([
        { role: "time", text: "twice" }, { role: "manner", text: "PRN" }
      ]);
      expect(rows[1].syntax!.instructionGraph!.actions[0].args.map(a => a.text)).toEqual(["1 tablet", "daily", "PRN"]);
      const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
      expect(() => nextDueDoses(dosage, query)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(unresolved);
    }
  }
);

it.each([
  [lead + "repeat ", "2 tablets", "2 times", "for 3 days"],
  [lead + "repeat ", "2 tablets", "twice", "for 3 days"],
  [lead + "repeat ", "2 tablets", "two times", "for 2 days"],
  [lead + "repeat ", "2 tablets", "2 times", ""],
  [lead + "retake ", "2 tablets", "2 times", "for 3 days"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "2 ครั้ง", "เป็นเวลา 3 วัน"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "2 เม็ด", "สองครั้ง", "เป็นเวลา 3 วัน"]
])("retains an occurrence count without inventing a period in %s%s %s %s", (head, amount, count, course) => {
  const source = head + amount + " " + count + (course ? " " + course : "");
  const options = head.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args.map(a => a.text)).toEqual(course ? [amount, count, course] : [amount, count]);
    expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args[1]).toMatchObject({ role: "time", authoredPhrase: true, quantity: { value: 2 } });
    expect(args[1].quantity?.unit).toBeUndefined();
    if (course) expect(args[2].role).toBe("duration");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["repeat 2 times for 3 days", "repeat the dose twice for 3 days", "repeat twice"])(
  "keeps the referenced supply open in %s", tail => {
    for (const dosage of views(lead + tail)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.syntax!.instructionGraph!.actions[0].args).toContainEqual(
        expect.objectContaining({ role: "time", quantity: { value: 2 } }));
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
);

it("keeps a counted procedure independent of medication supply", () => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false } } };
  for (const object of ["2 tablets", "2 blood tests"]) {
    const registered = object === "2 tablets";
    const source = lead + (registered ? "retake " : "repeat ") + object + " 2 times for 3 days";
    for (const dosage of views(source, registered ? options : undefined)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
        { role: "object", text: object }, { role: "time", text: "2 times" }, { role: "duration", text: "for 3 days" }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    }
  }
});

it.each([
  "for 3 doses every 6 hours", "every 6 hours for 3 doses"
])("keeps both time daughters on a PRN Repeat in either order: %s", pair => {
  const source = lead + "then repeat " + pair + " PRN then stop";
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1]);
    const dose = c.stages[0].administrations[0];
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.schedule?.recurrence?.period).toBeUndefined();
    const graph = dose.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.semanticClass)).toEqual(["repeat", "stop"]);
    const args = graph.actions[0].args;
    expect(args).toMatchObject([
      { role: "time", text: "every 6 hours", normalized: "Q6H" },
      { role: "time", text: "for 3 doses", quantity: { value: 3 } },
      { role: "manner", text: "PRN" }
    ]);
    for (const arg of args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("จำนวน 3 ครั้ง");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["2 more doses", "2 more times", "อีก 2 ครั้ง", 2, undefined],
  ["an additional 2 doses", "2 more times", "อีก 2 ครั้ง", 2, undefined],
  ["up to 3 doses", "up to 3 times", "ไม่เกิน 3 ครั้ง", 3, "<="]
] as const)("separates a measured Repeat from %s and its guarded interval", (count, en, th, value, comparator) => {
  const source = lead + "then repeat 2 tablets " + count + " q6h if vomiting";
  for (const dosage of views(source)) {
    const dose = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(dose.amounts?.[0].quantity?.value).toBe(1);
    const graph = dose.syntax!.instructionGraph!, args = graph.actions[0].args;
    expect(args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", normalized: "Q6H" },
      { role: "time", text: count, quantity: { value } }
    ]);
    expect(args[2].quantity?.comparator).toBe(comparator);
    expect(args[2].quantity?.unit).toBeUndefined();
    expect(graph.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0, condition: { text: "vomiting" } });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["อีก 3 ครั้ง ทุก 6 ชั่วโมง", "3 more times"],
  ["ทุก 6 ชั่วโมง อีก 3 ครั้ง", "3 more times"],
  ["ทุก 6 ชั่วโมง 3 ครั้ง", "3 times"]
])("keeps the Thai indication and occurrence count on Repeat: %s", (pair, count) => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ " + pair + " เมื่อจำเป็น")) {
    const dose = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(dose.asNeeded).toBeFalsy();
    const graph = dose.syntax!.instructionGraph!;
    expect(graph.actions[0].args).toMatchObject([
      { role: "time", normalized: "Q6H" }, { role: "time", normalized: count, quantity: { value: 3 } }
    ]);
    expect(graph.relations?.find(r => r.kind === "when")).toMatchObject({ toActionIndex: 0, condition: { conceptId: "needed" } });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a procedural Object independent while a registered medication Repeat needs review", () => {
  const source = lead + "then repeat blood tests up to 3 doses q6h PRN";
  for (const dosage of views(source)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions[0].args[0]).toMatchObject({ role: "object", text: "blood tests" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "then retake for 3 doses every 6 hours as needed", options)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions[0].args.map(a => a.role)).toEqual(["time", "time", "manner"]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
