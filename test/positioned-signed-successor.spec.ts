import { expect, it } from "vitest";
import { evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 2,
  durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00", ACM: "07:30", ACV: "18:00" }, limit: 2 };

it.each([
  ["Take 2.5 mL at 08:00 and 5 mL at 20:00 daily. If dizzy, skip 08:00 dose.",
    { dizzy: true }, { dizzy: false }, [5, 5], [2.5, 5]],
  ["Inject 5 units before breakfast and 8 units before dinner; hold only the evening dose if glucose below 70.",
    { glucose: 65 }, { glucose: 100 }, [5, 5], [5, 8]],
] as const)("keeps a signed condition on its original position: %s", (source, yes, no, held, ordinary) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const format of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(format));
    const course = importCanonicalCourse(wire);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.filter(member => member.predicate?.kind === "not")).toHaveLength(1);
    for (const [facts, expected] of [[yes, held], [no, ordinary], [{}, held]] as const) {
      const actual = nextDueDosesDetailed(wire, { ...query,
        evaluateCondition: condition => evaluateMedicationCondition(condition, facts)
      }).map(dose => dose.administration.amounts[0].quantity?.value);
      expect(actual).toEqual(expected);
    }
  }
});
