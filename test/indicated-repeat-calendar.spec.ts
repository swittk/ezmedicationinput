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

for (const head of ["repeat 2 tablets", "repeat the dose"]) {
  it.each([
    ["if needed daily at bedtime", "if needed", "ถ้าจำเป็น"],
    ["if pain persists daily at bedtime", "if pain persists", "ถ้ายังปวด"],
    ["if dizzy daily at bedtime", "if dizzy", "ถ้าเวียนศีรษะ"],
    ["if needed daily at 08:00", "if needed", "ถ้าจำเป็น"],
    ["daily PRN at 08:00", "as needed", "เมื่อจำเป็น"],
    ["PRN daily at 08:00", "as needed", "เมื่อจำเป็น"],
    ["daily at 08:00 PRN", "as needed", "เมื่อจำเป็น"],
    ["at bedtime daily PRN", "as needed", "เมื่อจำเป็น"],
    ["daily at bedtime PRN", "as needed", "เมื่อจำเป็น"],
    ["daily at bedtime PRN for 3 days", "as needed", "เมื่อจำเป็น"],
    ["every 6 hours at bedtime PRN", "as needed", "เมื่อจำเป็น"]
  ])("keeps both time arguments and the indication on " + head + " in %s", (tail, en, th) => {
    const clock = tail.includes("08:00"), interval = tail.includes("every");
    for (const dosage of views(lead + head + " " + tail)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0], graph = row.syntax?.instructionGraph;
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      const args = graph?.actions[0].args;
      expect(args?.[0].role).toBe(head === "repeat the dose" ? "object" : "amount");
      expect(args?.filter(a => a.role === "time").map(a => a.text)).toEqual([
        interval ? "every 6 hours" : "daily", clock ? "08:00" : "bedtime"
      ]);
      if (tail.includes("3 days")) expect(args?.find(a => a.role === "duration")?.quantity)
        .toMatchObject({ value: 3, unit: "d" });
      if (tail.includes("PRN")) expect(args?.find(a => a.role === "manner")?.text).toBe("PRN");
      else expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0 });
      const english = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain(en);
      expect(english.split(clock ? "08:00" : "bedtime")).toHaveLength(2);
      expect(thai).toContain(th);
      expect(thai.split(clock ? "08:00" : "ก่อนนอน")).toHaveLength(2);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
}

it.each(["ถ้าจำเป็น วันละครั้ง ก่อนนอน", "วันละครั้ง ก่อนนอน PRN", "วันละครั้ง PRN เวลา 08:00"])
("keeps the Thai repeat separate from the initial time in %s", tail => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args.filter(a => a.role === "time")).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("จำเป็น");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps an independent provider PRN separate from IMD", () => {
  const options = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets every 6 hours at bedtime PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 9, quantityKind: "maximum" });
  }
});

const reference = { datePolicy: { referenceDate: "2027-01-01" } };
const enRepeat = lead + "repeat 2 tablets twice daily ";
const thRepeat = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ";

