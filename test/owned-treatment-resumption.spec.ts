import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, RouteCode, calculateTotalUnits,
  formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const after = "เหน็บช่องคลอดครั้งละ 1 เม็ด วันละครั้งก่อนนอน หากมีประจำเดือนให้หยุดยา เริ่มเหน็บต่อหลังประจำเดือนหมด";
const when = "เหน็บยา 1 เม็ด ทางช่องคลอดก่อนนอนทุกวัน ถ้ามีประจำเดือนให้เว้นยา แล้วเหน็บต่อเมื่อประจำเดือนหมด";
const extra = ". Take 2 tablets daily at noon.";
const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(dosage => structuredClone(dosage));
}

describe("an authored conditional pause keeps its own course before resumption", () => {
  it.each([
    [after, "after", false], [when, "when", false],
    [after + extra, "after", true], [when + extra, "when", true],
  ] as const)("keeps the selected pause and resumption on the original treatment: %s", (source, relation, followed) => {
    function verify(dosage: ReturnType<typeof views>[number]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members.flatMap(member => member.amounts?.map(a => a.quantity?.value) ?? []))
        .toEqual(followed ? [1, 2] : [1]);
      const medication = members.find(member =>
        member.route?.coding?.some(code => code.code === RouteCode["Per vagina"]))!;
      expect(medication.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(medication.schedule?.recurrence).toMatchObject({ anchors: ["HS"], frequency: 1 });
      expect(medication.predicate).toBeUndefined();
      expect(medication.phaseEnd).toBeUndefined();
      const graph = medication.syntax?.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["stop", "resume-insertion"]);
      const guarded = graph.relations?.filter(edge => edge.kind === AdviceRelation.If) ?? [];
      expect(guarded.map(edge => edge.toActionIndex)).toEqual(relation === "when" ? [0, 1] : [0]);
      expect(guarded.map(edge => edge.condition)).toEqual(guarded.map(() =>
        expect.objectContaining({ conceptId: "menstruation-present" })));
      expect(graph.relations?.filter(edge => edge.kind === AdviceRelation.Then)).toEqual([
        expect.objectContaining({ fromActionIndex: 0, toActionIndex: 1 }),
      ]);
      if (relation === "after") {
        expect(graph.actions[1].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, conceptId: "menstruation-end",
        }));
      } else expect(graph.relations?.filter(edge => edge.kind === AdviceRelation.When)).toEqual([
        expect.objectContaining({ toActionIndex: 1, condition: expect.objectContaining({ conceptId: "menstruation-end" }) }),
      ]);

      if (followed) {
        const noon = members.find(member => member.amounts?.[0].quantity?.value === 2)!;
        expect(noon.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(noon.schedule?.recurrence).toMatchObject({ anchors: ["NOON"] });
        expect(noon.predicate).toBeUndefined();
        expect(noon.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
      }
      const window = { ...query, limit: followed ? 4 : 2 };
      for (const state of [false, true]) {
        expect(nextDueDosesDetailed(dosage, { ...window, evaluateCondition: () => state }).map(v =>
          [v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value, v.asNeeded]))
          .toEqual(followed ? [["12:00", 2, false], ["22:00", 1, false], ["12:00", 2, false], ["22:00", 1, false]]
            : [["22:00", 1, false], ["22:00", 1, false]]);
        expect(calculateTotalUnits({ ...window, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
          evaluateCondition: () => state })).toMatchObject({ totalUnits: followed ? 6 : 2, unit: "tab" });
      }
    }

    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of views(parsed)) {
      verify(dosage);
      for (const locale of ["th", "en"] as const) {
        const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        const reparsed = parseSig(text, { locale });
        expect(reparsed.meta.leftoverText).toBeUndefined();
        for (const wire of views(reparsed)) verify(wire);
      }
    }
  });
});
