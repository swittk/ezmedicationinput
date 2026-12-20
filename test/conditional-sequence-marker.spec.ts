import { expect, it } from "vitest";
import { formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}
const en = { locale: "en", realizationMode: "normalized" } as const;
const th = { locale: "th", realizationMode: "normalized" } as const;
const from = "2027-01-01T00:00:00Z";

it("keeps each sequence marker on the external relation but outside the selected rash condition", () => {
  for (const [prefix, predicate, command, english, thai] of [
    ["If rash then", "rash", " call your doctor", "If rash, call your doctor.", "ถ้ามีผื่นให้โทรติดต่อแพทย์ของคุณ."],
    ["If rash, then", "rash", " call your doctor", "If rash, call your doctor.", "ถ้ามีผื่นให้โทรติดต่อแพทย์ของคุณ."],
    ["ถ้ามีผื่นแล้ว", "มีผื่น", "โทรหาแพทย์", "If rash, call doctor.", "ถ้ามีผื่นให้โทรติดต่อแพทย์."],
    ["ถ้ามีผื่น, แล้ว", "มีผื่น", "โทรหาแพทย์", "If rash, call doctor.", "ถ้ามีผื่นให้โทรติดต่อแพทย์."],
    ["ถ้ามีผื่นแล้ว", "มีผื่น", "ห้ามขับรถ", "If rash, do not drive.", "ถ้ามีผื่นห้ามขับรถ."]
  ]) {
    const source = prefix + command;
    for (const input of views(source)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      const start = source.indexOf(predicate);
      expect(course.instruction).toBe(source);
      expect(graph?.relations?.[0]).toMatchObject({
        kind: "if", toActionIndex: 0, text: prefix, span: { start: 0, end: prefix.length },
        condition: { text: predicate, coding: { code: "271807003" }, span: { start, end: start + predicate.length } }
      });
      expect(graph?.connectorSpans?.[0]?.end).toBe(prefix.length);
      expect(formatSig(input, "long", en)).toBe(english);
      expect(formatSig(input, "long", th)).toBe(thai);
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
      expect(input).toStrictEqual(before);
    }
  }
});

it("preserves the separate clock, disjunction and subsequent action in guarded calls", () => {
  for (const [source, english, thai] of [
    ["If rash after dialysis then call your doctor.", "If rash after dialysis, call your doctor.",
      "ถ้ามีผื่นหลังการฟอกไตให้โทรติดต่อแพทย์ของคุณ."],
    ["If dizziness or nausea then call your doctor.", "If dizziness or nausea, call your doctor.",
      "ถ้าเวียนศีรษะ หรือ คลื่นไส้ให้โทรติดต่อแพทย์ของคุณ."],
    ["If rash then call your doctor, then wash your hands.", "If rash, call your doctor, then wash your hands.",
      "ถ้ามีผื่นให้โทรติดต่อแพทย์ของคุณ จากนั้นล้างมือของคุณ."],
    ["Unless dizzy then call the clinic.", "Unless dizzy, call the clinic.", "เว้นแต่เวียนศีรษะให้โทรติดต่อคลินิก."]
  ]) for (const input of views(source)) {
    expect(formatSig(input, "long", en)).toBe(english);
    expect(formatSig(input, "long", th)).toBe(thai);
  }
});

it("keeps the unregistered qualification and an unrelated imperative sequence intact", () => {
  for (const input of views("If itchy rash then call your doctor.")) {
    expect(formatSig(input, "long", th)).toContain("itchy rash");
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
  for (const input of views("Call your doctor then wash hands.")) {
    expect(formatSig(input, "long", en)).toBe("Call your doctor; then wash hands.");
    expect(formatSig(input, "long", th)).toBe("โทรติดต่อแพทย์ของคุณ จากนั้นล้างมือ.");
  }
});

it("keeps no driving under its condition and the duration on a separate bedtime warning", () => {
  for (const input of views("If rash then no driving.")) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "drive" }, polarity: "negate" }]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { text: "rash" } }]);
    expect(formatSig(input, "long", en)).toBe("If rash, no driving.");
    expect(formatSig(input, "long", th)).toBe("ถ้ามีผื่นห้ามขับรถ.");
  }

  for (const input of views("Take 1 tablet at bedtime. No driving for 8 hours.")) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "drive" }, polarity: "negate",
      args: [{ role: "duration", quantity: { value: 8, unit: "h" } }] }]);
    expect(formatSig(input, "long", th)).toContain("ห้ามขับรถเป็นเวลา 8 ชั่วโมง");
    expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 }))
      .toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
  }
});

