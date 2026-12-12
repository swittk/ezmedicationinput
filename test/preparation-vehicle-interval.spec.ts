import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("retains the mixing frequency on a standalone sachet without prescribing the water", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "theme", quantity: { value: 1, unit: "sachet" } },
      { role: "time", normalized: "BID" },
      { role: "substance", relation: "in", conceptId: "water", quantity: { value: 30, unit: "mL" } }
    ]);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Mix 1 sachet in 30 mL water twice daily.");
  }
});

it("uses the prepared sachet for an explicit consuming head in English and Thai", () => {
  for (const source of ["Mix 1 sachet twice daily in 30 mL water then drink",
    "ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร แล้วดื่ม"]) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "mix" }, args: [
          { role: "theme", quantity: { value: 1, unit: "sachet" } },
          { role: "substance", relation: "in", quantity: { value: 30, unit: "mL" } }
        ] },
        { predicate: { lemma: "drink" } }
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "sachet" });
      expect(nextDueDoses(input, { ...query, limit: 2 }))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    }
  }
});

it("retains the packet dose when an interval intervenes before the mixing medium", () => {
  for (const input of views(parseSig("Mix 2 packets every 8 hours in 120 mL water and drink"))) {
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 42, unit: "packet" });
  }
});

it("keeps the independently measured drink separate from twice daily mixing", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water then drink 15 mL once daily"))) {
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 105, unit: "mL" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Mix 1 sachet in 30 mL water twice daily; then drink 15 mL once daily.");
  }
});

it("keeps a separately timed tablet after a measured mixing instruction", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water then take 1 tablet once daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "theme", quantity: { value: 1, unit: "sachet" } },
      { role: "time", normalized: "BID" },
      { role: "substance", quantity: { value: 30, unit: "mL" } }
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("retains the prescribed concentrate and the independent destination volume", () => {
  for (const input of views(parseSig("Dilute 5 mL twice daily in 30 mL water then drink"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 5, unit: "mL" } },
      { role: "destination", quantity: { value: 30, unit: "mL" } }
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it("preserves an actual nasal route with its prescribed actuation", () => {
  for (const input of views(parseSig("Spray 1 puff IN twice daily"))) {
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 14, unit: "puff" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Spray 1 puff via nasal route twice daily.");
  }
});

it("keeps a clinic supplied material label on the governed vehicle only", () => {
  const parsed = parseSig("Mix 1 sachet twice daily in 30 mL water", {
    instructionConceptMap: { water: {
      role: AdviceArgumentRole.Material, display: "clinic water", code: "local-water", i18n: { th: "น้ำคลินิก" }
    } }
  });
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
      role: "material", conceptId: "local-water", quantity: expect.objectContaining({ value: 30, unit: "mL" })
    }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Mix 1 sachet in 30 mL clinic water twice daily.");
  }
});
