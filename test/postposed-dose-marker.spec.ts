import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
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

const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
const untimed = expect.objectContaining({ code: "timing-required" });

it("keeps a postposed indication on the tablet before an independently timed procedure choice", () => {
  for (const source of [
    "Take 1 tablet if dizzy or leave on for 5 minutes twice daily",
    "รับประทาน 1 เม็ดถ้าเวียนศีรษะหรือทิ้งไว้ 5 นาทีวันละสองครั้ง"
  ]) {
    for (const input of views(parseSig(source))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      const [tablet, procedure] = members;
      expect(tablet.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(tablet.asNeeded).toBe(true);
      expect(procedure.amounts).toBeUndefined();
      expect(procedure.asNeeded).toBeFalsy();
      expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "leave" },
        args: [{ role: "duration", quantity: { value: 5, unit: "min" } },
          { role: "time", normalized: "BID" }]
      }]);
      expect(tablet.choice!.groupId).toEqual(procedure.choice!.groupId);
      expect(tablet.choice!.branchId).not.toEqual(procedure.choice!.branchId);
      expect(() => nextDueDoses(input, week)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(unresolved);
      for (const member of members) {
        const { groupId, branchId } = member.choice!;
        const chosen = { ...week, alternativeChoices: { [groupId]: branchId } };
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(nextDueDoses(input, chosen)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...chosen })).toThrowError(untimed);
      }
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ใช้เมื่อเวียนศีรษะ หรือ ทิ้งไว้ 5 นาที");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("as needed for dizziness or Leave on for 5 minutes");
    }
  }
});

it("keeps two postposed indications on a single daily tablet", () => {
  for (const input of views(parseSig("Take 1 tablet daily if dizzy or if nauseated"))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    expect(members[0].asNeeded).toBe(true);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed for dizziness or nauseated");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({
      totalUnits: 7, unit: "tab", quantityKind: "maximum"
    });
  }
});

it("distinguishes the second indication from a following independent action", () => {
  const source = "Take 1 tablet if dizzy or if nauseated or wait 5 minutes twice daily";
  for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).toBe(true);
    expect(members[0].choice!.groupId).toEqual(members[1].choice!.groupId);
    expect(members[1].syntax?.instructionGraph?.actions[0].args)
      .toMatchObject([{ role: "duration" }, { role: "time", normalized: "BID" }]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed for dizziness or nauseated or Wait 5 minutes twice daily");
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(unresolved);
  }
});