it.each([
  [enRepeat, "on 2 January 2027", "2027-01-02"],
  [enRepeat, "on 2 January", "2027-01-02"],
  [enRepeat, "on January 2", "2027-01-02"],
  [enRepeat, "on Jan 2, 2027", "2027-01-02"],
  [enRepeat, "on 2027-01-02", "2027-01-02"],
  [enRepeat, "on 02/01/2027", "2027-01-02"],
  [enRepeat, "from 2 January", "2027-01-02/.."],
  [enRepeat, "until 2 January", "../2027-01-02"],
  [thRepeat, "วันที่ 2 มกราคม", "2027-01-02"],
  [thRepeat, "วันที่ 2 มกราคม 2570", "2027-01-02"],
  [thRepeat, "วันที่ 2 ม.ค.", "2027-01-02"],
  [thRepeat, "วันที่ 02/01/2570", "2027-01-02"],
  [thRepeat, "ตั้งแต่วันที่ 2 มกราคม", "2027-01-02/.."],
  [lead + "repeat twice daily ", "on 2 January", "2027-01-02"],
  ["กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง ", "วันที่ 2 มกราคม", "2027-01-02"]
])("keeps an immediate antecedent independent of %s%s PRN", (head, date, normalized) => {
  for (const dosage of views(head + date + " PRN", reference)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.schedule?.explicitEvents?.length ?? 0).toBe(0);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    if (head === enRepeat || head === thRepeat)
      expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args.slice(-3)).toMatchObject([
      { role: "time", coding: { code: "BID" } },
      { role: "time", text: date, normalized, authoredPhrase: true },
      { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([false, true])("keeps provider-selected date and nominal when acceptsAmount is %s", acceptsAmount => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount, definesDose: false };
  const options = { ...reference, instructionActionMap: { retake } };
  for (const dosage of views(lead + "retake 2 tablets twice daily on 2 January 2027 PRN", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: acceptsAmount ? "amount" : "object", text: "2 tablets" },
      { role: "time", text: "twice daily" }, { role: "time", text: "on 2 January 2027" },
      { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (acceptsAmount) expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  "มกราคม ม.ค.", "กุมภาพันธ์ ก.พ.", "มีนาคม มี.ค.", "เมษายน เม.ย.",
  "พฤษภาคม พ.ค.", "มิถุนายน มิ.ย.", "กรกฎาคม ก.ค.", "สิงหาคม ส.ค.",
  "กันยายน ก.ย.", "ตุลาคม ต.ค.", "พฤศจิกายน พ.ย.", "ธันวาคม ธ.ค."
].map((forms, index) => [forms, ("0" + (index + 1)).slice(-2)]))(
  "resolves the registered calendar month in %s for a dated administration", (forms, month) => {
    for (const form of forms.split(" ")) {
      for (const dosage of views("กิน 1 เม็ด วันที่ 2 " + form + " 2570 เวลา 08:00", reference)) {
        const row = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(row.schedule?.explicitEvents).toEqual(["2027-" + month + "-02"]);
        expect(nextDueDoses(dosage, query)).toEqual(["2027-" + month + "-02T08:00:00+00:00"]);
      }
    }
  }
);

const blood = lead + "repeat 2 blood tests twice daily ";
const bare = lead + "repeat twice daily ";
it.each([
  [enRepeat, "from week 2", "for 3 days", "PRN"],
  [enRepeat, "from day 2", "for 3 days", "as needed"],
  [enRepeat, "starting week 2", "for 1 week", "PRN"],
  [enRepeat, "from 2 January 2027", "for 3 days", "PRN"],
  [bare, "from week 2", "for 3 days", "PRN"],
  [blood, "from week 2", "for 3 days", "PRN"],
  [blood, "starting week 2", "for 1 week", "PRN"],
  [thRepeat, "ตั้งแต่สัปดาห์ที่ 2", "เป็นเวลา 3 วัน", "PRN"],
  [thRepeat, "ตั้งแต่วันที่ 2", "เป็นเวลา 3 วัน", "PRN"],
  [enRepeat, "from week 2", "for 3 days", "if vomiting"]
])("keeps both orders of %s%s %s %s local to the repeat", (head, origin, duration, indication) => {
  for (const window of [origin + " " + duration, duration + " " + origin]) {
    const text = head + window + " " + indication;
    for (const dosage of views(text)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
      expect(row.amounts?.[0].quantity?.value).toBe(1);
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      const args = graph.actions[0].args;
      if (head === blood) expect(args[0]).toMatchObject({ role: "object", text: "2 blood tests" });
      else if (head !== bare) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      expect(args.filter(a => a.role === "time")).toMatchObject([
        { coding: { code: "BID" } }, { text: origin, authoredPhrase: true }
      ]);
      expect(args.find(a => a.role === "duration")).toMatchObject({ text: duration,
        quantity: duration === "for 1 week" ? { value: 1, unit: "wk" } : { value: 3, unit: "d" } });
      if (indication === "if vomiting") expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
      else expect(args.find(a => a.role === "manner")?.text).toBe(indication);
      const locale = head === thRepeat ? "th" : "en";
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.split(origin)).toHaveLength(2);
      expect(label.split(duration)).toHaveLength(2);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head === blood) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([
  ["Take 1 tablet now, repeat 2 tablets twice daily from week 2 for 3 days", " if vomiting"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ตั้งแต่สัปดาห์ที่ 2 เป็นเวลา 3 วัน", " หากอาเจียน"]
])("never schedules the bounded repeat while its authored condition needs review: %s", (commands, predicate) => {
  const bounded = { ...query, limit: 12, durationValue: 14,
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  for (const active of [false, true]) {
    const options = { ...bounded, evaluateCondition: () => active };
    for (const dosage of views(commands + predicate)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1]);
      expect(rows[0].syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: 0, condition: expect.objectContaining({ coding: expect.objectContaining({ code: "422400008" }) })
      }));
      expect(nextDueDoses(dosage, options)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...options, dosage }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
    // This is not a ban on a bounded repeat: absent a predicate the
    // otherwise identical authored recurrence remains executable.
    for (const dosage of views(commands)) {
      expect(nextDueDoses(dosage, options)).toHaveLength(7);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(13);
    }
  }
});

it("keeps an independently licensed executable Repeat subject to its own measured condition", () => {
  const options: ParseOptions = { instructionActionMap: {
    retake: { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration", acceptsAmount: true, definesDose: true }
  } };
  const source = "Take 1 tablet now. Retake 2 tablets at 18:00 if pulse is below 60";
  for (const dosage of views(source, options)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[1].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    const allowed = { ...query, evaluateCondition: () => true };
    const withheld = { ...query, evaluateCondition: () => false };
    expect(nextDueDoses(dosage, allowed).slice(0, 2)).toEqual([immediate, "2027-01-01T18:00:00+00:00"]);
    expect(nextDueDoses(dosage, withheld)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...allowed, dosage }).totalUnits).toBe(9);
    expect(calculateTotalUnits({ ...withheld, dosage }).totalUnits).toBe(1);
  }
});

it.each([enRepeat, blood, bare])("keeps a date list on the indicated action in %s", head => {
  const dates = "on 2 January 2027 and 3 January 2027";
  for (const dosage of views(head + dates + " PRN")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax!.instructionGraph!.actions[0].args.slice(-3)).toMatchObject([
      { role: "time", coding: { code: "BID" } },
      { role: "time", relation: "on", text: dates },
      { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (head === blood) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([[false, false], [true, false], [true, true]])(
  "respects registered Amount %s and Dose %s with separate onset and course", (acceptsAmount, definesDose) => {
    const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
      realizer: "relation-duration" as const, acceptsAmount, definesDose };
    const source = lead + "retake 2 tablets twice daily from day 2 for 3 days PRN";
    for (const dosage of views(source, { instructionActionMap: { retake } })) {
      const stages = importCanonicalCourse(dosage).stages;
      const rows = stages[0].administrations.slice();
      for (let i = 1; i < stages.length; i++) rows.push(...stages[i].administrations);
      expect(rows).toHaveLength(definesDose ? 2 : 1);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      if (definesDose) {
        expect(rows[1].asNeeded).toBe(true);
        expect(rows[1].schedule?.recurrence?.frequency).toBe(2);
        expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 13, quantityKind: "maximum" });
      } else {
        expect(rows[0].syntax!.instructionGraph!.actions[0].args).toMatchObject([
          { role: acceptsAmount ? "amount" : "object" }, { role: "time", text: "twice daily" },
          { role: "time", text: "from day 2" }, { role: "duration", text: "for 3 days" },
          { role: "manner", text: "PRN" }
        ]);
        expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      }
    }
  }
);

it.each([
  ["2 blood tests", "from week 2", "if vomiting"],
  ["2 blood tests", "from day 2", "if needed"],
  ["2 blood tests", "from 2 January 2027", "if vomiting"],
  ["the dose", "from day 2", "if vomiting"]
])("keeps the course on repeat %s twice daily %s for 3 days %s", (object, origin, predicate) => {
  const source = lead + "repeat " + object + " twice daily " + origin + " for 3 days " + predicate;
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.asNeeded).toBeFalsy();
    expect(graph.actions[0].args).toMatchObject([
      { role: "object", text: object }, { role: "time", coding: { code: "BID" } },
      { role: "time", text: origin }, { role: "duration", quantity: { value: 3, unit: "d" } }
    ]);
    expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(predicate);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (object === "the dose") expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each([false, true])("keeps the guarded calendar on a registered procedure accepting amounts %s", acceptsAmount => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount, definesDose: false };
  const source = lead + "retake 2 tablets twice daily from day 2 for 3 days if vomiting";
  for (const dosage of views(source, { instructionActionMap: { retake } })) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions[0].args).toMatchObject([
      { role: acceptsAmount ? "amount" : "object" }, { role: "time", text: "twice daily" },
      { role: "time", text: "from day 2" }, { role: "duration", text: "for 3 days" }
    ]);
    expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (acceptsAmount) expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("preserves the separately planned dose and its course in the absence of a guard", () => {
  for (const dosage of views(enRepeat + "from day 2 for 3 days")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[1].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[1].asNeeded).toBeFalsy();
    expect(rows[1].schedule?.recurrence?.frequency).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(13);
  }
});

const thNow = "กิน 1 เม็ดทันที, ";
const enDated = lead + "repeat 2 tablets ", thDated = thNow + "กินซ้ำ 2 เม็ด ";
it.each([
  [enDated, "on 2 January", "2027-01-02"],
  [enDated, "on January 2", "2027-01-02"],
  [enDated, "on 2027-01-02", "2027-01-02"],
  [enDated, "from 2 January", "2027-01-02/.."],
  [enDated, "until 2 January", "../2027-01-02"],
  [lead + "repeat ", "on 2 January", "2027-01-02"],
  [lead + "repeat the dose ", "on 2 January", "2027-01-02"],
  [thDated, "วันที่ 2 มกราคม 2570", "2027-01-02"],
  [thDated, "วันที่ 2 ม.ค.", "2027-01-02"],
  [thNow + "กินซ้ำ ", "วันที่ 2 ม.ค.", "2027-01-02"]
])("retains an indicated date without adding a frequency in %s%s", (prefix, date, normalized) => {
  for (const dosage of views(prefix + date + " PRN", reference)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.schedule?.explicitEvents?.length ?? 0).toBe(0);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    if (prefix === enDated || prefix === thDated)
      expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args.slice(-2)).toMatchObject([
      { role: "time", text: date, normalized, authoredPhrase: true },
      { role: "manner", text: "PRN", asNeeded: true }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  [enDated, "from day 2", 1],
  [enDated, "week 2 onwards", 7],
  [thDated, "สัปดาห์ที่ 2 เป็นต้นไป", 7]
] as const)("retains only the authored repeat offset in %s%s", (prefix, text, value) => {
  for (const dosage of views(prefix + text + " PRN")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.onsetDays ?? 0).toBe(0);
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time", text, quantity: { value, unit: "d" } }, { role: "manner", asNeeded: true }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([[enDated, "on 2 January", "if vomiting"], [thDated, "วันที่ 2 มกราคม", "หากอาเจียน"]])
("keeps the stated predicate on the dated repeat in %s%s %s", (prefix, date, guard) => {
  for (const dosage of views(prefix + date + " " + guard, reference)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
    expect(row.asNeeded).toBeFalsy();
    expect(graph.actions[0].args).toMatchObject([{ role: "amount" }, { role: "time", text: date }]);
    expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("if vomiting");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([false, true])("respects a dated procedure accepting amounts %s", acceptsAmount => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount, definesDose: false };
  const options = { ...reference, instructionActionMap: { retake } };
  for (const dosage of views(lead + "retake 2 tablets on 2 January PRN", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: acceptsAmount ? "amount" : "object", text: "2 tablets" },
      { role: "time", text: "on 2 January" }, { role: "manner", asNeeded: true }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (acceptsAmount) expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
});

it("keeps both indicated choices when the first date precedes its cadence", () => {
  for (const dosage of views(enDated + "on 2 January twice daily PRN or repeat 1 tablet daily PRN", reference)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.syntax!.instructionGraph!.actions[0].args.map(a => a.text)))
      .toEqual([["2 tablets", "twice daily", "on 2 January", "PRN"], ["1 tablet", "daily", "PRN"]]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(choice);
  }
});

// A point can refine a dependent repeat without becoming an event
// on the preceding dose. Calendar resolution and supply are separate.
it.each([
  [lead + "repeat ", "at 08:00", "on 31 February 2027", " PRN", ""],
  [lead + "repeat ", "at 08:00", "on 31 February 2027", " if vomiting", ""],
  [lead + "repeat ", "at 08:00", "on 31 February 2027", "", ""],
  [lead + "repeat ", "at 08:00", "on 2 January 2027", "", "2027-01-02"],
  [enDated, "at 08:00", "on 2 January 2027", " PRN", "2027-01-02"],
  [enDated, "at 08:00", "on 2 or 3 January 2027", "", ""],
  [enDated, "at 08:00 or 18:00", "on 31 February 2027", " PRN", ""],
  [enDated, "at 08:00 and 18:00", "on 31 February 2027", " if vomiting", ""],
  [lead + "repeat 2 blood tests ", "at 08:00", "on 2 January 2027", " PRN", "2027-01-02"],
  [thDated, "เวลา 08:00", "วันที่ 31 กุมภาพันธ์ 2570", " หากอาเจียน", ""],
  [thDated, "เวลา 08:00", "วันที่ 28 กุมภาพันธ์ 2570", " เมื่อจำเป็น", "2027-02-28"]
])("selects both point and date on %s%s %s%s", (prefix, point, day, guard, iso) => {
  const clocks = point.includes(" or ") ? ["08:00 or 18:00"] : point.includes(" and ") ? ["08:00", "18:00"] : ["08:00"];
  for (const order of [point + " " + day, day + " " + point]) {
    for (const dosage of views(prefix + order + guard, reference)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
      expect(row.amounts?.[0].quantity?.value).toBe(1);
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.explicitEvents?.length ?? 0).toBe(0);
      expect(graph.actions).toHaveLength(1);
      const action = graph.actions[0];
      expect(action.predicate.lemma).toBe("repeat");
      const times = action.args.filter(arg => arg.role === "time");
      expect(times.map(arg => arg.text)).toEqual([day, ...clocks]);
      expect(times[0].authoredPhrase).toBe(true);
      expect(times[0].normalized).toBe(iso || undefined);
      if (guard === " PRN") expect(action.args.find(arg => arg.role === "manner")).toMatchObject({ asNeeded: true });
      else if (guard) expect(graph.relations?.find(r => r.kind === (guard === " เมื่อจำเป็น" ? "when" : "if")))
        .toMatchObject({ toActionIndex: 0 });
      const label = formatSig(dosage, "long", { locale: prefix === thDated ? "th" : "en", realizationMode: "normalized" });
      expect(label.split(day)).toHaveLength(2);
      expect(label.split("08:00")).toHaveLength(2);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (prefix.includes("blood tests")) {
        expect(action.args[0]).toMatchObject({ role: "object", text: "2 blood tests" });
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
      } else expect(() => calculateTotalUnits({ dosage, ...query }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});
