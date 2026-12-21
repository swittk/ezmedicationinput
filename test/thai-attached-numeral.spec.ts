import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { lexInput } from "../src/lexer/lex";
import { thaiWordSegmenter } from "../src/lexer/locales/th";

function readings(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)].map(input => {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const members = [];
    for (const stage of course.stages) members.push(...stage.administrations);
    return { input, members };
  });
}

it.each([
  ["รอ5 นาที", "wait", "5 นาที", { value: 5, unit: "min" }],
  ["รอ๕ นาที", "wait", "๕ นาที", { value: 5, unit: "min" }],
  ["รอ5นาที", "wait", "5นาที", { value: 5, unit: "min" }],
  ["Wait 5 minutes", "wait", "5 minutes", { value: 5, unit: "min" }],
  ["รอ๕ถึง๑๐ นาที", "wait", "๕ถึง๑๐ นาที", { range: { low: 5, high: 10 }, unit: "min" }],
  ["Wait 5 to 10 minutes", "wait", "5 to 10 minutes", { range: { low: 5, high: 10 }, unit: "min" }],
  ["รอ5-10 นาที", "wait", "5-10 นาที", { range: { low: 5, high: 10 }, unit: "min" }],
  ["ทิ้งไว้5 นาที", "leave", "5 นาที", { value: 5, unit: "min" }],
  ["Leave for 5 minutes", "leave", "5 minutes", { value: 5, unit: "min" }],
  ["กลั้นหายใจ10 วินาที", "hold", "10 วินาที", { value: 10, unit: "s" }]
] as const)("retains the measured procedure and its source span in %s", (source, lemma, text, quantity) => {
  const start = source.indexOf(text);
  for (const { members } of readings(source)) {
    expect(members).toHaveLength(1);
    const actions = members[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(action => action.predicate.lemma)).toEqual([lemma]);
    expect(actions?.[0].args.find(arg => arg.role === "duration")).toMatchObject({
      text, quantity, span: { start, end: start + text.length }
    });
  }
});

it("keeps the wait and the subsequent left-eye dose separate", () => {
  for (const { members } of readings("รอ5 นาที แล้วหยอดตาซ้าย1 หยด")) {
    expect(members).toMatchObject([
      { syntax: { instructionGraph: { actions: [{ predicate: { lemma: "wait" },
        args: [{ role: "duration", quantity: { value: 5, unit: "min" } }] }] } } },
      { method: { text: "Instill" }, target: { text: "left eye" }, route: { text: "ophthalmic" },
        amounts: [{ quantity: { value: 1, unit: "drop" } }] }
    ]);
  }
});

it.each([
  ["รับประทาน1/2 เม็ด วันละ2 ครั้ง", 0.5],
  ["รับประทาน๑/๒เม็ด วันละ๒ ครั้ง", 0.5],
  ["รับประทาน๑.๕ เม็ด วันละ๒ ครั้ง", 1.5],
  ["รับประทานครั้งละ๑ ๑/๒ เม็ด วันละ๒ ครั้ง", 1.5],
  ["รับประทาน1 1/4 เม็ด วันละ2 ครั้ง", 1.25],
  ["Take 1/2 tablet twice daily", 0.5]
] as const)("keeps the complete tablet amount and frequency in %s", (source, value) => {
  for (const { members } of readings(source)) {
    expect(members).toMatchObject([{ method: { text: "Take" }, amounts: [{ quantity: { value, unit: "tab" } }],
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: "d" } } }]);
  }
});

