import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig,
  importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, withPrimitiveTranslation
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]
    .map(input => ({ input, graph: importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph! }));
}


describe("Measured procedure limits with shared and independent governors", () => {
  const base = "Rinse 10 mL for 30 seconds twice daily ";
  const start = "2027-01-04T00:00:00Z";
  const rounds = (...clocks: string[]) => ({ from: start, orderedAt: start, timeZone: "UTC", limit: clocks.length,
    frequencyDefaults: { byCode: { [clocks.length === 1 ? "QD" : "BID"]: clocks },
      byFrequency: { ["freq:" + clocks.length + "/d"]: clocks } } });
  const invalid = expect.objectContaining({ code: "timing-required" });

  it.each([
    ["15 minutes before 08:00 or 20:00", "19:45", "19:55"],
    ["15 minutes before 08:00 or half an hour after 17:00", "17:30", "17:31"]
  ])("enforces each measured alternative in %s", (limits, second, early) => {
    for (const { input, graph } of views(base + limits)) {
      const options = graph.actions[0].args.find(arg => arg.clockAlternatives)?.clockAlternatives;
      expect(options?.[0].quantity).toMatchObject({ value: 15, unit: "min" });
      expect(options?.[1].quantity).toMatchObject(second === "19:45" ?
        { value: 15, unit: "min" } : { value: 0.5, unit: "h" });
      expect(nextDueDoses(input, rounds("07:45", second)).map(t => t.slice(11, 16))).toEqual(["07:45", second]);
      const query = rounds("07:45", early);
      expect(() => nextDueDosesDetailed(input, query)).toThrow(invalid);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrow(invalid);
    }
  });

  it.each(["20:00", "before 20:00"])("resets the shared offset only at a new governor in %s", right => {
    for (const { graph } of views("Reinsert the ring 15 minutes before 08:00 or " + right)) {
      const args = graph.actions[0].args;
      expect(args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      const options = args.find(arg => arg.clockAlternatives)?.clockAlternatives;
      expect(options?.[0].quantity?.value).toBe(15);
      expect(options?.[1].quantity?.value).toBe(right === "20:00" ? 15 : undefined);
    }
  });

  it.each(["15 minutes before", "15 minutes after"])("keeps a shared %s offset off the ring object", lead => {
    for (const { graph } of views("Reinsert the ring " + lead + " 08:00 and 20:00")) {
      const args = graph.actions[0].args;
      expect(args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.quantity?.value)).toEqual([15, 15]);
    }
  });

  it("presents both independently governed clock limits", () => {
    for (const { input } of views("Reinsert the ring before 08:00 and after 20:00")) {
      const output = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(output).toMatch(/before 08:00.*after 20:00/i);
    }
  });
});


describe("Thai placement with a translated anatomical site", () => {
  const system = "http://snomed.info/sct";
  const daily = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
  const nominal = "ข้อศอกซ้ายด้านนอก";
  for (const kind of ["same", "stock", "independent", "whole"]) it.each([5, 6])(
    "preserves the " + kind + " spatial target in R%s", version => {
    const text = "left elbow";
    const coding = [{ system, code: "368148009", display: text,
      ...(kind !== "stock" ? { _display: withPrimitiveTranslation(undefined, "th", nominal) } : {}) }];
    const target = kind === "independent" ? { text: "right wrist" } : { text };
    const site = { text, coding,
      ...(kind === "whole" ? { _text: withPrimitiveTranslation(undefined, "th", "เหนือข้อศอกซ้ายด้านนอก") } : {}),
      extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation",
      extension: [{ url: "relationText", valueString: "above" },
        { url: "target", valueCodeableConcept: target }] }] };
    const row = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site, timing: daily };
    const input = version === 5 ? fresh(row) :
      fresh({ step: [{ component: [{ ...row, site: { concept: site } }] }] });
    const output = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    const label = kind === "stock" ? "ข้อศอกซ้าย" : nominal;
    expect(output.split(label), output).toHaveLength(2);
    expect(output.split("เหนือ")).toHaveLength(2);
    expect(output).toContain("เหนือ" + (kind === "independent" ? "ข้อมือขวา" : label));
  });
});
