import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, getMedicationLexerLocalePack,
  importCanonicalCourse, nextDueDoses, parseSig, registerMedicationLexerLocalePack
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" } };
const forms = (parsed: ReturnType<typeof parseSig>) =>
  [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
const three = ["08:00:00", "14:00:00", "20:00:00"];

function checkTimes(source: string, clocks: string[], unit = "tab", daily = true) {
  const parsed = parseSig(source);
  for (const input of forms(parsed)) {
    const saved = JSON.stringify(input);
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit } }]);
    const repeat = members[0].schedule?.recurrence;
    expect(repeat?.clocks).toEqual(clocks);
    if (daily) expect(repeat).toMatchObject({ frequency: clocks.length, period: 1, periodUnit: "d" });
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    if (daily) {
      expect(en).toContain(clocks.length === 3 ? "three times daily" : "twice daily");
      expect(th).toContain("วันละ " + clocks.length + " ครั้ง");
    }
    if (unit === "drop") {
      expect(en).toContain("right eye");
      expect(th).toContain("ตาขวา");
    }
    for (const clock of clocks) expect(th).toContain(clock.slice(0, 5));
    expect(nextDueDoses(input, { ...query, limit: clocks.length })).toEqual(
      clocks.slice().sort().map(clock => "2027-01-04T" + clock + "+00:00"));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: clocks.length * 7, unit, quantityKind: "scheduled" });
    expect(JSON.stringify(input)).toBe(saved);
  }
}

it("counts two daily instillations in the same right eye", () => {
  checkTimes("Instill 1 drop right eye daily at 08:00 and 20:00", ["08:00:00", "20:00:00"], "drop");
});

it("counts all clock positions on an English or Thai daily cadence", () => {
  checkTimes("Take 1 tablet daily at 08:00, 14:00, and 20:00", three);
  checkTimes("รับประทาน 1 เม็ด ทุกวัน เวลา 08:00, 14:00, 20:00 น.", three);
});

it("binds the final meridiem to its own hour across a serial comma", () => {
  checkTimes("Take 1 tablet daily at 8 AM, 2 PM, and 8 PM", three);
  checkTimes("Take 1 tablet daily at 08:00, 14:00, and 8 pm", three);
  checkTimes("Take 1 tablet daily at 8 AM, 2 PM, and 8 PM for 7 days", three);
});

it("distinguishes midnight from an additional twelve tablets", () => {
  checkTimes("Take 1 tablet daily at 8 AM, 2 PM, and 12 AM", ["08:00:00", "14:00:00", "00:00:00"]);
});

it("retains separately authored evening amounts including an omitted unit", () => {
  for (const [source, count] of [
    ["Take 1 tablet daily at 8 AM, 2 PM, and 2 tablets at 8 PM", 28],
    ["Take 1 tablet at 8 AM and 2 in the evening", 21]
  ] as const) {
    for (const input of forms(parseSig(source))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: count, unit: "tab" });
    }
  }
});

it("preserves an explicit choice between two daily times", () => {
  for (const input of forms(parseSig("Take 1 tablet daily at 08:00 or 20:00"))) {
    const conflict = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(input, { ...query, limit: 2 })).toThrow(conflict);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toThrow(conflict);
  }
});

it("continues a clock series after a registered suffix and a spaced divider", () => {
  const previous = getMedicationLexerLocalePack("en")!;
  const seen: string[] = [];
  registerMedicationLexerLocalePack({
    ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
    apply(tokens, source) {
      const base = previous.apply(tokens, source);
      return base.map((token, index) => {
        const head = base[index - 1];
        if (token.lower !== "hours-local" || head?.kind !== "NUMBER" || head.value !== 20) return token;
        seen.push(source.slice(head.sourceStart, head.sourceEnd));
        return { ...token, clockSuffixLength: 1 };
      });
    }
  });
  try {
    checkTimes("Take 1 tablet at 08:00/20 hours-local /22:00/23:00",
      ["08:00:00", "20:00:00", "22:00:00", "23:00:00"], "tab", false);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(value => value === "20")).toBe(true);
  } finally {
    registerMedicationLexerLocalePack(previous);
  }
});
