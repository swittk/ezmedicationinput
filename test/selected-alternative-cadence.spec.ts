import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig } from "../src";

describe("selected conditional alternative cadence", () => {
  it.each([" otherwise, take 2 tablets", " else: take 2 tablets"])(
    "retains the authored daily schedule for either conditional dose: %s", tail => {
      const source = "Take 1 tablet daily if pulse < 60" + tail;
      const options = { locale: "en" }, optionsBefore = JSON.stringify(options);
      const parsed = parseSig(source, options), parsedBefore = JSON.stringify(parsed);
      const inputs = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))];
      const previews: string[][] = [];
      for (const input of inputs) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(course.instruction).toBe(source);
        expect(members).toHaveLength(2);
        expect(members.map(member => member.amounts[0]?.quantity)).toMatchObject([
          { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
        ]);
        expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
          { frequency: 1, period: 1, periodUnit: "d" },
          { frequency: 1, period: 1, periodUnit: "d" }
        ]);
        expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
        expect(members[1].predicate).toMatchObject({ kind: "not", condition:
          { kind: "measurement", name: "pulse", operation: "lt", value: 60 } });
        expect(members[0].choice?.groupId).toBeTruthy();
        expect(members[1].choice?.groupId).toBe(members[0].choice!.groupId);
        expect(members[1].choice?.branchId).not.toBe(members[0].choice!.branchId);
        for (const [pulse, branch, total] of [[50, 0, 2], [80, 1, 4], [80, 0, 0], [50, 1, 0]] as const) {
          const choice = members[branch].choice!;
          const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
            frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
            alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { pulse }) };
          expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(total ? [
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"
          ] : []);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: total, unit: "tab" });
        }
        previews.push(["en", "th"].flatMap(locale => ["long", "short"].map(style =>
          formatSig(input, style as "long" | "short", { locale, realizationMode: "normalized" }))));
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(previews[1]).toEqual(previews[0]);
      expect(previews[2]).toEqual(previews[0]);
      expect(previews[0][0]).toContain("once daily");
      expect(previews[0][2]).toContain("วันละครั้ง");
      expect(JSON.stringify(parsed)).toBe(parsedBefore);
      expect(JSON.stringify(options)).toBe(optionsBefore);
    }
  );
});
