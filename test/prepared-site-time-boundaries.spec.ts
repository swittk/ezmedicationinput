import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", HS: "22:00" } };

function views(source: string) {
  const r = parseSig(source);
  expect(r.meta.leftoverText).toBeFalsy();
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([" and ", ", then "])("binds both clock alternatives to the measured transfer with link %s", link => {
  const source = "Pour 2 mL into the palm" + link + "rub into the scalp at 08:00 on Wednesday or at 18:00 on Friday.";
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const { groupId, branchId } = row.choice!;
      const options = { ...week, alternativeChoices: { [groupId]: branchId } };
      const graph = row.syntax!.instructionGraph!;
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub"]);
      expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe("the palm");
      const site = graph.actions[1].args.find(a => a.role === "site")!;
      expect(site).toMatchObject({ text: "the scalp", relation: "into", coding: { code: "41695006" } });
      expect(source.slice(site.span!.start, site.span!.end)).toBe(site.text);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(2);
      expect(nextDueDoses(dosage, { ...options, limit: 1 })).toEqual([
        i ? "2027-01-08T18:00:00+00:00" : "2027-01-06T08:00:00+00:00"
      ]);
    }
  }
});

it.each(["rub into the scalp", "apply to the wound"])(
  "keeps a delimited intermediary separate from the two scheduled treatments for %s", treatment => {
    const source = "Pour 2 mL onto {left palm} and " + treatment + " in the morning on Monday and at bedtime on Friday.";
    for (const dosage of views(source)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(a => a.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["fri"]]);
      for (const row of rows) {
        const actions = row.syntax!.instructionGraph!.actions;
        const destination = actions[0].args.find(a => a.role === "destination")!;
        expect(destination.text).toBe("left palm");
        expect(source.slice(destination.span!.start, destination.span!.end)).toBe("{left palm}");
        expect(actions[1].args.find(a => a.role === "site")?.text).toBe(treatment.slice(treatment.indexOf("the")));
      }
      expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(4);
      expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-08T22:00:00+00:00"
      ]);
    }
  });
