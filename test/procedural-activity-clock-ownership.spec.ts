import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const query = { from: "2026-01-02T00:00:00Z", orderedAt: "2026-01-02T00:00:00Z", timeZone: "UTC", limit: 3 };
const morning = "2026-01-02T08:00:00+00:00";
const later = "2026-01-03T08:00:00+00:00";

function forms(source: string, check: (form: ReturnType<typeof observe>) => void) {
  const parsed = parseSig(source, { locale: "en" });
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const before = JSON.stringify(input);
    check(observe(input));
    expect(JSON.stringify(input)).toBe(before);
  }
}

type Parsed = ReturnType<typeof parseSig>;
type Fresh = NonNullable<Parsed["meta"]["canonical"]["course"]> | Parsed["fhir"] | Parsed["fhirNext"];

function observe(dosage: Fresh) {
  const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  const due = nextDueDoses(dosage, query);
  const supply = () => calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" }).totalUnits;
  const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
  const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
  return { members, due, supply, en, th };
}

describe("selected procedural Activity and independent Clock ownership", () => {
  it("retains the measured twice daily application and gives after use only to the cleansing action", () => {
    forms("Apply 1 g to the left cheek twice daily. Avoid contact with the eyes and wash the hands after use.", view => {
      expect(view.members).toHaveLength(1);
      const application = view.members[0];
      expect(application.target?.text).toBe("left cheek");
      expect(application.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(application.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(application.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(view.en).toContain("Avoid contact with the eyes");
      expect(view.en).toMatch(/wash the hands after use/i);
      expect(view.en.match(/after use/gi)).toHaveLength(1);
      expect(view.th).toContain("ล้างมือหลังใช้");
      expect(view.th.match(/หลังใช้/g)).toHaveLength(1);
      expect(view.due).toEqual([morning, "2026-01-02T20:00:00+00:00", later]);
      expect(view.supply()).toBe(2);
    });
  });

  it("keeps the explicit hand washing clock off the earlier unscheduled cheek dose", () => {
    forms("Apply 1 g to the cheek. Avoid eyes and wash hands at 8 am.", view => {
      expect(view.members.map(m => m.target?.text)).toEqual(["cheek", "hands"]);
      expect(view.members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(view.members[1].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(view.en).toContain("Wash hands at 8:00 am");
      expect(view.en).toContain("Avoid the eye");
      expect(view.th).toContain("ล้างมือ เวลา 08:00");
      expect(view.th).toContain("หลีกเลี่ยงบริเวณตา");
      expect(view.due).toEqual([morning, later, "2026-01-04T08:00:00+00:00"]);
      expect(view.supply).toThrow(/no executable frequency or dosing time/);
    });
  });

  it("requires timing on the first measured component when a separate warning precedes the second dose", () => {
    forms("Apply 1 g to the cheek. Avoid eyes and apply 2 g to the chin at 8 am.", view => {
      expect(view.members.map(m => [m.target?.text, m.amounts?.[0].quantity?.value])).toEqual([["cheek", 1], ["chin", 2]]);
      expect(view.members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(view.members[1].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(view.en.match(/8:00 am/g)).toHaveLength(1);
      expect(view.th.match(/08:00/g)).toHaveLength(1);
      expect(view.due).toEqual([morning, later, "2026-01-04T08:00:00+00:00"]);
      expect(view.supply).toThrow(/no executable frequency or dosing time/);
    });
  });

  it("shares an authored clock across two coordinated measured applications", () => {
    forms("Apply 1 g to the cheek and apply 2 g to the neck at 8 am.", view => {
      expect(view.members.map(m => [m.target?.text, m.amounts?.[0].quantity?.value])).toEqual([["cheek", 1], ["neck", 2]]);
      for (const member of view.members) expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(view.due).toEqual([morning, morning, later]);
      expect(view.supply()).toBe(3);
    });
  });
});
