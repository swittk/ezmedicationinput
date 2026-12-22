import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

it("keeps a product form and an explicit route with the same dose across a partial weekday hold", () => {
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 12,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const [phrase, value, unit] of [
    ["1 tablet", 1, "tab"], ["1 capsule by mouth", 1, "cap"], ["2 tablets orally", 2, "tab"]
  ] as const) {
    const p = parseSig(`Wash your hands. Take ${phrase} at noon and at bedtime and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.`,
      { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    const r6 = structuredClone(p.fhirNext);
    for (const input of [p.meta.canonical.course!, p.fhir, r6, toFhirR5Dosages(r6)]) {
      const dosage = structuredClone(input);
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.excludedWeekdays)).toEqual([undefined, ["tue"]]);
      for (const row of rows) {
        expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
        expect(row.target).toBeUndefined();
        expect(row.amounts?.[0].quantity).toMatchObject({ value, unit });
      }
      // One source handwashing instruction belongs to the course. A
      // split medication view does not license repeating it on every row.
      const wash = [];
      for (const row of rows) for (const action of row.syntax?.instructionGraph?.actions ?? [])
        if (action.predicate.lemma === "wash") wash.push(action);
      expect(wash).toMatchObject([{ sourceText: "Wash your hands", args: [
        { role: "site", text: "your hands", coding: { code: "85562004" } }
      ] }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })
        .match(/wash your hands/giu)).toHaveLength(1);
      const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(week.map(d => d.time.slice(8, 16))).toEqual(["05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00"]);
      expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 5 * value, unit });
    }
  }
});

it("keeps the comma-linked preparation off the measured hold with an overt route", () => {
  const p = parseSig("Wash hands, take 2 tablets orally at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.", { locale: "en" });
  const start = "2027-01-04T00:00:00Z";
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.target).toBeUndefined();
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    }
    expect(rows.map(row => row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)))
      .toEqual([["wash"], ["wash", "hold"]]);
    expect(calculateTotalUnits({ dosage, orderedAt: start, from: start, timeZone: "UTC", durationValue: 7,
      durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "22:00", NOON: "12:00", MORN: "08:00" } }))
      .toMatchObject({ totalUnits: 10, unit: "tab" });
  }
});

it("attaches a direct procedure once when the form is singular", () => {
  const calendar = " on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const [source, prn] of [
    ["Wash your hands. Take 1 tablet at bedtime and in the morning and in the evening", false],
    ["Wash your hands as needed. Take 1 tablet at bedtime and at noon and in the morning", true]
  ] as const) {
    const p = parseSig(source + calendar, { locale: "en" });
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(rows.length).toBe(prn ? 2 : 3);
      let count = 0;
      for (const row of rows) {
        expect(row.asNeeded).toBeUndefined();
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const action of row.syntax?.instructionGraph?.actions ?? []) {
          if (action.predicate.lemma !== "wash") continue;
          count++;
          expect(action.args[0]).toMatchObject({ role: "site", text: "your hands" });
          if (prn) expect(action.args[1]).toMatchObject({ role: "manner", asNeeded: true });
        }
      }
      expect(count).toBe(1);
    }
  }
});

it("keeps an explicit hold outside the scheduled days without losing a dose", () => {
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 12,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const [prefix, amount] of [["Wash your hands. Take 1 tablet", 1], ["Wash hands, take 2 tablets orally", 2]] as const) {
    const p = parseSig(prefix + " at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Friday.",
      { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows.map(r => r.excludedWeekdays)).toEqual([undefined, ["fri"]]);
      for (const row of rows) {
        expect(row.target).toBeUndefined();
        expect(row.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
      }
      const actions = rows[1].syntax?.instructionGraph?.actions;
      expect(actions?.find(a => a.predicate.lemma === "hold")?.args).toMatchObject([
        { role: "object", text: "the morning dose" }, { role: "time", text: "Friday" }
      ]);
      const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(week.map(d => d.time.slice(8, 16))).toEqual([
        "05T08:00", "05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 6 * amount, unit: "tab" });
    }
  }
});
