import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const anchor = { orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00", timeZone: "Asia/Bangkok", limit: 10 };

it.each(["take as needed for pain", "use as needed for pain", "take PRN for nausea", "take by mouth PRN for nausea"])(
  "keeps the selected indication on the compatible successor: %s", suffix => {
    const result = parseSig("Take 2 tablets daily for 3 days then " + suffix + ".");
    expect(result.meta.leftoverText).toBeUndefined();
    for (const output of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const [first, second] = importCanonicalCourse(JSON.parse(JSON.stringify(output))).stages;
      const original = first.administrations[0], successor = second.administrations[0];
      expect(original.asNeeded).not.toBe(true);
      expect(original.schedule?.recurrence?.courseLength?.value).toBe(3);
      expect(successor.asNeeded).toBe(true);
      expect(successor.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(successor.schedule?.recurrence?.frequency).toBeUndefined();
      expect(successor.schedule?.recurrence?.courseLength).toBeUndefined();
    }
    const reason = suffix.endsWith("pain") ? "pain" : "nausea";
    expect(result.meta.canonical.course!.stages[1].administrations[0].syntax?.prn?.reason?.text).toBe(reason);
    expect(result.fhir[1].asNeededFor?.[0]?.text?.toLowerCase()).toBe(reason);
    expect(result.fhirNext.step[1].component[0].asNeededFor?.[0]?.text?.toLowerCase()).toBe(reason);
    for (const serialized of [result.fhir, result.fhirNext]) {
      expect(nextDueDoses(JSON.parse(JSON.stringify(serialized)), anchor)).toHaveLength(3);
    }
  }
);

it.each(["inject", "apply"])("never gives the prior oral tablet or route to %s", verb => {
  const result = parseSig("Take 2 tablets daily for 3 days then " + verb + " as needed.");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const output of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const [first, second] = importCanonicalCourse(JSON.parse(JSON.stringify(output))).stages;
    const original = first.administrations[0], successor = second.administrations[0];
    expect(original.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(successor.method?.text?.toLowerCase()).toBe(verb);
    expect(successor.asNeeded).toBe(true);
    expect(successor.amounts?.[0]?.quantity).toBeUndefined();
    expect(successor.route?.coding?.[0]?.code).not.toBe(original.route?.coding?.[0]?.code);
    expect(successor.schedule?.recurrence?.courseLength).toBeUndefined();
  }
});