it("keeps an activity description off the medication schedule and preserves a separate warning", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  for (const input of views("Driving every 12 hours.")) {
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(formatSig(input, "long", en)).toBe("Driving every 12 hours.");
  }
  for (const input of views("Take 1 tablet at bedtime. Driving after use is not recommended.")) {
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    expect(formatSig(input, "long", en)).toBe("Take 1 tablet orally at bedtime. Driving after use is not recommended.");
    expect(formatSig(input, "long", th)).toContain("Driving after use is not recommended.");
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
  for (const input of views("No driving cars.")) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "drive" }, polarity: "negate" }]);
  }
});

it("keeps a negative activity list together without dosing its measured member", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  const warning = "No smoking or taking 1 tablet daily.";
  for (const input of views(warning)) {
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(formatSig(input, "long", en)).toBe(warning);
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
  for (const input of views(warning + " Take 2 capsules at bedtime.")) {
    expect(formatSig(input, "long", en)).toBe(warning + " Take 2 capsules orally at bedtime.");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
  }
  for (const input of views("No smoking or driving if dizzy, take 1 tablet daily.")) {
    expect(formatSig(input, "long", en)).toBe("No smoking or driving if dizzy. Take 1 tablet orally once daily.");
  }
});

it("keeps a nominal prohibition through a second activity and closes it before an independent call", () => {
  for (const input of views("No water or driving and call the clinic.")) {
    expect(formatSig(input, "long", en)).toBe("No water; do not drive; call the clinic.");
    expect(formatSig(input, "long", th)).toBe("ห้ามดื่มน้ำ; ห้ามขับรถ. โทรติดต่อคลินิก.");
  }
});

it("keeps the cadence on a prohibited activity beside a different prescribed dose", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  const warning = "No water or taking 1 tablet daily.";
  for (const input of views(warning)) {
    expect(formatSig(input, "long", th)).toBe("ห้ามดื่มน้ำ; ห้ามรับประทาน 1 เม็ดวันละครั้ง.");
    expect(nextDueDoses(input, query)).toEqual([]);
  }
  const dose = "Take 2 capsules at bedtime.";
  for (const source of [warning + " " + dose, dose + " " + warning]) {
    for (const input of views(source)) {
      expect(formatSig(input, "short", en)).toBe("2 cap PO HS");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    }
  }
});

it("keeps the measured alternative and its timing inside an unresolved prohibition", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  const warning = "Do not smoke or take 1 tablet daily.";
  for (const source of [warning, "Do not smoke or take 1 tablet at bedtime."]) {
    for (const input of views(source)) {
      expect(formatSig(input, "long", en)).toBe(source);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  }
  for (const input of views(warning + " Take 2 capsules at bedtime.")) {
    expect(formatSig(input, "short", en)).toBe("2 cap PO HS");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
  }
});

