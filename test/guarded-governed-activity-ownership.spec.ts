import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseInstructionGraphExtension, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, AdviceRelation } from "../src/types";

const deferSources = [
  "หากมีประจำเดือนให้รอจนประจำเดือนหมดก่อนเริ่มเหน็บยา.",
  "If menstrual bleeding is present, wait until menstruation ends before starting insertion."
];
const presence = { role: AdviceArgumentRole.Condition, conceptId: "menstruation-present" };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("guarded governed Activity ownership", () => {
  it.each(deferSources)("keeps a standalone guarded procedure free of dose and schedule: %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(input));
      expect(fhir).toHaveLength(1);
      expect(fhir[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
      expect(fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
      expect(fhir[0].timing?.repeat?.when).toBeUndefined();
      expect(fhir[0].asNeeded).not.toBe(true);
      const graph = parseInstructionGraphExtension(fhir[0].extension);
      expect(graph?.actions[0].args.map(argument => argument.relation)).toEqual([AdviceRelation.Until, AdviceRelation.Before]);
      expect(graph?.relations).toMatchObject([{ kind: AdviceRelation.If, toActionIndex: 0, condition: presence }]);
    }
  });

  it("keeps consecutive guarded procedures with their own measured and timed recipients", () => {
    const parsed = parseSig("Insert 1 tablet vaginally at bedtime once. " + deferSources[1] +
      " Insert 2 tablets vaginally at 08:00. " + deferSources[0]);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(input));
      expect(fhir).toHaveLength(2);
      expect(fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
      expect(fhir[0].timing?.repeat?.when).toEqual(["HS"]);
      expect(fhir[0].timing?.repeat?.count).toBe(1);
      expect(fhir[1].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
      for (const row of fhir) {
        expect(row.asNeeded).not.toBe(true);
        const graph = parseInstructionGraphExtension(row.extension);
        expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["wait"]);
        expect(graph?.relations).toMatchObject([{ kind: AdviceRelation.If, toActionIndex: 0, condition: presence }]);
      }
    }
  });
});
