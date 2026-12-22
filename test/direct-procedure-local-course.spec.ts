import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const skin = "Clean the skin PRN twice daily for 4 days.";
const capsules = "Take 2 capsules at bedtime for 2 days.";
const wound = "ทำความสะอาดแผล วันละ 2 ครั้ง PRN เป็นเวลา 5 วัน.";
const tablet = "กิน 1 เม็ดทุกวัน.";

it.each([
  ["en", skin, capsules], ["en", capsules, skin],
  ["th", wound, tablet], ["th", tablet, wound],
  ["en", skin, "Take 2 capsules at bedtime as needed for pain."]
] as const)("preserves the two instructions in %s — %s %s", (locale, first, second) => {
  const source = first + " " + second;
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  const thai = locale === "th";
  const pain = second.endsWith("for pain.");
  for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(original))).stages.flatMap(s => s.administrations);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(a => a.predicate.lemma === "clean");
    const need = { role: "manner", text: "PRN", asNeeded: true };
    const cadence = { role: "time", normalized: "BID" };
    expect(actions).toMatchObject([{ args: [
      { role: "site", conceptId: thai ? "wound" : "skin" },
      ...(thai ? [cadence, need] : [need, cadence]),
      { role: "duration", quantity: { value: thai ? 5 : 4, unit: "d" } }
    ] }]);
    for (const arg of actions[0].args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toMatchObject([{ amounts: [{ quantity: thai ? { value: 1, unit: "tab" } : { value: 2, unit: "cap" } }] }]);
    const [dose] = doses;
    expect(dose.target).toBeUndefined();
    expect(Boolean(dose.asNeeded)).toBe(pain);
    expect(dose.syntax?.prn?.reason?.text).toBe(pain ? "pain" : undefined);
    expect(dose.schedule?.recurrence).toMatchObject(thai ? { frequency: 1, period: 1, periodUnit: "d" } : { anchors: ["HS"] });
    expect(dose.schedule?.recurrence?.courseLength?.value).toBe(thai || pain ? undefined : 2);
  }
});
