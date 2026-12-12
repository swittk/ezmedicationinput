import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function administrations(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(view =>
    importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations));
}

it("keeps an immediately preceding scalp cadence and PRN outside the measured oral calendar", () => {
  for (const [first, ...oral] of administrations("Rub into the scalp twice daily as needed Take 1 tablet at bedtime " +
      "and at noon and in the morning and in the evening on Tuesdays and Thursdays hold the bedtime dose on Tuesday.")) {
    expect(first.target?.text).toBe("scalp");
    expect(first.asNeeded).toBe(true);
    expect(first.amounts?.length ?? 0).toBe(0);
    expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(first.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["EVE", "HS", "MORN", "NOON"]);
    for (const r of oral) {
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(r.asNeeded).toBeFalsy();
      const t = r.schedule?.recurrence;
      expect(t?.frequency).not.toBe(2);
      const held = t?.anchors?.includes("HS");
      expect(t?.dayOfWeek).toEqual(held ? ["thu"] : ["tue", "thu"]);
      expect(r.excludedWeekdays ?? []).toEqual(held ? ["tue"] : []);
    }
  }
});

it("retains the preparation and its own administration before a separately measured liquid", () => {
  for (const [first, ...oral] of administrations("Pour 1 mL into the palm; apply to the arm twice daily, " +
      "Take 5 mL at bedtime and at noon and in the morning on Tuesdays and Thursdays. Hold the morning dose on Tuesday.")) {
    expect(first.target?.text).toBe("arm");
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mL" });
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(first.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply"]);
    expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["HS", "MORN", "NOON"]);
    for (const r of oral) {
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(r.target).toBeUndefined();
      const t = r.schedule?.recurrence;
      expect(t?.dayOfWeek).toEqual(t?.anchors?.includes("MORN") ? ["thu"] : ["tue", "thu"]);
    }
  }
});
