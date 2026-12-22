import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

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
        const rendered = formatSig(wire, "long", { locale: target, realizationMode: "normalized" });
        expect(rendered).toContain(target === "en" ? "warm water" : "น้ำอุ่น");
        const reparsed = parseSig(rendered, { locale: target });
        expect(reparsed.meta.leftoverText).toBeFalsy();
        ownsBothProcedures(reparsed.meta.canonical.course!, substances, seconds);
      }
    }
  });
