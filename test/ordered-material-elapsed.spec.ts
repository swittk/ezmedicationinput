import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 4 };
type CourseInput = Parameters<typeof importCanonicalCourse>[0];

function ownsBothProcedures(input: CourseInput, substances: readonly string[], seconds: number) {
  const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
  const graphs = administrations.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
  const actions = graphs.flatMap(graph => graph.actions);
  expect(actions).toHaveLength(2);
  expect(actions.every(action => !action.polarity)).toBe(true);
  for (const [index, action] of actions.entries()) {
    expect(action.args.filter(argument => argument.role === "substance")).toEqual([expect.objectContaining({
      conceptId: substances[index], relation: "with",
    })]);
    expect(action.args.filter(argument => argument.role === "duration")).toEqual(index === 0 ? [] :
      [expect.objectContaining({ relation: "for", quantity: { value: seconds, unit: "s" } })]);
  }
  expect(graphs.flatMap(graph => graph.relations ?? []).filter(relation => relation.kind === "then")).toHaveLength(1);
  expect(administrations.flatMap(member => member.amounts ?? [])).toEqual([]);
  expect(nextDueDoses(input, query)).toEqual([]);
}

it.each([
  ["en", "Rinse with clean water and then rinse with warm water for 30 seconds", ["clean_water", "water"], 30],
  ["en", "Wash with warm water topically; then rinse with clean water for 40 seconds.", ["water", "clean_water"], 40],
  ["th", "ล้างด้วยน้ำอุ่น จากนั้นล้างด้วยน้ำสะอาดเป็นเวลา 30 วินาที.", ["water", "clean_water"], 30],
] as const)("keeps each material and the terminal physical interval in all public forms (%s): %s",
  (locale, text, substances, seconds) => {
    const parsed = parseSig(text, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const inputs = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)];
    for (const value of inputs) {
      const wire = structuredClone(value);
      ownsBothProcedures(wire, substances, seconds);
      for (const target of ["th", "en"] as const) {
        const preview = formatSig(wire, "long", { locale: target, realizationMode: "normalized" });
        expect(preview).toContain(target === "en" ? "warm water" : "น้ำอุ่น");
        const rendered = formatSig(wire, "long", { locale: target, realizationMode: "roundtrip" });
        expect(rendered).toContain(target === "en" ? "warm water" : "น้ำอุ่น");
        const reparsed = parseSig(rendered, { locale: target });
        expect(reparsed.meta.leftoverText).toBeFalsy();
        ownsBothProcedures(reparsed.meta.canonical.course!, substances, seconds);
      }
    }
  });

it.each([
  ["en", "Rinse with warm water then rinse with clean water for 30 seconds. Take 1 tablet at noon for 7 days."],
  ["th", "ล้างด้วยน้ำอุ่น จากนั้นล้างด้วยน้ำสะอาดเป็นเวลา 30 วินาที. กิน 1 เม็ดตอนเที่ยงเป็นเวลา 7 วัน."],
] as const)("keeps the complete care group and the separately authored noon tablet (%s)", (locale, text) => {
  const parsed = parseSig(text, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const inputs = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)];
  for (const input of inputs) {
    const wire = structuredClone(input);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    const rinse = actions.filter(action => action.predicate.lemma === "rinse");
    expect(rinse.map(action => [action.args.find(arg => arg.role === "substance")?.conceptId,
      action.args.find(arg => arg.role === "duration")?.quantity?.value ?? null])).toEqual([
      ["water", null], ["clean_water", 30],
    ]);
    expect(rinse.every(action => action.args.every(arg => arg.role !== "amount"))).toBe(true);
    expect(rows.flatMap(row => (row.syntax?.instructionGraph?.relations ?? []).filter(edge => edge.kind === "then")))
      .toHaveLength(1);
    expect(nextDueDoses(wire, { ...query, limit: 9 })).toEqual([
      "2027-01-04T12:00:00+00:00", "2027-01-05T12:00:00+00:00", "2027-01-06T12:00:00+00:00",
      "2027-01-07T12:00:00+00:00", "2027-01-08T12:00:00+00:00", "2027-01-09T12:00:00+00:00",
      "2027-01-10T12:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: wire, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("keeps each authored Material and Duration when a completed care sequence takes its terminal delimiter", () => {
  const body = "Rinse with warm water then rinse with clean water for 30 seconds. " +
    "Rinse with clean water then rinse with warm water for 40 seconds";
  for (const source of [body, body + "."]) {
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const inputs = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)];
    for (const input of inputs) {
      const wire = structuredClone(input);
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.map(action => [action.predicate.lemma, action.polarity ?? null,
        action.args.find(arg => arg.role === "substance")?.conceptId,
        action.args.find(arg => arg.role === "duration")?.quantity?.value ?? null])).toEqual([
        ["rinse", null, "water", null], ["rinse", null, "clean_water", 30],
        ["rinse", null, "clean_water", null], ["rinse", null, "water", 40],
      ]);
      expect(graphs.flatMap(graph => (graph.relations ?? []).flatMap(relation =>
        relation.kind === "then" && source.slice(relation.span.start, relation.span.end) === "then" ?
          [[graph.actions[relation.fromActionIndex!].span.start, graph.actions[relation.toActionIndex!].span.start]] : [])))
        .toEqual([[actions[0].span.start, actions[1].span.start], [actions[2].span.start, actions[3].span.start]]);
      expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
      expect(nextDueDoses(wire, query)).toEqual([]);
    }
  }
});