it.each([
  ["รับประทาน1 1/2 เม็ด ก่อนนอน", "1 1/2"],
  ["รับประทาน๑ ๑/๒เม็ดก่อนนอน", "๑ ๑/๒"],
  ["รับประทาน 1 1/2 เม็ด ก่อนนอน", "1 1/2"],
  ["Take 1 1/2 tablets at bedtime", "1 1/2"]
])("keeps the whole tablet with its half in %s", (source, numeral) => {
  const start = source.indexOf(numeral);
  expect(lexInput(source).find(token => token.sourceStart === start)).toMatchObject({
    sourceText: numeral, sourceEnd: start + numeral.length, value: 1.5
  });
  const from = "2027-01-04T00:00:00Z";
  for (const { input, members } of readings(source)) {
    expect(members).toMatchObject([{ method: { text: "Take" }, amounts: [{ quantity: { value: 1.5, unit: "tab" } }],
      schedule: { recurrence: { anchors: ["HS"] } } }]);
    expect(calculateTotalUnits({ dosage: input, orderedAt: from, from, timeZone: "UTC",
      durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "21:00" } }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it("keeps the whole measured volume on Measure", () => {
  for (const { members } of readings("ตวงยา1 1/2 มล.")) {
    const quantity = { value: 1.5, unit: "mL" };
    expect(members).toMatchObject([{ amounts: [{ quantity }] }]);
    const actions = members[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(action => action.predicate.lemma)).toEqual(["measure"]);
    expect(actions?.[0].args.find(arg => arg.role === "amount")).toMatchObject({ text: "1 1/2 มล", quantity });
  }
});

it.each([
  ["รับประทาน1/2ถึง2 เม็ด ก่อนนอน", 0.5, 2],
  ["รับประทาน1 1/2 ถึง2 เม็ด ก่อนนอน", 1.5, 2],
  ["รับประทาน๑ถึง๒ ๑/๒ เม็ด ก่อนนอน", 1, 2.5],
  ["รับประทาน๑/๒ถึง๓/๔ เม็ด ก่อนนอน", 0.5, 0.75],
  ["รับประทาน๑/๒-๑ เม็ด ก่อนนอน", 0.5, 1],
  ["รับประทาน1/2 ถึง 3/4 เม็ด ก่อนนอน", 0.5, 0.75],
  ["รับประทาน1-1 1/2 เม็ด ก่อนนอน", 1, 1.5],
  ["รับประทาน1 1/2 ถึง 2 เม็ด ก่อนนอน", 1.5, 2],
  ["Take 1/2 to 1 tablet at bedtime", 0.5, 1]
] as const)("retains both tablet endpoints in %s", (source, low, high) => {
  for (const { members } of readings(source)) {
    expect(members).toMatchObject([{ method: { text: "Take" },
      amounts: [{ range: { low: { value: low, unit: "tab" }, high: { value: high, unit: "tab" } } }],
      schedule: { recurrence: { anchors: ["HS"] } } }]);
  }
});

it("preserves the endpoints and interval when the first number adjoins the verb", () => {
  for (const { members } of readings("รับประทาน1-2 เม็ด ทุก6 ชั่วโมง")) {
    expect(members).toMatchObject([{ method: { text: "Take" },
      amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
      schedule: { recurrence: { period: 6, periodUnit: "h" } } }]);
  }
});

it.each(["ก่อนนอน7คืน", "ก่อนนอน๗ คืน", "ก่อนนอน 7คืน"])("counts exactly seven bedtime doses for %s", timing => {
  const from = "2026-12-01T00:00:00Z";
  const query = { orderedAt: from, from, timeZone: "UTC", limit: 10, eventClock: { HS: "21:00" } };
  for (const { input, members } of readings("สอดยา 1 เม็ด ทางช่องคลอด " + timing)) {
    expect(members).toMatchObject([{ method: { text: "Insert" }, route: { text: "vaginal" },
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { anchors: ["HS"], courseLength: { value: 7 } } } }]);
    expect(nextDueDoses(input, query)).toEqual(Array.from({ length: 7 }, (_, i) =>
      `2026-12-0${i + 1}T21:00:00+00:00`));
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("keeps an interval distinct from an uncounted night anchor", () => {
  for (const { members } of readings("กิน 1 เม็ด ทุก2คืน")) {
    expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["NIGHT"], period: 2, periodUnit: "d" });
    expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
  }
  for (const { members } of readings("กิน 1 เม็ด ตอนกลางคืน")) {
    const repeat = members[0].schedule?.recurrence;
    expect(repeat?.anchors).toEqual(["NIGHT"]);
    expect(repeat?.period).toBeUndefined();
    expect(repeat?.courseLength).toBeUndefined();
  }
});

it("requires a recognized term and unit around a trailing numeral", () => {
  for (const source of ["ซอร์บิกซ์5 เม็ด", "ล็อต7 คืน", "รอ5 หมายเลข", "รอ5",
    "รุ่น5 1/2 เม็ด", "รับประทาน5 1/2 หมายเลข"]) {
    const tokens = lexInput(source, { locale: "th" });
    expect(tokens.some(token => /[ก-๙][57]$/u.test(token.original))).toBe(true);
    expect(tokens.some(token => token.value === 5 || token.value === 7)).toBe(false);
  }
});

it("recovers a phrase after the product only when the complete phrase is present", () => {
  function segment(words: string[]) {
    let index = 0;
    const split = thaiWordSegmenter(() => words.map(segment => {
      const part = { segment, index };
      index += segment.length;
      return part;
    }));
    return Array.from(split(words.join("")));
  }
  expect(segment(["กิน", "ยาค", "รั้ง", "ละ1"])).toEqual(segment(["กิน", "ยา", "ครั้ง", "ละ1"]));
  expect(segment(["ยาค", "รั้ง", "ถัด", "ไป"]).map(p => p.segment)).toEqual(["ยาค", "รั้ง", "ถัด", "ไป"]);
  expect(lexInput("กินยาครั้งเดียว 1 เม็ด").map(t => t.canonical)).toEqual(["take", "once", undefined, "tab"]);
});

it("retains separate source spans for the product, per-dose marker and attached fraction", () => {
  const tokens = lexInput("รับประทานยาครั้งละ1/2 เม็ด");
  expect(tokens.slice(0, 3)).toMatchObject([
    { canonical: "take", sourceText: "รับประทานยา", sourceStart: 0, sourceEnd: 11 },
    { canonical: "per-dose", sourceText: "ครั้งละ", sourceStart: 11, sourceEnd: 18 },
    { value: 0.5, sourceText: "1/2", sourceStart: 18, sourceEnd: 21 }
  ]);
});

it.each([
  "รับประทานยาครั้งละ1/2 เม็ด วันละ 2 ครั้ง",
  "รับประทานยาครั้งละ๑/๒ เม็ด วันละ ๒ ครั้ง",
  "รับประทานยา ครั้งละ1/2 เม็ด วันละ 2 ครั้ง",
  "Take 1/2 tablet twice daily"
])("keeps the half-tablet dose separate from the daily count in %s", source => {
  const from = "2027-01-04T00:00:00Z";
  for (const { input, members } of readings(source)) {
    expect(members).toMatchObject([{ method: { text: "Take" }, route: { text: "by mouth" },
      amounts: [{ quantity: { value: 0.5, unit: "tab" } }],
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: "d" } } }]);
    expect(calculateTotalUnits({ dosage: input, orderedAt: from, from, timeZone: "UTC",
      durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it.each([
  ["กินยาครั้งละ1 เม็ด วันละ2 ครั้ง เช้าเย็น หลังอาหาร", "Take", 1, "tab", { frequency: 2, anchors: ["PCM", "PCV"] }],
  ["รับประทานยาครั้งละ1 1/2 เม็ด ก่อนนอน", "Take", 1.5, "tab", { anchors: ["HS"] }],
  ["พ่นยาครั้งละ2 พัฟ วันละ 2 ครั้ง", "Spray", 2, "puff", { frequency: 2, period: 1, periodUnit: "d" }],
  ["หยอดยาครั้งละ1 หยด ตาซ้าย ก่อนนอน", "Instill", 1, "drop", { anchors: ["HS"] }]
] as const)("retains the per-dose amount and timing in %s", (source, method, value, unit, recurrence) => {
  for (const { members } of readings(source)) {
    expect(members).toMatchObject([{ method: { text: method }, amounts: [{ quantity: { value, unit } }],
      schedule: { recurrence } }]);
    if (method === "Instill") expect(members[0].target?.text).toBe("left eye");
  }
});

it.each([
  "กิน 1 เม็ด ทุกๆ6 ชั่วโมง", "กิน 1 เม็ด ทุกๆ 6 ชั่วโมง", "กิน 1 เม็ด ทุก ๆ๖ ชั่วโมง",
  "กิน 1 เม็ด ทุก ๆ 6 ชั่วโมง", "กิน 1 เม็ด ทุกๆ6ชั่วโมง", "กิน 1 เม็ด ทุก6 ชั่วโมง",
  "Take 1 tablet every 6 hours"
])("preserves the six-hour interval in %s", source => {
  const from = "2027-01-04T00:00:00Z";
  for (const { input, members } of readings(source)) {
    expect(members).toMatchObject([{ amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { period: 6, periodUnit: "h" } } }]);
    expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 4 }))
      .toEqual(["00", "06", "12", "18"].map(hour => `2027-01-04T${hour}:00:00+00:00`));
  }
});

it.each([
  ["ทุกๆ 15 นาที", { period: 15, periodUnit: "min" }],
  ["ทุกๆ6-8 ชั่วโมง", { period: 6, periodMax: 8, periodUnit: "h" }],
  ["ทุกๆวัน", { frequency: 1, period: 1, periodUnit: "d" }],
  ["ทุก ๆ2 วัน", { period: 2, periodUnit: "d" }],
  ["ทุกๆ 2 สัปดาห์", { period: 2, periodUnit: "wk" }]
] as const)("retains the authored interval and unit in %s", (interval, recurrence) => {
  for (const { members } of readings("กิน 1 เม็ด " + interval)) {
    expect(members).toMatchObject([{ amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence } }]);
  }
});

it("keeps the interval on the left eye and the PRN status on a conditional dose", () => {
  for (const { members } of readings("หยอดตาซ้าย1 หยด ทุกๆ4 ชั่วโมง")) {
    expect(members).toMatchObject([{ target: { text: "left eye" }, amounts: [{ quantity: { value: 1, unit: "drop" } }],
      schedule: { recurrence: { period: 4, periodUnit: "h" } } }]);
  }
  for (const { members } of readings("กิน 1 เม็ด ทุกๆ 4 ชั่วโมง เมื่อปวด")) {
    expect(members).toMatchObject([{ asNeeded: true, amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { period: 4, periodUnit: "h" } } }]);
  }
});

it("keeps the iteration mark on its registered word and requires a unit for an attached number", () => {
  expect(lexInput("กิน 1 เม็ด ทุก ๆ๖ ชั่วโมง").slice(3, 5)).toMatchObject([
    { canonical: "every", sourceText: "ทุก ๆ", sourceStart: 11, sourceEnd: 16 },
    { value: 6, sourceText: "๖", sourceStart: 16, sourceEnd: 17 }
  ]);
  expect(lexInput("ทาบาง ๆ วันละ 2 ครั้ง")[1]).toMatchObject({ canonical: "thinly", sourceText: "บาง ๆ" });
  for (const source of ["กิน 1 เม็ด ทุก ๆ6 หมายเลข", "กิน 1 เม็ด ๆ6 ชั่วโมง"]) {
    expect(lexInput(source).some(t => t.value === 6)).toBe(false);
    for (const { members } of readings(source)) expect(members[0].schedule?.recurrence).toBeUndefined();
  }
});

it.each([
  ["กลั้นหายใจไว้10 วินาที", "หายใจไว้", "10 วินาที", { value: 10, unit: "s" }],
  ["กลั้นหายใจไว้ 10 วินาที", "หายใจไว้", "10 วินาที", { value: 10, unit: "s" }],
  ["กลั้นหายใจไว้๑๐ วินาที", "หายใจไว้", "๑๐ วินาที", { value: 10, unit: "s" }],
  ["กลั้นหายใจไว้5-10 วินาที", "หายใจไว้", "5-10 วินาที", { range: { low: 5, high: 10 }, unit: "s" }],
  ["กลั้นหายใจ10 วินาที", "หายใจ", "10 วินาที", { value: 10, unit: "s" }],
  ["Hold your breath for 10 seconds", "your breath", "for 10 seconds", { value: 10, unit: "s" }]
] as const)("keeps the breath object and the hold duration separate in %s", (source, object, text, quantity) => {
  const span = (part: string) => ({ start: source.indexOf(part), end: source.indexOf(part) + part.length });
  for (const { members } of readings(source)) {
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "hold" }, args: [
      { role: "object", conceptId: "breath", text: object, span: span(object) },
      { role: "duration", text, quantity, span: span(text) }
    ] }]);
    expect(members[0].schedule?.recurrence).toBeUndefined();
  }
});

