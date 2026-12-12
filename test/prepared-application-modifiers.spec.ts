import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 14,
  durationUnit: FhirPeriodUnit.Day, limit: 3 };
const friday = ["2027-01-08T08:30:00+00:00", "2027-01-15T08:30:00+00:00"];
const itch = "275921007";

it.each([
  {
    source: "Pour 3 mL into your palm and rub on the scalp as needed for itching.",
    amount: 3, site: "scalp", argument: "the scalp", code: itch, wash: false, times: []
  },
  {
    source: "Pour 3 mL into your palm and rub onto your scalp at 08:30 on Friday if needed for itching.",
    amount: 3, site: "scalp", argument: "your scalp", code: itch, wash: false, times: friday
  },
  {
    source: "Pour 4 mL into your palm and rub onto your scalp at 07:15 on Tuesday.",
    amount: 4, site: "scalp", argument: "your scalp", code: undefined, wash: false,
    times: ["2027-01-05T07:15:00+00:00", "2027-01-12T07:15:00+00:00"]
  },
  {
    source: "Pour 3 mL into your palm and rub on the left arm at 09:20 on Wednesday as needed for pain.",
    amount: 3, site: "left arm", argument: "the left arm", code: "22253000", wash: false,
    times: ["2027-01-06T09:20:00+00:00", "2027-01-13T09:20:00+00:00"]
  },
  {
    source: "Pour 2 mL into your palm and rub onto your scalp at 08:30 on Friday for 14 days.",
    amount: 2, site: "scalp", argument: "your scalp", code: undefined, wash: false, times: friday
  },
  {
    source: "Pour 3 mL into the palm and rub on the scalp as needed for itching, then wash your hands.",
    amount: 3, site: "scalp", argument: "the scalp", code: itch, wash: true, times: []
  }
])("selects the recipient and retains its complete modifiers for $source",
  ({ source, amount, site, argument, code, wash, times }) => {
    const parsed = parseSig(source, { locale: "en" }), original = JSON.stringify(parsed);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
      const before = JSON.stringify(value), dosage = JSON.parse(before), course = importCanonicalCourse(dosage);
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(1);
      const items = course.stages[0].administrations;
      expect(items).toHaveLength(1);
      const graph = items[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(wash ? ["pour", "rub", "wash"] : ["pour", "rub"]);
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
      expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe(wash ? "the palm" : "your palm");
      const locus = graph.actions[1].args.find(a => a.role === "site")!;
      expect(locus.text).toBe(argument);
      expect(source.slice(locus.span!.start, locus.span!.end)).toBe(argument);
      if (wash) expect(graph.actions[2].args).toMatchObject([{ role: "site", text: "your hands" }]);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.text).toBe(site);
      expect(rows[0].method?.text).toBe("Rub");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: amount, unit: "mL" });
      expect(Boolean(rows[0].asNeeded)).toBe(Boolean(code));
      expect(rows[0].asNeededFor?.[0].coding?.[0].code).toBe(code);
      const events = nextDueDosesDetailed(dosage, query);
      expect(events.filter(e => e.time < "2027-01-18").map(e => e.time)).toEqual(times);
      for (const event of events) {
        expect(event.administration.target?.text).toBe(site);
        expect(event.administration.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "mL" });
        expect(Boolean(event.asNeeded)).toBe(Boolean(code));
      }
      if (amount === 2) expect(events.map(e => e.time)).toEqual(times);
      if (times.length) {
        expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
          totalUnits: 2 * amount, unit: "mL", quantityKind: code ? "maximum" : "scheduled"
        });
      } else {
        expect(events).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/no executable frequency or dosing time/u);
      }
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
