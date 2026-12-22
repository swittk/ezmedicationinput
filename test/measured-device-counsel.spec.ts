import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation, FhirPeriodUnit, RouteCode,
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
const schedule = { durationValue: 2, durationUnit: FhirPeriodUnit.Day } as const;
const vaginal = "Insert 5 g vaginally at bedtime for 7 days.";
const thaiCounsel = "ใช้กระบอกสอดยา งดมีเพศสัมพันธ์ระหว่างการรักษา ห้ามสวนล้างช่องคลอด ยาอาจทำให้ถุงยางอนามัยชนิดลาเท็กซ์เสื่อมสภาพ.";

function forms(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(dosage => structuredClone(dosage));
}

describe("a selected applicator is not a second medication quantity", () => {
  it.each([
    [vaginal + " " + thaiCounsel, "th"],
    [vaginal + " Use vaginal applicator. Avoid intercourse during treatment. Do not douche vagina. May cause deterioration of latex condoms.", "en"],
  ] as const)("retains the actual dose and all local device and precaution instructions: %s", (source, locale) => {
    function verify(dosage: ReturnType<typeof forms>[number]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? []))
        .toEqual([expect.objectContaining({ value: 5, unit: "g" })]);
      const medication = members.find(member => member.amounts?.length)!;
      expect(medication.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Per vagina"] }));
      expect(medication.schedule?.recurrence).toMatchObject({ anchors: ["HS"], courseLength: { value: 7 } });
      const duration = medication.schedule?.recurrence?.courseLength;
      expect(duration?.code ?? duration?.unit).toBe("d");
      expect(medication.predicate).toBeUndefined();
      const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => action.predicate.lemma)).toEqual(["use", "avoid", "douche", "cause"]);
      expect(actions[0].args).toEqual([expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "vaginal-applicator",
        coding: expect.objectContaining({ code: "336660008" })
      })]);
      expect(actions[1].args).toEqual([
        expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "intercourse" }),
        expect.objectContaining({ role: AdviceArgumentRole.Activity, relation: AdviceRelation.During,
          conceptId: "treatment-course-activity" }),
      ]);
      expect(actions[2]).toMatchObject({ polarity: AdvicePolarity.Negate, args: [
        expect.objectContaining({ role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: "76784001" }) }),
      ] });
      expect(actions[3]).toMatchObject({ modality: AdviceModality.May, args: [
        expect.objectContaining({ role: AdviceArgumentRole.Object, conceptId: "latex-condom-deterioration" }),
      ] });
      expect(nextDueDosesDetailed(dosage, query).map(v =>
        [v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value, v.asNeeded]))
        .toEqual([["22:00", 5, false], ["22:00", 5, false]]);
      expect(calculateTotalUnits({ ...query, ...schedule, dosage })).toMatchObject({ totalUnits: 10, unit: "g" });
    }
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of forms(parsed)) {
      verify(dosage);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        const generated = parseSig(text, { locale });
        expect(generated.meta.leftoverText).toBeUndefined();
        for (const wire of forms(generated)) verify(wire);
      }
    }
  });

  it("does not equate a different explicitly named condom material with latex", () => {
    const source = vaginal + " Use vaginal applicator. May cause deterioration of polyurethane condoms.";
    for (const dosage of forms(parseSig(source))) {
      const actions = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const effect = actions.find(action => action.predicate.lemma === "cause")!;
      expect(effect.modality).toBe(AdviceModality.May);
      expect(effect.args[0].text).toBe("deterioration of polyurethane condoms");
      expect(effect.args[0].conceptId).not.toBe("latex-condom-deterioration");
      expect(effect.args[0].components?.some(part => part.coding?.code === "706507009")).not.toBe(true);
    }
  });

  it("keeps an explicitly measured applicatorful as its own ordered quantity", () => {
    for (const dosage of forms(parseSig(vaginal + " Use 1 applicator at noon."))) {
      expect(nextDueDosesDetailed(dosage, query).map(v => [
        v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value, v.administration.amounts?.[0].quantity?.unit,
      ])).toEqual([["12:00", 1, "applicatorful"], ["22:00", 5, "g"]]);
      expect(() => calculateTotalUnits({ ...query, ...schedule, dosage }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });

  it("does not invent a host prescription from a standalone tool instruction", () => {
    for (const dosage of forms(parseSig("Use vaginal applicator."))) {
      const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []).map(a => a.predicate.lemma)).toEqual(["use"]);
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, ...schedule, dosage }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });
});
