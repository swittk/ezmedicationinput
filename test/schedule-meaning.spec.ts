import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const query = {
  from: "2027-01-04T23:00:00Z", orderedAt: "2027-01-04T23:00:00Z", timeZone: "UTC",
  durationValue: 10, durationUnit: FhirPeriodUnit.Day, limit: 12, eventClock: { HS: "21:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, ...[p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(wire => JSON.parse(JSON.stringify(wire)) as typeof wire)];
}

const divided = "Take 60 mg/day in 3 divided doses";
const warning = ". Do not take 60 mg if dizzy";
const appointments = "Take 1 tablet daily for 5 doses then take 2 tablets at 06:00 the next day and 3 tablets at 15:00";

describe("divided daily totals and withholding instructions", () => {
  it.each(["", " if needed", ". Take 1 tablet at bedtime"])("keeps the unresolved target on its own dose (%s)", extra => {
    for (const dosage of views(divided + extra + warning)) {
      const expected = extra.startsWith(".") ? Array(12).fill(["21:00", 1]) : [];
      const visits = (value: typeof dosage, evaluateCondition?: () => boolean | undefined) =>
        nextDueDosesDetailed(value, { ...query, evaluateCondition }).map(visit =>
          [visit.time.slice(11, 16), visit.administration.amounts?.[0]?.quantity?.value]);
      for (const decision of [true, false, undefined]) expect(visits(dosage, () => decision)).toEqual(expected);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
        expect.objectContaining({ code: "condition-allocation-unresolved" }));
      for (const locale of ["en", "th"] as const) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(label).toContain("60");
        expect(label).toContain("20");
        const reread = parseSig(label, { locale }).meta.canonical.course!;
        expect(visits(reread)).toEqual(expected);
      }
    }
  });

  it.each(["en", "th"] as const)("renders the provisional cue exactly once across %s reads", locale => {
    const options = { locale, realizationMode: "normalized" as const };
    const course = parseSig(divided + ". Take 1 tablet at bedtime" + warning).meta.canonical.course!;
    const label = formatSig(course, "long", options);
    const fresh = parseSig(label, { locale });
    expect(fresh.meta.leftoverText).toBeUndefined();
    expect(formatSig(fresh.meta.canonical.course!, "long", options)).toBe(label);
  });

  it("distinguishes a per-visit warning from a different amount or an absent warning", () => {
    for (const dosage of views(divided + ". Do not take 20 mg if dizzy")) {
      expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => true })).toHaveLength(12);
    }
    for (const suffix of ["", ". Do not take 10 mg if dizzy"])
      for (const dosage of views(divided + suffix))
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(600);
  });
});

describe("next-day appointments after a finite course", () => {
  it("bounds every coordinated position to the day after actual completion", () => {
    for (const dosage of views(appointments)) {
      expect(nextDueDosesDetailed(dosage, query).map(visit =>
        [visit.time.slice(8, 16), visit.administration.amounts?.[0]?.quantity?.value])).toEqual([
        ["05T08:00", 1], ["06T08:00", 1], ["07T08:00", 1], ["08T08:00", 1],
        ["09T08:00", 1], ["10T06:00", 2], ["10T15:00", 3]
      ]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(10);
      for (const locale of ["en", "th"] as const) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        const fresh = parseSig(label, { locale });
        expect(nextDueDoses(fresh, query)).toEqual(nextDueDoses(dosage, query));
        expect(calculateTotalUnits({ ...query, dosage: fresh }).totalUnits).toBe(10);
      }
    }
  });

  it.each(["en", "th"] as const)("ends the morning condition before the independent afternoon dose in %s", locale => {
    for (const dosage of views(appointments + ". Do not take 2 tablets if dizzy")) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      const fresh = parseSig(label, { locale }).meta.canonical.course!;
      expect(fresh.stages[1].administrations).toHaveLength(2);
      const [morning, afternoon] = fresh.stages[1].administrations;
      expect(morning.predicate).toBeDefined();
      expect(afternoon.predicate).toBeUndefined();
      for (const allowed of [true, false, undefined]) {
        const options = { ...query, evaluateCondition: () => allowed };
        const due = nextDueDoses(fresh, options);
        expect(due).toEqual(nextDueDoses(dosage, options));
        expect(due).toHaveLength(allowed ? 7 : 6);
        expect(due[due.length - 1]).toBe("2027-01-10T15:00:00+00:00");
      }
    }
  });

  it("preserves a separate recurring afternoon course", () => {
    for (const dosage of views(appointments + " daily"))
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(22);
  });
});

