import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, RouteCode, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const period = {
  from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: "d" as const,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};

it.each([
  ["Take 1 tablet daily; wait for 1 minute before drinking", "en", "before", "drinking", 1],
  ["กินยา 1 เม็ด วันละครั้ง; รอ 2 นาที ก่อนดื่ม", "th", "before", "ดื่ม", 2]
] as const)("keeps the elapsed direction on its marked procedure in %s",
  (source, locale, relation, activity, minutes) => {
    const result = parseSig(source, { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    const views = [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
    for (const view of views) {
      const dosage = structuredClone(view);
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const wait = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.predicate.lemma === "wait");
      expect(wait?.args).toEqual([
        expect.objectContaining({ role: "duration", quantity: { value: minutes, unit: "min" } }),
        expect.objectContaining({ role: "activity", relation, text: activity })
      ]);
      expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 }).map(due =>
        [due.time, due.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2027-01-04T08:00:00+00:00", 1], ["2027-01-05T08:00:00+00:00", 1]
      ]);
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({
        totalUnits: 2, unit: "tab", quantityKind: "scheduled"
      });
    }
  });

it.each([
  ["Take 1 tablet daily. Wait 30 minutes before eating.", "en", true, "."],
  ["Take 1 tablet orally once daily; then wait 30 minutes before eating.", "en", false, "; then"],
  ["กิน 1 เม็ด ทางปาก วันละครั้ง; แล้วรอ 30 นาที ก่อนกินอาหาร", "th", false, "; แล้ว"]
] as const)("keeps the selected medication route and Wait's own activity in %s",
  (wording, locale, generated, connector) => {
    const initial = parseSig(wording, { locale });
    const source = generated ? formatSig(initial.fhir, "long", { locale, realizationMode: "roundtrip" }) : wording;
    const parsed = generated ? parseSig(source, { locale }) : initial;
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dosage = structuredClone(form);
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].route?.coding?.some(coding => coding.code === RouteCode["Oral route"])).toBe(true);
      const graph = rows[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{
        predicate: { lemma: "wait" },
        args: [{ role: "duration", quantity: { value: 30, unit: "min" } },
          { role: "activity", relation: "before" }]
      }]);
      expect(graph?.relations).toMatchObject([{ kind: "then", administrationSource: true, toActionIndex: 0 }]);
      const mark = graph?.relations?.[0].span;
      expect(mark && source.slice(mark.start, mark.end)).toBe(connector);
      expect(nextDueDosesDetailed(dosage, { ...period, limit: 2 }).map(due => due.administration.amounts?.[0].quantity?.value))
        .toEqual([1, 1]);
      expect(calculateTotalUnits({ ...period, dosage })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
