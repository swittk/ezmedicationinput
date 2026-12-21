import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Site and Manner on the original measured application", () => {
  const custom: ParseOptions = { siteCodeMap: { "clinic spot": {
    coding: { system: "urn:clinic", code: "stamp", display: "Spot" },
    i18n: { en: "Spot", th: "จุดที่คลินิกกำหนด" }
  } } };
  const cases = [
    ["ทาซ้ำ 1 กรัม ที่เข่าซ้ายเบาๆ", "เข่าซ้าย", "เบาๆ", "82169009", 1, undefined],
    ["ทาซ้ำ 1 กรัม เบาๆ ที่ผิวหนัง", "ผิวหนัง", "เบาๆ", "181469002", 1, undefined],
    ["Reapply 2 g gently to the clinic spot", "the clinic spot", "gently", "stamp", 2, custom]
  ] as const;

  it.each(cases)("keeps both authored arguments and their own Amount in %s", (source, site, manner, siteCode, amount, options) => {
    const parsed = parseSig(source, options);
    for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [dose] = rows;
      expect(dose.amounts?.map(amt => amt.quantity)).toMatchObject([{ value: amount, unit: "g" }]);
      const graph = dose.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["reapply"]);
      const [action] = graph!.actions;
      const target = action.args.find(arg => arg.role === AdviceArgumentRole.Site);
      const style = action.args.find(arg => arg.role === AdviceArgumentRole.Manner);
      expect(target).toMatchObject({ text: site, coding: { code: siteCode } });
      expect(style).toMatchObject({ text: manner, span: { start: source.indexOf(manner), end: source.indexOf(manner) + manner.length } });
      expect(dose.schedule?.recurrence).toBeUndefined();
    }
  });
});