it("retains twice-daily actuations alongside the breath hold", () => {
  const from = "2027-01-04T00:00:00Z";
  for (const { input, members } of readings("สูดพ่น 2 กด วันละ 2 ครั้ง กลั้นหายใจไว้10 วินาที")) {
    expect(members).toMatchObject([{ method: { text: "Inhale" }, amounts: [{ quantity: { value: 2, unit: "actuation" } }],
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: "d" } },
      syntax: { instructionGraph: { actions: [{ predicate: { lemma: "hold" }, args: [
        { role: "object", conceptId: "breath" }, { role: "duration", quantity: { value: 10, unit: "s" } }
      ] }] } } }]);
    expect(calculateTotalUnits({ dosage: input, orderedAt: from, from, timeZone: "UTC",
      durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 28, unit: "actuation" });
  }
});

it("retains negative force and restricts the boundary to the full breath expression", () => {
  for (const { members } of readings("ห้ามกลั้นหายใจไว้10 วินาที")) {
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "hold" },
      polarity: "negate", args: [{ conceptId: "breath" }, { role: "duration", quantity: { value: 10, unit: "s" } }] }]);
  }
  expect(lexInput("ปิดตาไว้5 นาที").some(t => t.value === 5 || t.canonical === "breath")).toBe(false);
});

