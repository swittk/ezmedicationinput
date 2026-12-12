import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseInstructionGraphExtension, projectCanonicalCourse,
  type FhirDosage, type FhirExtension
} from "../src";

const start = "2027-01-01T00:00:00Z";
const before = { url: "beforeClockOption", valueTime: "08:00:00" };
const after = { url: "afterClockOption", valueTime: "17:00:00" };
const note = { url: "urn:clinic:round-note", valueString: "First window" };
const field = { url: "urn:clinic:detail", id: "note-2", extension: [{ url: "value", valueDecimal: 99 }] };
const measure = (id: string, valueDecimal: number): FhirExtension => ({
  url: "quantity", id, extension: [{ url: "value", valueDecimal }, { url: "unit", valueString: "min" }]
});
const lead = measure("lead", 15);

function supplied(children: FhirExtension[], label = ""): FhirDosage {
  const text = "Rinse 10 mL for 30 seconds twice daily" + (label ? " " + label : "");
  return {
    doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
    timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Day, frequency: 2 } },
    extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph", extension: [
        { url: "sourceText", valueString: text }, { url: "sourceLocale", valueCode: "en" },
        { url: "primaryOwnership", extension: [
          { url: "resolved", valueBoolean: true }, { url: "administrationActionIndex", valueInteger: 0 }
        ] },
        { url: "action", extension: [
          { url: "force", valueCode: "sequence" }, { url: "predicateLemma", valueString: "rinse" },
          { url: "predicateDisplay", valueString: "Rinse" }, { url: "sourceText", valueString: text },
          { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: text.length },
          { url: "argument", extension: [
            { url: "role", valueCode: "time" }, ...(label ? [{ url: "text", valueString: label }] : []),
            { url: "clockWindowOption", id: "first", extension: children }, after
          ] }
        ] }
      ]
    }]
  };
}

it("retains an exact clock offset across unrelated window annotations", () => {
  for (const children of [[before, lead], [before, note, lead], [before, lead, note],
    [note, before, lead], [before, field, note, lead]]) {
    const row = supplied(children, "15 minutes before 08:00 or after 17:00");
    const original = structuredClone(row);
    const native = importCanonicalCourse([row]);
    const wires = projectCanonicalCourse(native);
    for (const input of [row, [row], native, structuredClone(wires.fhir), structuredClone(wires.fhirNext)]) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const options = member.syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)!.clockAlternatives!;
      expect(options).toMatchObject([
        { relation: "before", time: "08:00:00", windowId: "first", quantity: { id: "lead", value: 15, unit: "min" } },
        { relation: "after", time: "17:00:00" }
      ]);
      expect(options[1].quantity).toBeUndefined();
      expect(options[0].windowExtensions ?? []).toEqual(children.filter(c => c === note || c === field));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/15 นาที.*08:00.*หรือ.*17:00/);
      for (const clock of ["07:45", "07:30", "07:50", "07:55"]) {
        const rounds = [clock, "18:00"];
        const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
          frequencyDefaults: { byCode: { BID: rounds }, byFrequency: { "freq:2/d": rounds } } };
        const supply = () => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
        if (clock === "07:45") {
          const due = ["2027-01-01T07:45:00+00:00", "2027-01-01T18:00:00+00:00"];
          expect(nextDueDoses(input, query)).toEqual(due);
          expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual(due);
          expect(supply()).toMatchObject({ totalUnits: 20, unit: "mL" });
        } else {
          const review = expect.objectContaining({ code: "timing-required" });
          expect(() => nextDueDoses(input, query)).toThrowError(review);
          expect(() => nextDueDosesDetailed(input, query)).toThrowError(review);
          expect(supply).toThrowError(review);
        }
      }
      expect(input).toStrictEqual(saved);
    }
    expect(row).toStrictEqual(original);
  }
});

it("keeps each measured limit with its own clock inside a compound window", () => {
  const lower = { url: "afterClockOption", valueTime: "07:15:00" };
  const row = supplied([lower, note, measure("lag", 30), before, field, lead]);
  const options = parseInstructionGraphExtension(row.extension)!.actions[0].args[0].clockAlternatives!;
  expect(options[0]).toMatchObject({
    relation: "after", time: "07:15:00", quantity: { id: "lag", value: 30, unit: "min" },
    and: [{ relation: "before", time: "08:00:00", quantity: { id: "lead", value: 15, unit: "min" } }],
    windowExtensions: [note, field]
  });
  expect(options[1].quantity).toBeUndefined();
  const lowerBare = supplied([lower, note, before, field, lead]);
  const limit = parseInstructionGraphExtension(lowerBare.extension)!.actions[0].args[0].clockAlternatives![0];
  expect(limit.quantity).toBeUndefined();
  expect(limit.and![0].quantity).toMatchObject({ id: "lead", value: 15 });
});

it("does not assign a quantity across a missing or unrecognized clock value", () => {
  const unknown = { url: "afterClockOption", extension: [field] };
  for (const children of [[before, unknown, lead], [lead, before, note], [before, note]]) {
    const row = supplied(children);
    const limit = parseInstructionGraphExtension(row.extension)!.actions[0].args[0].clockAlternatives![0];
    expect(limit.quantity).toBeUndefined();
    expect(limit.windowExtensions).toEqual(children.filter(c => c !== before));
  }
});
