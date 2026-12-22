import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const from = "2027-01-01T00:00:00Z";
const english = "Take 1 tablet daily. ";
const morning = "Take 2 capsules at 07:00. ";
const onset = "Causes drowsiness the next day";
const persistence = "Causes drowsiness which may continue the next day";
const nausea = "Causes nausea the next day";
const possibleNausea = "May cause nausea";

it.each([
  { name: "onset-only statement and separate effect", text: english + onset + ". " + morning + nausea + ".", warning: [onset, nausea], amounts: [1, 2] },
  { name: "express persistence and separate effect", text: english + persistence + ". " + morning + nausea + ".", warning: [persistence, nausea], amounts: [1, 2] },
  { name: "asserted then modal effect", text: english + onset + ". " + morning + possibleNausea + ".", warning: [onset, possibleNausea], amounts: [1, 2] },
  { name: "modal then asserted effect", text: morning + possibleNausea + ". " + english + onset + ".", warning: [possibleNausea, onset], amounts: [2, 1] },
  { name: "Thai independently selected effects", text: "รับประทาน 1 เม็ด วันละครั้ง. ทำให้ง่วงซึม. รับประทาน 2 เม็ด เวลา 07:00. ทำให้คลื่นไส้.",
    warning: ["ทำให้ง่วงซึม", "ทำให้คลื่นไส้"], amounts: [1, 2] }
])("keeps each actual Effect with the closed preceding Amount: $name", ({ text, warning, amounts }) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const wire = fresh(parsed.fhirNext);
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
      fresh(parsed.fhir), wire, fresh(toFhirR5Dosages(wire))]) {
    const canonical = importCanonicalCourse(input);
    const members = canonical.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(members.map(member => member.syntax?.instructionGraph?.actions.filter(frame => frame.predicate.semanticClass === "effect")
      .map(frame => [frame.sourceText, frame.modality ?? null]))).toEqual(warning.map(value => [[value, value === possibleNausea ? "may" : null]]));
    const rows = projectCanonicalCourse(canonical).fhir;
    for (let i = 0; i < warning.length; i++) if (warning[i] === onset)
      expect(rows[i].additionalInstruction?.flatMap(a => a.coding?.map(c => c.code) ?? []) ?? []).not.toContain("418071006");
    const due = nextDueDosesDetailed(input, { from, orderedAt: from, timeZone: "UTC", limit: 2,
      frequencyDefaults: { 1: ["09:00"] } });
    expect(due.map(member => [member.time, member.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2027-01-01T07:00:00+00:00", 2], ["2027-01-01T09:00:00+00:00", 1]]);
  }
});

it("does not lend the timed Caution to the adjacent Effect or either schedule", () => {
  const effect = english + onset + ".", caution = morning + "Use caution at 9 pm.";
  for (const order of [[effect, caution], [caution, effect]]) {
    const parsed = parseSig(order.join(" "));
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = fresh(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
        fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.schedule?.recurrence?.clocks?.[0],
        member.syntax?.instructionGraph?.actions.map(action => action.sourceText)]))
        .toEqual(order.map(piece => piece === effect ? [1, undefined, [onset]] : [2, "07:00:00", ["Use caution at 9 pm"]]));
    }
  }
});

