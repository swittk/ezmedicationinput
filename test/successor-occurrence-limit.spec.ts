import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 18,
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("successor occurrence limits", () => {
  for (const terminal of [true, false]) {
    const ending = terminal ? "with final punctuation" : "without final punctuation";
    it("keeps the PRN count on the second phase " + ending, () => {
      const source = "Take 1 tablet twice daily for 7 days. Then take 1 tablet every 5 minutes if needed, up to 3 doses" +
        (terminal ? "." : "");
      const utterance = parseClauseSign(source).synsem.cont.utterance!;
      expect(utterance.members.map(member => member.phase)).toEqual([0, 1]);
      expect(utterance.members.map(member => member.synsem.head.dose?.value)).toEqual([1, 1]);
      expect(utterance.members.map(member => member.synsem.head.schedule?.countMax)).toEqual([undefined, 3]);
      const later = utterance.members[1].synsem;
      const constraint = later.valence.temporal?.constraints?.[0];
      expect(constraint?.value.countMax).toBe(3);
      expect(constraint?.argument?.text).toBe("up to 3 doses");
      expect(utterance.adjuncts).toContainEqual(expect.objectContaining({ from: 1, to: 1 }));

      const parsed = parseSig(source);
      const expected: string[] = [];
      for (let day = 1; day <= 7; day++) {
        for (const hour of ["08", "20"]) expected.push("2027-01-0" + day + "T" + hour + ":00:00+00:00");
      }
      for (const minute of ["00", "05", "10"]) expected.push("2027-01-08T00:" + minute + ":00+00:00");
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        expect(course.stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
        const [first, second] = course.stages.map(stage => stage.administrations[0]);
        for (const item of [first, second]) {
          expect(item.amounts).toHaveLength(1);
          expect(item.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        }
        expect(first.schedule?.recurrence).toMatchObject({
          frequency: 2, period: 1, periodUnit: "d",
          courseLength: input === parsed.meta.canonical.course ? { value: 7, unit: "d" } :
            { value: 7, unit: "days", code: "d", system: "http://unitsofmeasure.org" }
        });
        expect(first.schedule?.recurrence?.countMax).toBeUndefined();
        expect(first.asNeeded).not.toBe(true);
        expect(second.asNeeded).toBe(true);
        expect(second.schedule?.recurrence).toMatchObject({ period: 5, periodUnit: "min", countMax: 3 });
        expect(nextDueDoses(input, query)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 17, unit: "tab", quantityKind: "maximum" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en.match(/up to 3 doses/g)).toHaveLength(1);
        expect(th.match(/ไม่เกิน 3 ครั้ง/g)).toHaveLength(1);
      }
    });
  }
});