it.each([
  ["ล้างมือด้วยสบู่30 วินาที", "มือ", "สบู่", "30 วินาที", { value: 30, unit: "s" }],
  ["ล้างมือด้วยสบู่๓๐ วินาที", "มือ", "สบู่", "๓๐ วินาที", { value: 30, unit: "s" }],
  ["ล้างมือด้วยสบู่ 30 วินาที", "มือ", "สบู่", "30 วินาที", { value: 30, unit: "s" }],
  ["ล้างมือด้วยน้ำสบู่30 วินาที", "มือ", "น้ำสบู่", "30 วินาที", { value: 30, unit: "s" }],
  ["ล้างมือด้วยสบู่20-30 วินาที", "มือ", "สบู่", "20-30 วินาที", { range: { low: 20, high: 30 }, unit: "s" }],
  ["ล้างแผลด้วยสบู่1 นาที", "แผล", "สบู่", "1 นาที", { value: 1, unit: "min" }],
  ["ล้างแผลด้วยน้ำเกลือ๕ นาที", "แผล", "น้ำเกลือ", "๕ นาที", { value: 5, unit: "min" }],
  ["ล้างแผลด้วยน้ำเกลือ5-10 นาที", "แผล", "น้ำเกลือ", "5-10 นาที", { range: { low: 5, high: 10 }, unit: "min" }],
  ["Wash hands with soap for 30 seconds", "hands", "soap", "for 30 seconds", { value: 30, unit: "s" }]
] as const)("preserves the wash site, substance and elapsed time in %s", (source, site, substance, duration, quantity) => {
  const span = (part: string) => ({ start: source.indexOf(part), end: source.indexOf(part) + part.length });
  for (const { members } of readings(source)) {
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", text: site, span: span(site) },
      { role: "substance", text: substance, span: span(substance) },
      { role: "duration", text: duration, span: span(duration), quantity }
    ] }]);
    expect(members[0].amounts?.length ?? 0).toBe(0);
    expect(members[0].schedule?.recurrence).toBeUndefined();
  }
});

