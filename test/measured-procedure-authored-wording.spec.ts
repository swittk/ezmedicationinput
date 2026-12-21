import { expect, it } from "vitest";
import { type ParseOptions, AdviceArgumentRole, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 3, frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
    byFrequency: { "freq:2/d": ["08:00", "20:00"], "freq:1/d": ["12:00"] } } };
const text = "store in refrigerator", liquid = "Take 5 mL BID; shake well, " + text;
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}
function administrations(input: Parameters<typeof importCanonicalCourse>[0]) {
  const course = importCanonicalCourse(input), rows: typeof course.stages[number]["administrations"] = [];
  for (const stage of course.stages) rows.push(...stage.administrations);
  return rows;
}
it.each([false, true])("keeps storage on its liquid and the other medicine timed independently (reverse: %s)", reverse => {
  const pill = "Take 2 tablets daily";
  for (const input of views(reverse ? pill + ". " + liquid : liquid + ". " + pill)) {
    const rows = administrations(input);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(reverse ? [2, 5] : [5, 2]);
    const q = rows[reverse ? 1 : 0], other = rows[reverse ? 0 : 1];
    expect(q.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["shake"]);
    expect(q.additionalInstructions?.map(i => i.text)).toEqual([text]);
    expect(other.additionalInstructions?.length ?? 0).toBe(0);
    expect(nextDueDosesDetailed(input, timing).map(hit => [hit.time.slice(11, 16), hit.administration.amounts?.[0]?.quantity?.unit]))
      .toEqual([["08:00", "mL"], ["12:00", "tab"], ["20:00", "mL"]]);
  }
});
it("keeps Thai Shake containers and their independent wording once on each measured tablet", () => {
  const source = [1, 2, 3, 4].map(n => "รับประทาน " + n + " เม็ด วันละครั้ง; เขย่าขวด, " + text).join(". ");
  for (const input of views(source)) {
    const rows = administrations(input);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4]);
    for (const row of rows) {
      const actions = row.syntax?.instructionGraph?.actions;
      expect(actions?.map(a => a.predicate.lemma)).toEqual(["shake"]);
      expect(actions![0].args.map(arg => arg.role)).toEqual([AdviceArgumentRole.Container]);
      expect(row.additionalInstructions?.map(i => i.text)).toEqual([text]);
    }
  }
});
it("an authored provider Container is not a detached wording row", () => {
  const options = { instructionConceptMap: { "clinic vial": { code: "clinic-vial", role: AdviceArgumentRole.Container,
    display: "clinic vial", i18n: { th: "ขวดยาของคลินิก" } } } };
  for (const input of views("Take 5 mL BID; shake well, clinic vial before use", options)) {
    const row = administrations(input)[0];
    expect(row.amounts?.[0]?.quantity?.value).toBe(5);
    const shake = row.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "shake");
    expect(shake?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Container, conceptId: "clinic-vial" }));
    expect(shake?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, relation: "before" }));
    expect(row.additionalInstructions?.some(i => i.text === "clinic vial before use")).not.toBe(true);
  }
});
