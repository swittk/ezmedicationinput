import { describe, expect, it } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  calculateTotalUnits, toFhirR5Dosages } from "../src/index";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const q589Views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];

describe("FULL625273 projected replacement branch ownership", () => {
  it("I04 retains the after branch through a second exact dinner replacement", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days, then increase only the after-dinner dose to 3 tablets for 7 days";
    const parsed = parseSig(source), parsedBefore = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(3);
      const first = course.stages[0].administrations, final = course.stages[2].administrations;
      expect(first).toHaveLength(2); expect(final).toHaveLength(3);
      expect(first.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(final.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM"], ["PCV"]]);
      expect(final.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([1, 1, 3]);
      expect(first.every(member => member.choice !== undefined)).toBe(true);
      expect(first[0].choice!.groupId).toBe(first[1].choice!.groupId);
      expect(first[0].choice!.branchId).not.toBe(first[1].choice!.branchId);
      expect(final.map(member => member.choice))
        .toStrictEqual([first[0].choice, first[1].choice, first[1].choice]);
      expect(final.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60, 60]);
      for (const branch of [0, 1]) {
        const choice = first[branch].choice!;
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        for (const [day, dinnerAmount] of [["08", 2], ["15", 3]] as const) {
          const times = (branch ? ["09:00", "19:00"] : ["07:30", "17:30"])
            .map(clock => "2027-01-" + day + "T" + clock + ":00+00:00");
          const selected = { ...options, from: "2027-01-" + day + "T00:00:00Z" };
          expect(nextDueDoses(input, selected)).toStrictEqual(times);
          expect(nextDueDosesDetailed(input, selected).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
            choice: dose.administration.choice
          }))).toStrictEqual(times.map((time, position) => ({
            time, amount: branch && position === 1 ? dinnerAmount : 1, choice
          })));
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 21, durationUnit: "d" }))
          .toMatchObject({ totalUnits: branch ? 63 : 42, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
});

describe("Selected meal alternatives beside an independent Clock", () => {
  it("I10 restricted replacement partitions the explicit twice-daily positions", () => {
    const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 10 pm for 7 days, then increase only the after-breakfast dose to 2 tablets for 7 days";
    const parsed = parseSig(source, undefined), beforeParse = structuredClone(parsed);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-10T00:00:00Z",
      timeZone: "UTC", limit: 4, eventClock: { CM: "08:00", HS: "22:00" } };
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations;
      expect(first[1].choice!.groupId).toBe(first[2].choice!.groupId);
      expect(first[1].choice!.branchId).not.toBe(first[2].choice!.branchId);
      for (const [phase, stage] of course.stages.entries()) {
        const rows = stage.administrations;
        expect(rows.map(row => row.choice)).toStrictEqual([undefined, first[1].choice, first[2].choice]);
        expect(rows.map(row => row.amounts?.[0].quantity?.value)).toStrictEqual([1, 1, phase ? 2 : 1]);
        const recurrences = rows.map(row => row.schedule!.recurrence!);
        for (const recurrence of recurrences)
          expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 7 } });
        expect(recurrences.map(r => r.clocks)).toStrictEqual([["22:00:00"], undefined, undefined]);
        expect(recurrences.map(r => r.anchors)).toStrictEqual([undefined, ["ACM"], ["PCM"]]);
        expect(recurrences.map(r => r.offset)).toStrictEqual([undefined, 30, 60]);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).not.toContain("twice daily");
      expect(en).toContain("2 tablets orally once daily 1 hour after breakfast");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).not.toContain("วันละ 2 ครั้ง");
      expect(th).toContain("2 เม็ด วันละครั้ง หลังอาหารเช้า 1 ชั่วโมง");
      expect(() => nextDueDoses(input, options)).toThrow(/Choose one branch/);
      expect(() => nextDueDosesDetailed(input, options)).toThrow(/Choose one branch/);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toThrow(/Choose one branch/);
      for (const branch of [1, 2]) {
        const choice = first[branch].choice!;
        const selected = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const meal = branch === 1 ? "07:30" : "09:00";
        const times = ["10", "11"].reduce<string[]>((values, day) =>
          values.concat([meal, "22:00"].map(time => "2027-01-" + day + "T" + time + ":00+00:00")), []);
        expect(nextDueDoses(input, selected)).toStrictEqual(times);
        expect(nextDueDosesDetailed(input, selected).map(dose => ({
          time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value
        }))).toStrictEqual(times.map((time, index) => ({ time, amount: index % 2 ? 1 : branch })));
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: branch === 1 ? 4 : 6, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(beforeParse);
  });
});