it("retains the wash prohibition and requires a unit for the numeral", () => {
  for (const { members } of readings("ห้ามล้างมือด้วยสบู่30 วินาที")) {
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" },
      polarity: "negate", args: [{ role: "site" }, { role: "substance", text: "สบู่" },
        { role: "duration", quantity: { value: 30, unit: "s" } }] }]);
  }
  expect(lexInput("สบู่30 หมายเลข").some(t => t.value === 30)).toBe(false);
});

it.each([
  ["ล้างมือด้วยสบู่30 วินาที แล้วทา 1 กรัม วันละครั้ง", "มือ", "สบู่", { value: 30, unit: "s" }, 1],
  ["ล้างแผลด้วยน้ำเกลือ5 นาที แล้วทา 1 กรัม วันละ 2 ครั้ง", "แผล", "น้ำเกลือ", { value: 5, unit: "min" }, 2]
] as const)("retains the daily application after the wash in %s", (source, site, substance, quantity, frequency) => {
  for (const { members } of readings(source)) {
    expect(members).toMatchObject([{ method: { text: "Apply" }, amounts: [{ quantity: { value: 1, unit: "g" } }],
      schedule: { recurrence: { frequency, period: 1, periodUnit: "d" } },
      syntax: { instructionGraph: { actions: [{ predicate: { lemma: "wash" }, args: [
        { role: "site", text: site }, { role: "substance", text: substance },
        { role: "duration", quantity }
      ] }] } } }]);
    expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
  }
});

