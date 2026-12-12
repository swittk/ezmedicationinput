import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15" }, limit: 3 };
const topical = ["2027-01-04T07:15:00+00:00", "2027-01-08T08:00:00+00:00"];

it.each([
  {
    source: "Pour 2 mL into your palm and rub onto your scalp in the morning on Monday and at 08:00 on Friday if needed for itching.",
    locale: "en", method: "Rub", site: "scalp", amount: 2, unit: "mL", code: "275921007",
    actions: ["pour", "rub"], times: topical, phrase: /as needed for (?:scalp )?itching/giu
  },
  {
    source: "Dissolve 1 tablet in water and drink in the morning on Tuesday and at 20:00 on Saturday if needed for pain.",
    locale: "en", method: "Drink", site: undefined, amount: 1, unit: "tab", code: "22253000",
    actions: ["dissolve", "drink"], times: ["2027-01-05T07:15:00+00:00", "2027-01-09T20:00:00+00:00"],
    phrase: /as needed for pain/gu
  },
  {
    source: "เทยา 2 มิลลิลิตรลงบนฝ่ามือ แล้วทาที่แผลตอนเช้าวันจันทร์ และเวลา 08:00 วันศุกร์ เมื่อมีอาการคัน",
    locale: "th", method: "Apply", site: "wound", amount: 2, unit: "mL", code: "418363000",
    actions: ["pour", "apply"], times: topical, phrase: /เมื่อมีอาการคัน/gu
  }
] as const)("keeps a single prepared $method dose at each authored PRN opportunity",
  ({ source, locale, amount, unit, site, method, actions, code, times, phrase }) => {
    const result = parseSig(source, { locale }), original = JSON.stringify(result);
    expect(result.meta.leftoverText).toBeFalsy();
    expect(result.warnings).toEqual([]);
    for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
      const before = JSON.stringify(value), input = JSON.parse(before), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(1);
      const administrations = course.stages[0].administrations;
      expect(administrations).toHaveLength(2);
      for (const administration of administrations) {
        const graph = administration.syntax!.instructionGraph!;
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(actions);
        expect(graph.actions[0].args.some(a => a.role === "amount")).toBe(true);
        expect(administration.amounts?.[0].quantity).toMatchObject({ value: amount, unit });
        expect(administration.syntax?.site?.text).toBe(site);
      }
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.asNeeded).toBe(true);
        expect(row.asNeededFor?.[0].coding?.[0].code).toBe(code);
        expect(row.method?.text).toBe(method);
      }
      const events = nextDueDosesDetailed(input, week).filter(e => e.time < "2027-01-11");
      expect(events.map(e => e.time)).toEqual(times);
      for (const event of events) {
        expect(event.asNeeded).toBe(true);
        expect(event.administration.method?.text).toBe(method);
        expect(event.administration.target?.text).toBe(site);
        expect(event.administration.amounts?.[0].quantity).toMatchObject({ value: amount, unit });
      }
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
        totalUnits: 2 * amount, unit, quantityKind: "maximum"
      });
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).match(phrase)).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(result)).toBe(original);
  });
