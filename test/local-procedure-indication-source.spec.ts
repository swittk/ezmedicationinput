import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import { ownsProcedureIndication } from "../src/hpsg/action-binding";
import { parseClauseSign } from "../src/parser";
import { FHIR_GTS_TIMING_SYSTEM } from "../src/timing-coding";
import { AdviceArgumentRole as Role } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 21 };

it.each([
  ["rinse", "the scalp", "once daily", "as needed", "QD"],
  ["rinse", "the scalp", "twice daily", "as needed", "BID"],
  ["rinse", "the scalp", "every 8 hours", "PRN", "Q8H"],
  ["wash", "the scalp", "BID", "as needed", "BID"],
  ["rinse", "the skin", "three times daily", "as needed", "TID"]
])("binds %s %s %s %s with either ending", (action, site, cadence, indication, code) => {
  for (const ending of ["", "."]) {
    const source = "Shake well. Pour 2 mL into the palm. Rub into " + site + ", then " +
      [action, site, cadence, indication].join(" ") + ending;
    const root = parseClauseSign(source, { locale: "en" })!.synsem;
    const s = root.cont.utterance?.members[0].synsem ?? root;
    const steps = s.valence.instructionActions!;
    const final = steps[3], time = final.args[1], need = final.args[2];
    expect(s.head.dose?.actionBinding?.administration).toBe(steps[2]);
    expect(ownsProcedureIndication(final, need)).toBe(true);
    const local = s.valence.temporal?.constraints?.find(c => c.owner === final && c.argument === time);
    expect(local?.selectedScope).toBe("procedure");
    expect(local?.sourceRange).toEqual(time.span);
    const parsed = parseSig(source, { locale: "en" });
    for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const dosage = JSON.parse(JSON.stringify(original));
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      expect(rows[0].asNeeded).toBeUndefined();
      const actions = rows[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", action]);
      expect(actions[2].args.map(a => a.role)).toEqual([Role.Site]);
      expect(actions[3].args).toMatchObject([
        { role: Role.Site, text: site },
        { role: Role.Time, text: cadence, coding: { system: FHIR_GTS_TIMING_SYSTEM, code } },
        { role: Role.Manner, text: indication, asNeeded: true }
      ]);
      for (const arg of actions[3].args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      expect(nextDueDosesDetailed(dosage, week)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...week })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});