it("keeps a separate clinic call without prescribing a disjoined prohibited tablet", () => {
  for (const input of views("Do not smoke or take 1 tablet daily and call the clinic.")) {
    expect(formatSig(input, "long", en)).toBe("Do not smoke or take 1 tablet daily; call the clinic.");
    expect(formatSig(input, "long", th)).toBe("Do not smoke or take 1 tablet daily; โทรติดต่อคลินิก.");
    expect(hasUntranslatedText(input, "th")).toBe(true);
    expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});

it("excludes a reported activity from a separate prescription for bedtime", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  const history = "No history of smoking or taking 1 tablet daily.";
  for (const input of views(history)) {
    expect(formatSig(input, "long", en)).toBe(history);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
  for (const input of views(history + " Take 2 capsules at bedtime.")) {
    expect(formatSig(input, "short", en)).toBe("2 cap PO HS");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
  }
});

it("keeps a measured using phrase inside a prohibited activity list", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  for (const source of [
    "No smoking or using 1 drop daily.",
    "No smoking or using 1 drop daily and using 2 drops at bedtime.",
    "No smoking or using 1 drop daily or take 2 capsules at bedtime."
  ]) {
    for (const input of views(source)) {
      expect(formatSig(input, "long", en)).toBe(source);
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  }
});

it("keeps a separate finite bedtime prescription after a prohibited activity list", () => {
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  for (const source of [
    "No smoking or using 1 drop daily and take 2 capsules at bedtime.",
    "No driving or using 1 drop daily and take 2 capsules at bedtime.",
    "No driving or taking 1 tablet daily and take 2 capsules at bedtime."
  ]) {
    for (const input of views(source)) {
      expect(formatSig(input, "short", en)).toBe("2 cap PO HS");
      expect(formatSig(input, "long", th)).toContain("รับประทานครั้งละ 2 แคปซูล ก่อนนอน");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    }
  }
});

it("keeps a timed prohibition complete beside an independently coded warning", () => {
  for (const [source, english, thai] of [
    ["No alcohol or taking 1 tablet every 8 hours.",
      "do not take 1 tablet every 8 hours", "ห้ามรับประทาน 1 เม็ดทุก 8 ชั่วโมง"],
    ["No alcohol or using 1 drop twice daily.",
      "do not use 1 drop twice daily", "ห้ามใช้ 1 หยดวันละ 2 ครั้ง"],
    ["ห้ามดื่มแอลกอฮอล์หรือรับประทานครั้งละ 1 เม็ด วันละครั้ง",
      "do not take 1 tablet once daily", "ห้ามรับประทาน 1 เม็ดวันละครั้ง"]
  ]) {
    for (const input of views(source)) {
      expect(formatSig(input, "long", en)).toBe(`Avoid alcoholic drinks; ${english}.`);
      expect(formatSig(input, "long", th)).toBe(`หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์; ${thai}.`);
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  }
});

it("keeps the weekday on a measured prohibition and the separate bedtime dose daily", () => {
  const warning = "No alcohol or taking 1 tablet daily on Mondays.";
  const bedtime = "Take 2 capsules at bedtime.";
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "22:00" }, limit: 2 };
  for (const source of [warning, warning + " " + bedtime, bedtime + " " + warning]) {
    for (const input of views(source)) {
      expect(formatSig(input, "long", en)).toContain("do not take 1 tablet once daily on Mondays");
      expect(formatSig(input, "long", th)).toContain("ห้ามรับประทาน 1 เม็ดวันละครั้งทุกวันจันทร์");
      expect(nextDueDoses(input, query)).toEqual(source === warning ? [] :
        ["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    }
  }
  for (const input of views("No alcohol. Take 1 tablet daily on Mondays.")) {
    expect(formatSig(input, "long", en)).toContain("Take 1 tablet orally once daily on Monday");
    expect(nextDueDoses(input, { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } }))
      .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"]);
  }
});

it.each([
  ["No water or taking 1 tablet daily.", "water", "take", "tab", "QD"],
  ["No alcohol or using 1 drop twice daily.", "alcohol", "use", "drop", "BID"],
  ["ห้ามดื่มแอลกอฮอล์หรือรับประทานครั้งละ 1 เม็ด วันละครั้ง", "alcohol", "take", "tab", "QD"]
])("keeps the selected negative nominal and its distinct measured alternative: %s", (source, substance, verb, unit, cadence) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => [action.polarity, action.predicate.lemma])).toEqual([["negate", "drink"], ["negate", verb]]);
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(graph.actions[0].args).toMatchObject([{ role: "substance", normalized: substance }]);
    expect(graph.actions[1].args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 1, unit });
    expect(graph.actions[1].args.find(arg => arg.role === "time")?.normalized).toBe(cadence);
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 1 })).toEqual([]);
  }
});

it("keeps the provider condition's consequent marker separate from the owned procedure ordering", () => {
  const source = "If smoky then check pulse then wash hands";
  const p = parseSig(source, { symptomMap: {
    smoky: { text: "Smoke", coding: { system: "urn:test:condition", code: "smoke" } }
  } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["check", "wash"]);
    expect(graph?.relations).toMatchObject([
      { kind: "if", toActionIndex: 0, text: "If smoky then", condition: { coding: { code: "smoke" } } },
      { kind: "if", toActionIndex: 1, text: "If smoky then", condition: { coding: { code: "smoke" } } },
      { kind: "then", fromActionIndex: 0, toActionIndex: 1, span: { start: 26, end: 30 } }
    ]);
  }
});
