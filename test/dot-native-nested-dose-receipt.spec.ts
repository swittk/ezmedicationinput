import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each(["before", "after"] as const)("retains the medication amount and cadence in a selected %s event", relation => {
  const parsed = parseSig("Rinse mouth " + relation + " inhaling 2 puffs twice daily");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const doses = course.stages.flatMap(stage => stage.administrations);
    expect(doses).toHaveLength(1);
    expect(doses[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "puff" });
    expect(doses[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const graph = doses[0].syntax?.instructionGraph;
    const actions = graph?.actions;
    const rinse = actions?.findIndex(action => action.predicate.lemma === "rinse_mouth");
    const inhalation = actions?.findIndex(action => action.predicate.lemma === "inhale");
    expect(rinse).toBeGreaterThanOrEqual(0);
    expect(inhalation).toBeGreaterThanOrEqual(0);
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      fromActionIndex: rinse, toActionIndex: inhalation, kind: relation
    }));
  }
});

it.each(["before", "after"] as const)("retains the dose-led target of a procedure written %s it", relation => {
  const parsed = parseSig("Wash hands " + relation + " 1 drop OD BID");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dose = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages[0].administrations[0];
    expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const text = formatSig(form, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
    expect(text).toContain("wash");
    expect(text).toContain("instill");
    expect(text.indexOf("wash") < text.indexOf("instill")).toBe(relation === "before");
  }
});

it("retains the separately selected hand-wash, eye target, dose and cadence", () => {
  const parsed = parseSig("ล้างมือก่อน 1 หยด ตาขวา วันละ 2 ครั้ง");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dose = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages[0].administrations[0];
    expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(dose.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "wash" })
    }));
    const text = formatSig(form, "long", { locale: "th", realizationMode: "normalized" });
    expect(text).toContain("ตาขวา");
    expect(text.indexOf("ล้าง")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("หยอด")).toBeGreaterThan(text.indexOf("ล้าง"));
  }
});