it.each([
  { text: "Take 1 tablet daily. Causes drowsiness which may continue the next day. If affected do not drive or operate machinery. Avoid alcohol if dizzy. Avoid alcohol.",
    predicates: ["cause", "drive", "avoid", "avoid"], scopes: ["If affected", "if dizzy"], unconditionalAlcohol: 1 },
  { text: "รับประทาน 1 เม็ด วันละครั้ง. ทำให้ง่วงซึม. หากง่วงซึม ห้ามขับรถ. งดดื่มแอลกอฮอล์ ถ้าเวียนศีรษะ.",
    predicates: ["cause", "drive", "drink"], scopes: ["หากง่วงซึม", "ถ้าเวียนศีรษะ"], unconditionalAlcohol: 0 },
  { text: "รับประทาน 1 เม็ด วันละครั้ง. ทำให้ง่วงซึม; หากง่วงซึม ห้ามขับรถ; งดดื่มแอลกอฮอล์ ถ้าเวียนศีรษะ.",
    predicates: ["cause", "drive", "drink"], scopes: ["หากง่วงซึม", "ถ้าเวียนศีรษะ"], unconditionalAlcohol: 0 }
])("preserves the measured owner and each original counsel scope: $text", ({ text, predicates, scopes, unconditionalAlcohol }) => {
  const parsed = parseSig(text), r6 = fresh(parsed.fhirNext);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const canonical = importCanonicalCourse(input), members = canonical.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const graph = members[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(predicates);
    expect(graph?.relations?.map(relation => [relation.kind, relation.text, relation.toActionIndex]))
      .toEqual(scopes.map((scope, i) => ["if", scope, i + 1]));
    const instructions = projectCanonicalCourse(canonical).fhir[0].additionalInstruction ?? [];
    expect(instructions.filter(row => row.coding?.some(coding => coding.code === "419822006")))
      .toHaveLength(unconditionalAlcohol);
    expect(instructions.some(row => row.coding?.some(coding => coding.code === "418071006"))).toBe(false);
    const due = nextDueDosesDetailed(input, { from, orderedAt: from, timeZone: "UTC", limit: 2,
      frequencyDefaults: { 1: ["09:00"] } });
    expect(due.map(member => [member.time, member.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2027-01-01T09:00:00+00:00", 1], ["2027-01-02T09:00:00+00:00", 1]]);
  }
});

it.each([
  { text: "May cause drowsiness. If affected do not drive or operate machinery.",
    condition: "If affected", codes: ["418639000", "418954008"] },
  { text: "อาจทำให้ง่วงซึม. หากง่วงซึม ห้ามขับรถ.", condition: "หากง่วงซึม", codes: [] }
])("keeps an independent modal Effect and its following scoped Action undosed: $text", ({ text, condition, codes }) => {
  const parsed = parseSig(text), r6 = fresh(parsed.fhirNext);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const canonical = importCanonicalCourse(input), members = canonical.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.length ?? 0).toBe(0);
    expect(members[0].schedule).toBeUndefined();
    const graph = members[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.modality, action.polarity]))
      .toEqual([["cause", "may", undefined], ["drive", undefined, "negate"]]);
    expect(graph?.relations?.map(relation => [relation.kind, relation.text, relation.toActionIndex]))
      .toEqual([["if", condition, 1]]);
    const instructions = projectCanonicalCourse(canonical).fhir[0].additionalInstruction ?? [];
    expect(instructions.flatMap(row => row.coding?.map(coding => coding.code) ?? [])).toEqual(codes);
    expect(nextDueDosesDetailed(input, { from, orderedAt: from, timeZone: "UTC", limit: 2,
      frequencyDefaults: { 1: ["09:00"] } })).toEqual([]);
  }
});

it.each([
  {
    text: "Take 1 tablet at 07:00 for 3 days. Causes drowsiness if taken with alcohol. " +
      "Take 2 tablets at 08:00 for 3 days. Use caution at 9 pm.",
    locale: "en" as const, condition: "if taken with alcohol",
    occurrence: "Causes drowsiness", following: "Use caution at 9 pm"
  },
  {
    text: "รับประทาน 1 เม็ด เวลา 07:00 เป็นเวลา 3 วัน. หากรับประทานร่วมกับแอลกอฮอล์ ทำให้เกิดอาการง่วงซึม. " +
      "รับประทาน 2 เม็ด เวลา 08:00 เป็นเวลา 3 วัน. ทำให้คลื่นไส้.",
    locale: "th" as const, condition: "หากรับประทานร่วมกับแอลกอฮอล์",
    occurrence: "ทำให้เกิดอาการง่วงซึม", following: "ทำให้คลื่นไส้"
  }
])("keeps an asserted Effect's own guard beside independent timed counsel: $locale", ({
  text, locale, condition, occurrence, following
}) => {
  const parsed = parseSig(text, { locale }), r6 = fresh(parsed.fhirNext);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.schedule?.recurrence?.clocks?.[0],
      member.predicate, member.syntax?.instructionGraph?.actions.map(frame => frame.sourceText)]))
      .toEqual([[1, "07:00:00", undefined, [occurrence]], [2, "08:00:00", undefined, [following]]]);
    expect(members[0].syntax?.instructionGraph?.relations?.map(relation => [
      relation.kind, relation.text, relation.toActionIndex
    ])).toEqual([["if", condition, 0]]);
    const advice = projectCanonicalCourse(course).fhir[0].additionalInstruction ?? [];
    expect(advice.some(row => row.text?.includes(condition) && row.text.includes(occurrence))).toBe(true);
    expect(advice.flatMap(row => row.coding?.map(coding => coding.code) ?? [])).not.toContain("418639000");
    for (const enabled of [false, true]) {
      const due = nextDueDosesDetailed(input, { from, orderedAt: from, timeZone: "UTC", limit: 8,
        evaluateCondition: () => enabled });
      expect(due.map(row => [row.time, row.administration.amounts?.[0]?.quantity?.value])).toEqual([
        ["2027-01-01T07:00:00+00:00", 1], ["2027-01-01T08:00:00+00:00", 2],
        ["2027-01-02T07:00:00+00:00", 1], ["2027-01-02T08:00:00+00:00", 2],
        ["2027-01-03T07:00:00+00:00", 1], ["2027-01-03T08:00:00+00:00", 2]
      ]);
    }
  }
});
