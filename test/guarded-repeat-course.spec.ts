import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const start = "Take 1 tablet now, ", repeat = start + "repeat 2 tablets every 6 hours at bedtime ";
const thai = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน ";
function views(source: string, options?: ParseOptions) {
  const before = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(before);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  repeat + "if needed for 3 days", repeat + "if needed 3 days",
  start + "repeat 2 tablets daily if needed for 3 days",
  start + "repeat the dose every 6 hours if needed for 3 days",
  thai + "ถ้าจำเป็น เป็นเวลา 3 วัน", thai + "ถ้าจำเป็น 3 วัน"
])("keeps the measured course outside the closed predicate in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    const periods = graph?.actions[0].args.filter(a => a.role === "duration");
    expect(periods).toMatchObject([{ relation: "for", quantity: { value: 3, unit: "d" } }]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split("for 3 days")).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("เป็นเวลา 3 วัน")).toHaveLength(2);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([repeat + "when needed for 1 week", thai + "เมื่อจำเป็น เป็นเวลา 1 สัปดาห์"])
("leaves When on the timed action in %s", source => {
  for (const dosage of views(source)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "when")?.condition).toMatchObject({ conceptId: "needed" });
    expect(graph?.actions[0].args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 1, unit: "wk" });
  }
});

it.each([
  ["at bedtime", "or", "disjunction"], ["before breakfast", "and", "conjunction"]
])("keeps a course with the indicated Event %s before %s", (event, marker, coordination) => {
  const source = start + "repeat 2 tablets " + event + " if needed for 2 days " + marker + " wash hands";
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time" }, { role: "duration", quantity: { value: 2, unit: "d" } }
    ]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(graph?.connectorSpans).toMatchObject([{ coordination,
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains both endpoints of the selected course", () => {
  for (const dosage of views(repeat + "if needed for 2 to 4 days")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const arg = row.syntax?.instructionGraph?.actions[0].args.find(a => a.role === "duration");
    expect(arg?.quantity).toMatchObject({ range: { low: 2, high: 4 }, unit: "d" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it("retains a non-dose procedure with its own course", () => {
  for (const dosage of views(start + "repeat 2 blood tests daily at bedtime if needed for 3 days")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object" }, { role: "time" }, { role: "time" }, { role: "duration", quantity: { value: 3 } }
    ]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each(["pain persists for 3 days", "needed for 3 days of travel", "dizzy for 3 days"])
("retains the complete indication in %s", reason => {
  for (const dosage of views(repeat + "if " + reason)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ text: reason });
    expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
  }
});

it("keeps a registered whole indication intact", () => {
  const text = "needed for 3 days";
  const definition = { text, coding: { system: "urn:clinic", code: "exact" },
    i18n: { en: "Clinic condition", th: "อาการคลินิก" } };
  for (const dosage of views(start + "repeat 2 tablets daily at bedtime if " + text,
      { symptomMap: { [text]: definition } })) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ coding: definition.coding });
    expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
  }
});

const nowThen = start + "then ";
it.each([
  [nowThen + "repeat ", "for 2 days", "every 6 hours", "PRN"],
  [nowThen + "repeat ", "for 2 days", "twice daily", "for pain"],
  [nowThen + "repeat ", "for 2 days", "every 6 hours", "if vomiting"],
  [nowThen + "repeat 2 tablets ", "for 2 days", "every 6 hours", "PRN then stop"],
  [nowThen + "repeat 2 blood tests ", "for 2 days", "every 6 hours", "PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "เป็นเวลา 2 วัน", "ทุก 6 ชั่วโมง", "เมื่อจำเป็น"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ", "เป็นเวลา 2 วัน", "ทุก 6 ชั่วโมง", "ถ้าอาเจียน"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "เป็นเวลา 2 วัน", "วันละ 2 ครั้ง", "PRN แล้วหยุดยา"]
])("keeps both orders of %s%s %s under %s", (head, course, interval, guard) => {
  for (const pair of [course + " " + interval, interval + " " + course]) {
    for (const dosage of views(head + pair + " " + guard)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.period).toBeUndefined();
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(row.asNeeded).toBeFalsy();
      const stop = guard.startsWith("PRN ");
      expect(graph.actions.map(a => a.predicate.semanticClass)).toEqual(stop ? ["repeat", "stop"] : ["repeat"]);
      const args = graph.actions[0].args;
      expect(args.filter(a => a.role === "time")).toMatchObject([{ text: interval }]);
      expect(args.filter(a => a.role === "duration")).toMatchObject([
        { text: course, relation: "for", quantity: { value: 2, unit: "d" } }
      ]);
      if (guard.startsWith("PRN") || guard === "for pain")
        expect(args.find(a => a.role === "manner")).toMatchObject({ asNeeded: true, text: stop ? "PRN" : guard });
      else expect(graph.relations?.find(r => r.kind === (guard === "เมื่อจำเป็น" ? "when" : "if")))
        .toMatchObject({ toActionIndex: 0 });
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head.includes("blood tests")) {
        expect(args[0]).toMatchObject({ role: "object", text: "2 blood tests" });
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      } else expect(() => calculateTotalUnits({ ...query, dosage }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([" then stop.", ". Stop."])("keeps the measured PRN Repeat unresolved through terminal Stop %s", tail => {
  for (const dosage of views(nowThen + "repeat 2 tablets every 6 hours for 2 days PRN" + tail)) {
    const [stage] = importCanonicalCourse(dosage).stages;
    expect(stage.administrations).toHaveLength(1);
    const [row] = stage.administrations;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.semanticClass)).toEqual(["repeat", "stop"]);
    expect(graph.actions[0].args[0]).toMatchObject({ role: "amount", text: "2 tablets" });
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the range and interval on a registered procedure with no independent dose", () => {
  const retake = { code: "again", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount: false, definesDose: false };
  for (const dosage of views(nowThen + "retake for 2 to 3 days q6h as needed", { instructionActionMap: { retake } })) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "time", text: "q6h" },
      { role: "duration", quantity: { range: { low: 2, high: 3 }, unit: "d" } },
      { role: "manner", asNeeded: true }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Take 1 tablet now, repeat 2 tablets before breakfast if needed for 2 days and wash hands.",
    "Take 3 capsules at 22:00."],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดก่อนอาหารเช้า ถ้าจำเป็น เป็นเวลา 2 วันและล้างมือ.",
    "รับประทาน 3 แคปซูล เวลา 22:00."]
])("preserves separate administration after a complete conjoined instruction: %s", (prefix, successor) => {
  for (const dosage of views(prefix + " " + successor)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const first = rows.find(row => row.schedule?.recurrence?.anchors?.includes("IMD"));
    const separate = rows.find(row => row.schedule?.recurrence?.clocks?.includes("22:00:00"));
    expect(first?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(separate?.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "cap" });
    expect(first?.asNeeded).toBeFalsy();
    expect(separate?.asNeeded).toBeFalsy();
    expect(first?.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(separate?.schedule?.recurrence?.courseLength).toBeUndefined();
    const graph = first?.syntax?.instructionGraph;
    expect(graph?.relations?.find(item => item.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["repeat", "wash"]);
    expect(graph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", relation: "before" },
      { role: "duration", quantity: { value: 2, unit: "d" } }
    ]);
    expect(graph?.actions[1].args[0]).toMatchObject({ role: "site", coding: { code: "85562004" } });
    expect(graph?.connectorSpans).toMatchObject([{ coordination: "conjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    const due = nextDueDoses(dosage, { ...query, limit: 3,
      eventClock: { ACM: "07:30", CM: "08:00" }, evaluateCondition: () => true });
    expect(due).toEqual([immediate, "2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not import the repeat's negative polarity to independently authored care", () => {
  for (const dosage of views(start + "do not repeat before breakfast if needed for 2 days and wash hands")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = first.syntax?.instructionGraph;
    const repeat = graph?.actions.find(action => action.predicate.semanticClass === "repeat");
    const wash = graph?.actions.find(action => action.predicate.lemma === "wash");
    expect(repeat?.polarity).toBe("negate");
    expect(wash).toBeDefined();
    expect(wash?.polarity).not.toBe("negate");
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("does not consume duration from a longer condition to form a treatment course", () => {
  for (const dosage of views(start + "repeat 2 tablets before breakfast if dizzy for 2 days and wash hands")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = first.syntax?.instructionGraph;
    expect(graph?.relations?.find(item => item.kind === "if")?.condition?.text).toBe("dizzy for 2 days");
    expect(graph?.actions.find(action => action.predicate.semanticClass === "repeat")?.args
      .some(argument => argument.role === "duration")).toBe(false);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});
