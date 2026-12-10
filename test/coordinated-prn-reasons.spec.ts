import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";
import { parseClauseSign } from "../src/parser";

describe("coordinated explicit indications", () => {
  it.each([
    ["PRN nausea or PRN fever", ["nausea", "fever"], [undefined, undefined]],
    ["at onset of migraine or PRN pain or PRN fever", ["migraine", "pain", "fever"], ["onset", undefined, undefined]],
    ["PRN pain or at onset of migraine or at onset of headache", ["pain", "migraine", "headache"], [undefined, "onset", "onset"]],
    ["at onset of migraine or at onset of headache", ["migraine", "headache"], ["onset", "onset"]]
  ] as const)("closes the selected OR for %s", (phrase, labels, triggers) => {
    const source = "Take 1 tablet " + phrase;
    const { synsem } = parseClauseSign(source);
    expect(synsem.cont.coordinationMarker).toBeUndefined();
    const indication = synsem.valence.prn!;
    expect(source.slice(indication.sourceRange!.start, indication.sourceRange!.end)).toBe(phrase);
    expect(indication.reasons?.map(reason => reason.text)).toEqual(labels);
    expect(indication.reasons?.map(reason => reason.triggerPhase)).toEqual(triggers);
    expect(indication.triggerPhase).toBe(triggers.every(t => t === "onset") ? "onset" : undefined);
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(view);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const reasons = projectCanonicalCourse(course).fhirNext.step[0].component[0].asNeededFor!;
      expect(reasons.map(reason => reason.text)).toEqual(labels);
      expect(reasons.map(reason => reason.extension?.find(e => e.url.endsWith("prn-trigger-phase"))?.valueCode))
        .toEqual(triggers);
    }
  });

  it.each(["PRN nausea", "as needed for headache", "at onset of migraine"])(
    "keeps the six-hour period as timing after %s", lead => {
      const p = parseSig("Take 1 tablet " + lead + " or PRN fever every 6 hours");
      for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
        const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(1);
        expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(rows[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("every 6 hours");
      }
    });

  it.each(["2 tablets", "take 2 tablets"])("keeps a separate amount in the right member with %s", dose => {
    const p = parseSig("Take 1 tablet at onset of migraine or " + dose + " PRN fever");
    expect(p.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    expect(p.fhir.map(row => row.asNeededFor?.map(reason => reason.text))).toEqual([["migraine"], ["fever"]]);
  });
});