describe("clinic clock precedence", () => {
  it("keeps the clinic's daily clock through normalized wording in both languages", () => {
    for (const dosage of views("Take 1 tablet daily")) {
      for (const locale of ["en", "th"] as const) {
        const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        const parsed = parseSig(label, { locale });
        expect(nextDueDoses(parsed, query)).toEqual(nextDueDoses(dosage, query));
        expect(nextDueDoses(parsed, query)[0]).toBe("2027-01-05T08:00:00+00:00");
      }
    }
  });

  it("keeps explicit clock positions and dayparts separate from a plain daily count", () => {
    for (const dosage of views("Take 1 tablet at 16:00 daily"))
      expect(nextDueDoses(dosage, query)[0]).toContain("T16:00:");
    for (const code of ["AM", "PM"]) {
      const timing = { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code }] },
        repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
      expect(nextDueDoses([{ timing, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }],
        { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["11:00"] } } })[0])
        .toContain(code === "AM" ? "T08:00:" : "T15:00:");
    }
  });

  it("prefers configured codes, then specific and general frequency settings, then stock hours", () => {
    for (const dosage of views("Take 1 tablet BID")) {
      const byFrequency = { "freq:2/d": ["06:00", "18:00"] };
      const specific = { ...byFrequency, "freq:2/per:1d": ["07:00", "19:00"] };
      const first = (frequencyDefaults: NonNullable<Parameters<typeof nextDueDoses>[1]>["frequencyDefaults"]) =>
        nextDueDoses(dosage, { ...query, frequencyDefaults })[0].slice(11, 16);
      expect(first(undefined)).toBe("08:00");
      expect(first({ byFrequency })).toBe("06:00");
      expect(first({ byFrequency: specific })).toBe("07:00");
      expect(first({ byFrequency: specific, byCode: { BID: ["10:00", "22:00"] } })).toBe("10:00");
    }
  });
});

