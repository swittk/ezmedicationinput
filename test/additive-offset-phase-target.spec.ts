import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const original = "Take 1 tablet 30 minutes before and 1 hour after breakfast and dinner for 7 days";
const adjust = ", then increase only the after-dinner dose to 2 tablets 45 minutes after dinner for 7 days";

it.each([["two definite courses", ""], ["independently measured continuation", ", then take 3 tablets at the same times"]])(
  "keeps all four additive positions and changes only the named after-dinner dose: %s", (_, tail) => {
    const parsed = parseSig(original + adjust + tail);
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(wire)) as typeof wire;
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(tail ? 3 : 2);
      for (const stage of course.stages) for (const row of stage.administrations) expect(row.choice).toBeUndefined();
      for (const [day, last, amounts] of [
        ["04", "19:00", [1, 1, 1, 1]], ["11", "18:45", [1, 1, 1, 2]],
        ["18", "18:45", tail ? [3, 3, 3, 3] : []]
      ] as const) {
        const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-" + day + "T00:00:00Z",
          timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 4, eventClock: {CM: "08:00", CV: "18:00"} };
        const due = nextDueDosesDetailed(dosage, query);
        expect(due.map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value]))
          .toEqual(amounts.map((a, i) => [["07:30", "09:00", "17:30", last][i], a]));
        expect(calculateTotalUnits({dosage, ...query}).totalUnits).toBe(amounts.reduce<number>((sum, a) => sum + a, 0));
      }
    }
  });
