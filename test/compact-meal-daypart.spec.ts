import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, FhirPeriodUnit } from "../src/types";

const tablet = { locale: "th", context: { dosageForm: "tablet" } };
const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["เช้า", "CM", "breakfast"], ["กลางวัน", "CD", "lunch"], ["เย็น", "CV", "dinner"]
])("selects the entire compact meal อาหาร%s on the later dose", (part, anchor, meal) => {
  const source = "กิน 1 เม็ด เช้า, 2 เม็ด พร้อมอาหาร" + part + "และเวลา 22:00";
  for (const v of views(parseSig(source, tablet))) {
    const members = importCanonicalCourse(v).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(members[1].schedule?.recurrence).toMatchObject({ anchors: [anchor], clocks: ["22:00:00"] });
    const en = formatSig(v, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain("2 tablets orally with " + meal + " and at 10:00 pm");
    expect(en).not.toContain("with food");
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("พร้อมอาหาร" + part);
  }
});

it("uses the configured dinner time for the second amount and retains a distinct fixed clock", () => {
  const source = "รับประทาน 1 เม็ด หลังตื่นนอนและอาหารกลางวัน, 2 เม็ด พร้อมอาหารเย็นและเวลา 22:00";
  for (const v of views(parseSig(source, tablet))) {
    const opts = { ...query, eventClock: { WAKE: "06:30", CD: "12:00", CV: "18:00", EVE: "19:30" } };
    expect(nextDueDoses(v, opts)).toEqual(["2027-01-02T06:30:00+00:00", "2027-01-02T12:00:00+00:00",
      "2027-01-02T18:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    expect(calculateTotalUnits({ ...opts, dosage: v })).toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});

it("retains an independently selected clinic substance and evening time", () => {
  const source = "กิน 1 เม็ด เช้า, 2 เม็ด พร้อมอาหารเย็นและเวลา 22:00";
  const p = parseSig(source, { ...tablet, instructionConceptMap: {
    "อาหาร": { code: "clinic-food", role: AdviceArgumentRole.Substance, display: "clinic food", aliases: ["อาหาร"] }
  } });
  for (const v of views(p)) {
    expect(importCanonicalCourse(v).stages[0].administrations[1].schedule?.recurrence?.anchors).toEqual(["EVE"]);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("clinic food");
  }
});