it.each(["ผสมในน้ำเกลือ50 มล.", "ผสมในน้ำเกลือ 50 มล."])("keeps the saline volume on the mixing substance in %s", source => {
  for (const { members } of readings(source)) {
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "mix" },
      args: [{ role: "substance", text: source.slice("ผสมใน".length, -1), quantity: { value: 50, unit: "mL" } }] }]);
    expect(members[0].target).toBeUndefined();
    expect(members[0].amounts?.length ?? 0).toBe(0);
  }
});

it.each(["น้ำเกลือ0.9%", "น้ำเกลือ 0.9%"])("keeps the concentration in the wash substance %s", substance => {
  for (const { members } of readings(`ล้างแผลด้วย${substance} วันละ 2 ครั้ง`)) {
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" },
      args: [{ role: "site", text: "แผล" }, { role: "substance", text: substance }] }]);
    expect(members[0].amounts?.length ?? 0).toBe(0);
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  }
});

it.each([
  "หยอดตาซ้าย1ถึง2 หยด ทุก6ถึง8 ชั่วโมง นาน5ถึง7 วัน",
  "Instill 1 to 2 drops in the left eye every 6 to 8 hours for 5 to 7 days",
])("retains each range with its original unit in %s", source => {
  for (const { members } of readings(source)) {
    expect(members).toMatchObject([{
      method: { text: "Instill" }, target: { text: "left eye" },
      amounts: [{ range: { low: { value: 1, unit: "drop" }, high: { value: 2, unit: "drop" } } }],
      schedule: { recurrence: { period: 6, periodMax: 8, periodUnit: "h",
        courseLengthRange: { low: { value: 5 }, high: { value: 7 } } } }
    }]);
    const bounds = members[0].schedule?.recurrence?.courseLengthRange;
    expect(bounds?.low?.code ?? bounds?.low?.unit).toBe("d");
    expect(bounds?.high?.code ?? bounds?.high?.unit).toBe("d");
  }
});

it.each(["รุ่น1ถึง2 เม็ด", "รอ5ถึง10 หมายเลข", "รอถึง5 นาที"])(
  "does not create a measured range from %s", source => {
    const tokens = lexInput(source);
    expect(tokens.some(t => t.original === "ถึง")).toBe(false);
    const parsed = parseSig(source);
    for (const stage of parsed.meta.canonical.course!.stages) for (const a of stage.administrations) {
      expect(a.amounts?.some(v => v.range)).not.toBe(true);
      for (const action of a.syntax?.instructionGraph?.actions ?? [])
        expect(action.args.some(arg => arg.quantity?.range)).toBe(false);
    }
  }
);
