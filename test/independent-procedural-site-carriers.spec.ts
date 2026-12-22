import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([2, 6])("keeps the selected Site and material on every separately authored procedure (%i)", count => {
  const instructions = Array.from({ length: count }, (_, i) =>
    i % 2 ? "Rinse the mouth with saline" : "Rinse the mouth with clean water");
  const source = instructions.join("; ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const r6 = clone(parsed.fhirNext);
  for (const wire of [clone(parsed.meta.canonical.course!), clone(parsed.fhir), r6, clone(toFhirR5Dosages(r6))]) {
    const course = importCanonicalCourse(wire);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    // A care instruction need not create a medication row to retain
    // each authored occurrence and its separately selected argument.
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    expect(members.some(member => member.schedule?.recurrence !== undefined)).toBe(false);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(instructions.map(() => "rinse"));
    let offset = 0;
    for (const [i, action] of actions.entries()) {
      const original = instructions[i];
      expect(action.span).toEqual({ start: offset, end: offset + original.length });
      expect(source.slice(action.span.start, action.span.end)).toBe(original);
      expect(action.args).toEqual([
        expect.objectContaining({ role: AdviceArgumentRole.Site, text: "the mouth",
          coding: expect.objectContaining({ code: "123851003" }) }),
        expect.objectContaining({ role: AdviceArgumentRole.Substance, text: i % 2 ? "saline" : "clean water" })
      ]);
      offset += original.length + 2;
    }
    const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    expect(nextDueDosesDetailed(wire, query).filter(due => due.administration.amounts?.length)).toEqual([]);
    let supply;
    try { supply = calculateTotalUnits({ dosage: wire, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }); }
    catch (error) { expect(error).toMatchObject({ code: expect.stringMatching(/^(?:missing-dose|timing-required)$/) }); }
    if (supply !== undefined) expect(supply.totalUnits).toBe(0);
  }
});

it("keeps an explicit later conditional step as a linked procedure", () => {
  const parsed = parseSig("Rinse the mouth with clean water; then rinse the mouth with saline if pain.", { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.args.find(argument => argument.role === "substance")?.text)).toEqual(["clean water", "saline"]);
    expect(graph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 }),
      expect.objectContaining({ kind: "if", toActionIndex: 1 })
    ]));
  }
});

it.each([
  ["Wash the face after exercise or wash the hands after exercise", false, "en"],
  ["If irritated, wash the face after exercise or wash the hands after exercise", true, "en"],
  ["ถ้าระคายเคือง ล้างมือ หลังออกกำลังกาย หรือล้างมือ หลังออกกำลังกาย", true, "th"]
] as const)("coordinates independently owned procedure sites rather than making a site alternative: %s", (source, guarded, locale) => {
  const result = parseSig(source, { locale });
  for (const form of [result.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course))),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const rows = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph!;
    expect(graph.actions.map(f => f.args.map(a => [a.role, a.normalized]))).toEqual([
      [["site", locale === "th" ? "hand" : "face"], ["activity", "exercise"]],
      [["site", locale === "th" ? "hand" : "hands"], ["activity", "exercise"]]
    ]);
    expect(graph.connectorSpans?.map(c => [c.coordination, c.actionEndpoints])).toEqual([
      ["disjunction", { leftActionIndex: 0, rightActionIndex: 1 }]
    ]);
    expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex) ?? []).toEqual(guarded ? [0, 1] : []);
  }
});

it("lets the registered procedural Method retain its literal Object while its local Activity is outstanding", () => {
  const source = "ถ้าระคายเคือง ล้างหน้า หลังออกกำลังกาย หรือล้างมือ หลังออกกำลังกาย";
  const parsed = parseSig(source, { locale: "th" });
  for (const form of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const [row] = importCanonicalCourse(form).stages[0].administrations;
    const graph = row.syntax?.instructionGraph!;
    expect(graph.actions.map(action => action.args.map(arg => [arg.role, arg.normalized])))
      .toEqual([[["object", "หน้า"], ["activity", "exercise"]], [["site", "hand"], ["activity", "exercise"]]]);
    expect(graph.connectorSpans?.map(c => c.coordination)).toEqual(["disjunction"]);
    expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
    expect(row.amounts ?? []).toHaveLength(0);
  }
});
