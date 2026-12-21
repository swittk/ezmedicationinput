import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("a measured recipient with its own fronted Clock after timed follow-up", () => {
  const pagex = { ...getMedicationInstructionAction("call")!, code: "pagex", i18n: { en: "pagex" } };
  const cases = [
    ["Call the clinic daily, after 17:30 take 2 tablets", "call", AdviceRelation.After, "17:30:00", undefined],
    ["โทรหาคลินิกทุกวัน, ก่อน 08:00 กินยา 2 เม็ด", "call", AdviceRelation.Before, "08:00:00", undefined],
    ["Pagex the clinic daily, before 09:30 take 2 tablets", "pagex", AdviceRelation.Before, "09:30:00",
      { instructionActionMap: { pagex } }]
  ] as const satisfies readonly (readonly [string, string, AdviceRelation, string, ParseOptions | undefined])[];

  it.each(cases)("keeps Amount, local call cadence and relative dose clock in %s", (source, call, relation, time, options) => {
    const parsed = parseSig(source, options);
    for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [dose] = rows;
      expect(dose.amounts?.map(amount => amount.quantity)).toMatchObject([{ value: 2, unit: "tab" }]);
      expect(dose.schedule?.recurrence).toBeUndefined();
      const actions = dose.syntax?.instructionGraph?.actions;
      expect(actions?.map(action => action.predicate.lemma)).toEqual([call, "take"]);
      const timed = actions!.map(action => action.args.filter(arg => arg.role === AdviceArgumentRole.Time));
      expect(timed[0].map(arg => arg.normalized)).toEqual(["QD"]);
      expect(timed[1]).toMatchObject([{ relation, normalized: time }]);
      expect(nextDueDoses(input, {
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1,
        frequencyDefaults: { byCode: { QD: [relation === AdviceRelation.Before ? "07:00" : "20:00"] } }
      })).toEqual([]);
    }
  });
});
