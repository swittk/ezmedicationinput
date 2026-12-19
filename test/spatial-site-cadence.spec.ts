import { describe, it, expect } from "vitest";
import { parseSig, importCanonicalCourse, toFhirR5Dosages, nextDueDoses, calculateTotalUnits, formatSig } from "../src/index";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 40,
  eventClock: { MORN: "08:00", EVE: "18:00" },
  frequencyDefaults: { byCode: { BID: ["08:00", "18:00"] }, byFrequency: { "freq:2/d": ["08:00", "18:00"] } } };
const expected = (interval: boolean) => [5, 6, 7].flatMap(day => (interval ? ["00:00", "12:00"] : ["08:00", "18:00"])
  .map(clock => "2026-01-0" + day + "T" + clock + ":00+00:00"));
const fixtures = [
  {
    "id": "en-fingers-site-first",
    "source": "Apply 1 g between the fingers twice daily for 3 days.",
    "interval": false,
    "englishSite": "between (?:the )?fingers",
    "thaiAnatomy": "นิ้วมือ"
  },
  {
    "id": "th-fingers-site-first",
    "source": "ทา 1 กรัม ระหว่างนิ้วมือ วันละ 2 ครั้ง นาน 3 วัน",
    "interval": false,
    "englishSite": "between (?:the )?fingers",
    "thaiAnatomy": "นิ้วมือ"
  },
  {
    "id": "en-toes-interval",
    "source": "Apply 1 g between the toes every 12 hours for 3 days.",
    "interval": true,
    "englishSite": "between (?:the )?toes",
    "thaiAnatomy": "นิ้วเท้า"
  },
  {
    "id": "th-toes-interval",
    "source": "ทา 1 กรัม ระหว่างนิ้วเท้า ทุก 12 ชั่วโมง นาน 3 วัน",
    "interval": true,
    "englishSite": "between (?:the )?toes",
    "thaiAnatomy": "นิ้วเท้า"
  },
  {
    "id": "en-fingers-frequency-first",
    "source": "Apply 1 g twice daily between the fingers for 3 days.",
    "interval": false,
    "englishSite": "between (?:the )?fingers",
    "thaiAnatomy": "นิ้วมือ"
  },
  {
    "id": "en-toes-clock-control",
    "source": "Apply 1 g between the toes at 08:00 and 18:00 for 3 days.",
    "interval": false,
    "englishSite": "between (?:the )?toes",
    "thaiAnatomy": "นิ้วเท้า"
  },
  {
    "id": "en-appositive-measured",
    "source": "Apply 1 g between the toes twice daily, morning and evening, for 3 days.",
    "interval": false,
    "englishSite": "between (?:the )?toes",
    "thaiAnatomy": "นิ้วเท้า"
  },
  {
    "id": "th-appositive-measured",
    "source": "ทา 1 กรัม ระหว่างร่องนิ้ว วันละ 2 ครั้ง, เช้าและเย็น นาน 3 วัน",
    "interval": false,
    "englishSite": "interdigital spaces",
    "thaiAnatomy": "ร่องนิ้ว"
  }
];
describe("spatial site followed by independently selected cadence", () => {
  it.each(fixtures)("retains complete site and schedule: $id", ({ id, source, interval, englishSite, thaiAnatomy }) => {
    const parsed = parseSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect.soft(members).toHaveLength(1);
      expect.soft(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect.soft(members[0].route?.coding?.[0].code).toBe("6064005");
      if (id.includes("fingers")) expect.soft(members[0].siteSpatialRelation).toMatchObject({
        relationText: "between",
        targetCoding: { system: "http://snomed.info/sct", code: "7569003" }
      });
      expect.soft(members[0].schedule?.recurrence?.courseLength?.value).toBe(3);
      if (id === "en-appositive-measured" || id === "th-appositive-measured")
        expect.soft(members[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
      if (id === "en-toes-clock-control")
        expect.soft(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "18:00:00"]);
      expect.soft(nextDueDoses(input, query)).toEqual(expected(interval));
      expect.soft(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "g" });
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect.soft(en).toMatch(new RegExp(englishSite, "u"));
        expect.soft(th).toContain("ระหว่าง");
        expect.soft(th).toContain(thaiAnatomy);
        expect.soft(en).not.toMatch(/[\u0E00-\u0E7F]/u);
      }
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
  it("keeps a true clock window under the selected temporal owner", () => {
    const parsed = parseSig("Take 1 tablet every 2 hours between 08:00 and 10:00");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.target).toBeUndefined();
      expect(member.schedule?.recurrence?.clockWindow).toMatchObject({ start: "08:00:00", end: "10:00:00" });
      expect(nextDueDoses(input, { ...query, limit: 6 })).toEqual([5, 6, 7].flatMap(day =>
        ["08:00", "10:00"].map(clock => "2026-01-0" + day + "T" + clock + ":00+00:00")));
    }
  });
  it("keeps an undosed spatial administration undosed", () => {
    const source = "Apply between the toes twice daily, morning and evening.";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 6 })).toEqual(expected(false));
    }
  });
  it("retains an exact configured uncoded spatial target", () => {
    const source = fixtures[0].source, options = { siteCodeMap: { "between fingers": { text: "configured chamber" } } };
    const before = JSON.stringify(options), parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target?.text).toBe("configured chamber");
      expect(member.target?.coding).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(expected(false));
    }
    expect(JSON.stringify(options)).toBe(before);
  });
});
