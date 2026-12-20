import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("shared prohibition after two independently timed sites", () => {
  it.each(["to the left arm", "apply to the left arm"])(
    "retains both applications and prohibits both procedures with %s", left => {
      const source = `Apply to the right arm every 8 hours and ${left} every 12 hours. Do not rub the skin or wash the area.`;
      const value = parseSig(source, { locale: "en" });
      const start = "2026-01-02T00:00:00Z";
      const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3 };
      for (const input of [value.meta.canonical.course!, value.fhir, value.fhirNext]) {
        const { stages } = importCanonicalCourse(input);
        expect(stages).toHaveLength(1);
        const members = stages[0].administrations;
        expect(members.map(m => [
          m.method?.coding?.[0]?.code, m.target?.coding?.[0]?.code,
          m.schedule?.recurrence?.period, m.schedule?.recurrence?.periodUnit
        ])).toEqual([
          ["738991002", "53120007:272741003=24028007", 8, "h"],
          ["738991002", "53120007:272741003=7771000", 12, "h"]
        ]);
        for (const member of members) {
          expect(member.choice).toBeUndefined();
          expect(member.amounts?.length ?? 0).toBe(0);
          const actions = member.syntax!.instructionGraph!.actions;
          expect(actions.map(a => [a.predicate.lemma, a.polarity, a.args[0].conceptId])).toEqual([
            ["rub", "negate", "skin"], ["wash", "negate", "area"]
          ]);
          expect(actions[1].polaritySource).toBe("shared");
          expect(actions[1].args[0]).toMatchObject({
            role: "site", text: "the area", coding: { code: "area" },
            span: { start: source.indexOf("the area"), end: source.indexOf("the area") + 8 }
          });
          if (input === value.meta.canonical.course)
            expect(actions[1].args[0].administrationSiteReference).toBe(true);
        }
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toBe("Apply the medication every 8 hours to the right arm; Apply the medication every 12 hours to the left arm. Do not rub the skin; do not wash the area.");
        expect(th).toBe("ทาบริเวณแขนขวา ทุก 8 ชั่วโมง; ทาบริเวณแขนซ้าย ทุก 12 ชั่วโมง. ห้ามถูผิวหนัง; ห้ามล้างบริเวณ.");
        expect(nextDueDoses(input, query)).toEqual([
          "2026-01-02T00:00:00+00:00", "2026-01-02T00:00:00+00:00", "2026-01-02T08:00:00+00:00"
        ]);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
          .toThrow(/prescribed quantity per administration is missing/i);
      }
    }
  );
});

it.each(["", "."])("keeps a shared modal on both actions after a daily dose, ending %j", stop => {
  const value = parseSig("Take 1 tablet daily. Must not crush and chew the tablet" + stop, { locale: "en" });
  expect(value.meta.leftoverText).toBeFalsy();
  for (const input of [value.meta.canonical.course!, value.fhir, value.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(members[0].syntax?.instructionGraph?.actions.map(action =>
      [action.predicate.lemma, action.polarity, action.modality])).toEqual([
      ["crush", "negate", "must"], ["chew", "negate", "must"]
    ]);
  }
});