describe("general withholding instructions", () => {
  const group = "Take 2 tablets at 06:00 and 3 tablets at 15:00";
  const hold = ". Do not take if dizzy";
  const positions = (source: string) => parseSig(source).meta.canonical.course!.stages
    .flatMap(stage => stage.administrations.map(dose => dose.predicate?.kind));

  it.each([
    group + hold,
    group + "; do not take either dose if dizzy",
    group + ". Do not take either dose if dizzy",
    group + ", hold if SBP < 90",
    group + ". If dizzy, hold the dose.",
    "กิน 2 เม็ด เวลา 06:00 และ 3 เม็ด เวลา 15:00 ห้ามรับประทานถ้าเวียนศีรษะ"
  ])("applies a general hold to each coordinated dose in %s", source => {
    for (const dosage of views(source)) {
      for (const allowed of [false, undefined, true]) {
        const options = { ...query, durationValue: 2, limit: 4, evaluateCondition: () => allowed };
        expect(nextDueDosesDetailed(dosage, options).map(visit =>
          [visit.time.slice(8, 16), visit.administration.amounts?.[0]?.quantity?.value])).toEqual(allowed ? [
          ["05T06:00", 2], ["05T15:00", 3], ["06T06:00", 2], ["06T15:00", 3]
        ] : []);
        expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(allowed ? 10 : 0);
      }
    }
  });

  it.each([". Do not take if dizzy", "; do not take if dizzy",
    "; do not take either dose if dizzy", ". Hold both doses if dizzy"])(
    "keeps the earlier five doses outside the next-day hold (%s)", warning => {
      for (const dosage of views(appointments + warning)) {
        const labels = (["en", "th"] as const).map(locale =>
          parseSig(formatSig(dosage, "long", { locale, realizationMode: "normalized" }), { locale }));
        for (const value of [dosage, ...labels]) for (const allowed of [false, undefined, true]) {
          const options = { ...query, evaluateCondition: () => allowed };
          const times = nextDueDoses(value, options).map(time => time.slice(8, 16));
          expect(times).toEqual(["05T08:00", "06T08:00", "07T08:00", "08T08:00", "09T08:00",
            ...(allowed ? ["10T06:00", "10T15:00"] : [])]);
          expect(calculateTotalUnits({ ...options, dosage: value }).totalUnits).toBe(allowed ? 10 : 5);
        }
      }
    }
  );

  it.each([
    [". Do not take the next dose if dizzy", 4], ["; do not take the next dose if dizzy", 4],
    ["; do not take the last dose if dizzy", 4], ["; do not take for two days if dizzy", 10]
  ])("keeps a partial or bounded warning on its own dose across labels (%s)", (warning, withheldTotal) => {
    for (const dosage of views(group + warning)) {
      const labels = (["en", "th"] as const).map(locale =>
        parseSig(formatSig(dosage, "long", { locale, realizationMode: "normalized" }), { locale }));
      for (const value of [dosage, ...labels]) for (const allowed of [false, undefined, true]) {
        const options = { ...query, durationValue: 2, limit: 4, evaluateCondition: () => allowed };
        const held = !allowed && withheldTotal === 4;
        expect(nextDueDoses(value, options).slice(0, 2).map(time => time.slice(8, 16)))
          .toEqual(["05T06:00", held ? "06T06:00" : "05T15:00"]);
        expect(calculateTotalUnits({ ...options, dosage: value }).totalUnits).toBe(allowed ? 10 : withheldTotal);
      }
    }
  });

  it.each([
    [group + "; do not take the next dose if dizzy. Do not crush", [0, 1]],
    [group + "; do not crush. Do not take the next dose if dizzy", [0, 1]],
    [group + "; do not take for two days if dizzy. Do not crush", [0, 1]],
    [appointments + "; do not take if dizzy. Do not crush", [0, 1, 1]]
  ])("shares separate advice with every dose while the hold keeps its own scope in %s", (source, holds) => {
    const doses = parseSig(source).meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    const advice = doses.map(dose => dose.additionalInstructions?.map(row => row.text?.toLowerCase()) ?? []);
    expect(advice.map(rows => rows.filter(text => text === "do not crush").length)).toEqual(holds.map(() => 1));
    expect(advice.map(rows => rows.filter(text => text?.includes("dizzy")).length)).toEqual(holds);
  });

  it("keeps every next-day dose when separate advice follows the first one", () => {
    for (const dosage of views(appointments + "; do not take if dizzy. Do not crush")) {
      const labels = (["en", "th"] as const).map(locale =>
        parseSig(formatSig(dosage, "long", { locale, realizationMode: "normalized" }), { locale }));
      for (const value of [dosage, ...labels]) for (const allowed of [false, undefined, true]) {
        const options = { ...query, evaluateCondition: () => allowed };
        expect(nextDueDoses(value, options).slice(5).map(time => time.slice(8, 16)))
          .toEqual(allowed ? ["10T06:00", "10T15:00"] : []);
        expect(calculateTotalUnits({ ...options, dosage: value }).totalUnits).toBe(allowed ? 10 : 5);
      }
    }
  });

  it("shows a partial warning once, beside the dose it holds", () => {
    const course = parseSig(group + "; do not take the next dose if dizzy").meta.canonical.course!;
    const label = formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/next dose/g)).toHaveLength(1);
    expect(label.indexOf("next dose")).toBeGreaterThan(label.indexOf("3 tablets"));
  });

  it("respects the pair count and polarity of a dose choice", () => {
    expect(positions("Take 1 tablet now then 2 tablets after 2 hours. Hold both doses if dizzy"))
      .toEqual(["not", "not"]);
    expect(positions("Take 2 tablets at 06:00. Take 3 tablets at 15:00. Hold both doses if dizzy"))
      .toEqual(["not", "not"]);
    expect(positions("Take 1 tablet at 06:00, 2 tablets at noon and 3 tablets at 15:00. Do not take either dose if dizzy"))
      .toEqual([undefined, undefined, undefined]);
    expect(positions(group + ". Skip either dose if dizzy")).not.toEqual(["not", "not"]);
  });

  it("covers the whole group and either choice without promoting local or incomplete targets", () => {
    expect(positions("Take 1 tablet at 06:00, 2 tablets at 12:00 and 3 tablets at 15:00" + hold))
      .toEqual(["not", "not", "not"]);
    expect(positions("Take 2 tablets at 06:00 or 3 tablets at 15:00" + hold)).toEqual(["not", "not"]);
    expect(positions(group + ". Do not take the morning dose if dizzy")).toEqual(["not", undefined]);
    expect(positions(group + ". Do not take 3 tablets if dizzy")).toEqual([undefined, "not"]);
    expect(positions(group + " unless dizzy")).toEqual([undefined, "not"]);
    expect(positions(group + ". Skip the next dose if dizzy")).toEqual([undefined, "not"]);
    expect(positions(group + ". Do not take for two days if dizzy")).toEqual([undefined, undefined]);
    expect(positions("Take 1 tablet daily. Take 2 tablets at bedtime" + hold)).toEqual([undefined, "not"]);
    expect(positions("Take 1 tablet at 08:00 and apply 2 drops to the left eye at 18:00. Hold if dizzy"))
      .toEqual([undefined, "not"]);
  });
});
