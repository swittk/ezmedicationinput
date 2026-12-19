import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: {
  swizzle: { code: "swizzle", display: "Swizzle", semanticClass: "cleanse",
    procedural: true, realizer: "amount-duration", acceptsAmount: true, definesDose: true }
} };
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" }, limit: 2 };

it.each([
  { text: "Rinse mouth 15 mL after breakfast or take 2 tablets at bedtime", first: "08", choice: true },
  { text: "Rinse mouth 15 mL at 08:00 or take 2 tablets at bedtime", first: "08", choice: true },
  { text: "บ้วนปาก 15 มล. หลังอาหารเช้า หรือกิน 2 เม็ด ก่อนนอน", first: "08", choice: true, options: { locale: "th" } },
  { text: "Swizzle 15 mL before dinner or take 2 tablets at bedtime", first: "18", choice: true, options: custom },
  { text: "Rinse mouth 15 mL after breakfast and take 2 tablets at bedtime", first: "08", choice: false },
  { text: "Rinse mouth 15 mL or take 2 tablets at bedtime", first: "22", choice: true }
] satisfies { text: string; first: string; choice: boolean; options?: ParseOptions }[])(
  "retains the original recipient and timing of each branch: $text", ({ text, first, choice, options }) => {
    const parsed = parseSig(text, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const source of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const wire = JSON.parse(JSON.stringify(source));
      const rows = importCanonicalCourse(wire).stages[0].administrations;
      expect(rows.map(row => row.amounts[0].quantity)).toMatchObject([{ value: 15, unit: "mL" }, { value: 2, unit: "tab" }]);
      if (choice) {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[1].choice?.groupId).toBe(rows[0].choice!.groupId);
        expect(rows[1].choice?.branchId).not.toBe(rows[0].choice!.branchId);
        expect(() => nextDueDosesDetailed(wire, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
        for (let i = 0; i < rows.length; i++) {
          const selected = rows[i].choice!;
          const due = nextDueDosesDetailed(wire, { ...query, alternativeChoices: { [selected.groupId]: selected.branchId } });
          const hour = i === 0 ? first : "22";
          expect(due.map(item => item.time)).toEqual(["2027-01-01T" + hour + ":00:00+00:00", "2027-01-02T" + hour + ":00:00+00:00"]);
        }
      } else {
        expect(rows.map(row => row.choice)).toEqual([undefined, undefined]);
        expect(nextDueDosesDetailed(wire, query).map(item => item.time)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T22:00:00+00:00"
        ]);
      }
    }
  });
