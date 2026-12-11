import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 2 };
function forms(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(form => JSON.parse(JSON.stringify(form)));
}

describe("unit selection with a resolved timing reference", () => {
  const first = "Take 1 tablet at 08:00 and 20:00 for 3 days, then ";
  it.each([
    [first + "take about 2 at the same times", "about 2", 2, "~"],
    [first + "take 1/2 at the same times", "1/2", 0.5, undefined],
    [first + "take 2 PO at the same times", "2", 2, undefined],
    ["กิน 1 เม็ด เวลา 08:00 และ 20:00 3 วัน แล้วรับประทาน 2 เวลาเดิม", "2", 2, undefined],
    ["กิน 1 เม็ด เวลา 08:00 และ 20:00 3 วัน แล้วกินประมาณ 2 เวลาเดิม", "ประมาณ 2", 2, "~"]
  ] as const)("uses the local measured argument in %s", (source, text, value, comparator) => {
    const member = parseClauseSign(source)!.synsem.cont.utterance!.members[1].synsem;
    const binding = member.head.dose!.actionBinding!;
    expect(member.valence.instructionActions).toContain(binding.frame);
    expect(binding.frame.args).toContain(binding.argument);
    expect(binding.argument.text).toBe(text);
    expect(binding.argument.quantity).toMatchObject({ value, unit: "tab" });
    expect(binding.argument.quantity?.comparator).toBe(comparator);
    expect(member.valence.instructionAmounts?.[0].dose).toBe(member.head.dose);
    for (const input of forms(parseSig(source))) {
      const saved = JSON.stringify(input), dose = importCanonicalCourse(input).stages[1].administrations[0];
      expect(dose.amounts[0].quantity).toMatchObject({ value, unit: "tab" });
      expect(dose.amounts[0].quantity?.comparator).toBe(comparator);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains the caller's measured unit and local fractional value", () => {
    const parsed = parseSig("Take 1 tabule at 08:00 for 3 days, then take 1/2 at the same time",
      { unitMap: { tabule: "tab" } });
    for (const dosage of forms(parsed)) {
      expect(calculateTotalUnits({ ...query, from: query.orderedAt, dosage, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3.5, unit: "tab" });
    }
  });

  it("a local medication default can supply the independent head's unit", () => {
    const parsed = parseSig(first + "give 2 at the same times", { context: { defaultUnit: "mL" } });
    expect(parsed.meta.canonical.clauses[1].provisionalSchedule).toBeUndefined();
    for (const dosage of forms(parsed)) {
      expect(importCanonicalCourse(dosage).stages[1].administrations[0].amounts[0].quantity)
        .toMatchObject({ value: 2, unit: "mL" });
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "mL" });
    }
  });
});
