import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src/index";

const source = "Instill 1 drop in the right eye now, then repeat in the left eye every 6 hours. ";
const start = "2027-01-01T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

function views(warning: string, options?: ParseOptions) {
  const result = parseSig(source + warning, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each(["Do not swim.", "Do not read.", "Do not operate machinery."])(
  "retains the complete warning after the interval in %s", warning => {
    for (const dosage of views(warning)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
      expect(stages[0].administrations[0].schedule?.recurrence?.period).toBeUndefined();
      const follow = stages[1].administrations[0];
      expect(follow.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(nextDueDosesDetailed(dosage, query).map(e => [e.time.slice(11, 16), e.administration.target?.coding?.[0]?.code]))
        .toEqual([["00:00", "1290032005"], ["06:00", "1290031003"], ["12:00", "1290031003"]]);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(8);
      for (const locale of ["en", "th"]) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(label.split(warning.slice(0, -1))).toHaveLength(2);
      }
    }
  });

it("keeps a registered activity as its own signed action", () => {
  const options: ParseOptions = { instructionActionMap: {
    swim: { code: "swim", display: "Swim", semanticClass: "activity", procedural: true }
  } };
  for (const dosage of views("Do not swim.", options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(2);
    expect(stages.some(s => s.administrations.some(a => a.syntax?.instructionGraph?.actions
      .some(f => f.predicate.lemma === "swim" && f.polarity === "negate")))).toBe(true);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(8);
  }
});
