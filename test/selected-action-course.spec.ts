import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  eventClock: { HS: "22:00" }, durationValue: 7, durationUnit: "d" as const
};

function views(parsed: ReturnType<typeof parseSig>) {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  return [
    fresh(parsed.meta.canonical.course), fresh(parsed.fhir), fresh(parsed.fhirNext),
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course))
  ];
}

const contactChoice = "Take 1 tablet daily or leave on for 5 minutes twice daily for 7 days";

it("keeps the bounded procedure separate from the daily tablet", () => {
  const parsed = parseSig(contactChoice);
  expect(parsed.shortText).toContain("or Leave on for 5 minutes twice daily for 7 days");
  for (const input of views(parsed)) {
    const canonical = importCanonicalCourse(input);
    const [tablet, procedure] = canonical.stages[0].administrations;
    expect(tablet.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(procedure.schedule).toBeUndefined();
    expect(procedure.amounts).toBeUndefined();
    expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "leave" },
      args: [
        { role: "duration", quantity: { value: 5, unit: "min" } },
        { role: "time", normalized: "BID" },
        { role: "duration", relation: "for", quantity: { value: 7, unit: "d" } }
      ]
    }]);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain("once daily or Leave on for 5 minutes twice daily for 7 days");
    expect(th).toContain("วันละครั้ง หรือ ทิ้งไว้ 5 นาทีวันละ 2 ครั้ง เป็นเวลา 7 วัน");
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    const medication = { ...week, alternativeChoices: { [tablet.choice!.groupId]: tablet.choice!.branchId } };
    const local = { ...week, alternativeChoices: { [procedure.choice!.groupId]: procedure.choice!.branchId } };
    expect(calculateTotalUnits({ dosage: input, ...medication })).toMatchObject({
      totalUnits: 7, unit: "tab", quantityKind: "scheduled"
    });
    expect(nextDueDoses(input, local)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...local })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains the complete registered wording of a procedure with two durations", () => {
  const parsed = parseSig(contactChoice), stock = getInstructionActionLocaleAdapter("en");
  const phrase = "Keep in place for five minutes twice daily for one week";
  try {
    registerInstructionActionLocaleAdapter({ ...stock, render(key, input) {
      if (input.frame.predicate.lemma === "leave") return phrase;
      return stock.render(key, input);
    } });
    for (const input of views(parsed)) {
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toBe("Choose one: Take 1 tablet orally once daily or " + phrase + ".");
    }
  } finally { registerInstructionActionLocaleAdapter(stock); }
});

it("keeps a three-day medication course separate from a seven-day procedure", () => {
  const source = "Take 1 tablet daily for 3 days or leave on for 5 minutes twice daily for 7 days";
  for (const input of views(parseSig(source))) {
    const [tablet, procedure] = importCanonicalCourse(input).stages[0].administrations;
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain("once daily for 3 days or Leave on for 5 minutes twice daily for 7 days");
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain("วันละครั้ง เป็นเวลา 3 วัน หรือ ทิ้งไว้ 5 นาทีวันละ 2 ครั้ง เป็นเวลา 7 วัน");
    expect(procedure.schedule).toBeUndefined();
    const alternativeChoices = { [tablet.choice!.groupId]: tablet.choice!.branchId };
    expect(calculateTotalUnits({ dosage: input, ...week, alternativeChoices })).toMatchObject({
      totalUnits: 3, unit: "tab", quantityKind: "scheduled"
    });
  }
});
