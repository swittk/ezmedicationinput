import { expect, it } from "vitest";
import {
  buildInstructionGraphExtension, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseInstructionGraphExtension, parseSig
} from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 10, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each(["monitor for bleeding", "watch for rash"])("keeps %s as advice on every execution wire", instruction => {
  const p = parseSig("Take 1 tablet now, then " + instruction + " every 6 hours for 3 days");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const actual = importCanonicalCourse(dosage).stages[0].administrations;
    const advice = actual.find(m => m.syntax?.instructionGraph?.actions.some(a => a.predicate.semanticClass === "observe"));
    expect(advice?.schedule).toBeUndefined();
    const action = advice?.syntax?.instructionGraph?.actions[0];
    expect(action?.args.map(a => [a.role, a.text])).toEqual([
      ["object", instruction.split(" ").slice(2).join(" ")], ["time", "every 6 hours"], ["duration", "for 3 days"]
    ]);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("keeps an explicitly sequenced advisory phase out of the dose schedule", () => {
  const p = parseSig("Take 1 tablet daily for 4 days, then monitor for bleeding every 6 hours for 3 days, " +
    "then take 2 tablets daily for 2 days");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(dosage);
    expect(course.stages.map(s => s.administrations.filter(m => m.amounts?.length)
      .map(m => [m.amounts![0].quantity?.value, m.schedule?.recurrence?.courseLength?.value])))
      .toEqual([[[1, 4]], [], [[2, 2]]]);
    expect(course.stages[1].administrations[0].anchoredLength?.quantity?.value).toBe(3);
    expect(formatSig(course, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/observe for bleeding for 3 days every 6 hours/i);
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00", "2027-01-03T09:00:00+00:00",
      "2027-01-04T09:00:00+00:00", "2027-01-08T09:00:00+00:00", "2027-01-09T09:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 12 }).totalUnits).toBe(8);
  }
});

it("does not clear a missing medication amount when observation is present", () => {
  const p = parseSig("Take daily, then monitor for bleeding every 6 hours");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/prescribed quantity/i);
  }
});

it("carries a provider's selected no-dose Action onto detached wires", () => {
  const p = parseSig("Take 1 tablet daily for 4 days, then surveil for rash every 6 hours for 3 days, " +
    "then take 2 tablets daily for 2 days", {
    instructionActionMap: { surveil: {
      code: "hospital-surveil", display: "Surveil", semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration",
      coding: { system: "urn:ward", code: "hospital-surveil" }
    } }
  });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const decoded = importCanonicalCourse(dosage);
    const advisory = decoded.stages[1].administrations[0];
    expect(advisory.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("hospital-surveil");
    expect(advisory.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBe(true);
    expect(nextDueDoses(dosage, query).slice(-2)).toEqual(["2027-01-08T09:00:00+00:00", "2027-01-09T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 12 }).totalUnits).toBe(8);
  }
});

it("does not promote original wire metadata to no-dose ownership", () => {
  const input = parseSig("Take 1 tablet now, then monitor for bleeding every 6 hours for 3 days");
  const graph = input.meta.canonical.course!.stages[0].administrations[1].syntax!.instructionGraph!;
  graph.primaryOwnership = { sourceExtensions: [{ url: "instructionOnly", valueBoolean: true }] };
  const wire = buildInstructionGraphExtension(graph)!;
  expect(parseInstructionGraphExtension([wire])?.primaryOwnership?.instructionOnly).toBeUndefined();
});
