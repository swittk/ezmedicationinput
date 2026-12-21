import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { NOON: "12:00", MORN: "08:00", HS: "22:00" } };

it.each([
  ["Dissolve 1 tablet in water and drink", "at noon", "12:00", 1],
  ["Mix 1 packet with water, then drink", "at 08:00", "08:00", 1],
  ["Pour 2 mL into the palm and rub into the scalp", "at noon", "12:00", 2],
  ["Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the arm", "at noon", "12:00", 2]
] as const)("shares the terminal bound across the measured weekday choice after %s", (lead, time, clock, amount) => {
  const source = lead + " " + time + " on Monday or " + time + " on Friday for 3 days.";
  const r = parseSig(source);
  for (const v of [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]) {
    const dosage = JSON.parse(JSON.stringify(v));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(row.amounts?.[0].quantity?.value).toBe(amount);
      const recurrence = row.schedule?.recurrence, length = recurrence?.courseLength;
      expect(recurrence?.dayOfWeek).toEqual([i ? "fri" : "mon"]);
      expect(length?.value).toBe(3);
      expect(length?.code ?? length?.unit).toBe(FhirPeriodUnit.Day);
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(i ? 0 : amount);
      expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual(i ? [] : ["2027-01-04T" + clock + ":00+00:00"]);
    }
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      for (const name of locale === "en" ? ["monday", "friday"] : ["วันจันทร์", "วันศุกร์"])
        expect(label.split(name)).toHaveLength(2);
    }
  }
});

it("keeps the local day out of the following governed event with distinct dayparts", () => {
  const parsed = parseSig("Dissolve 1 tablet in water, then drink in the morning on Monday or at bedtime on Friday.");
  const rows = parsed.meta.canonical.course!.stages[0].administrations;
  expect(rows.map(a => a.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
  for (const row of rows) {
    const times = row.syntax!.instructionGraph!.actions[1].args.filter(a => a.role === "time");
    expect(times).toHaveLength(1);
    expect(times[0].text.toLowerCase()).not.toContain("monday");
  }
});

it("retains distinct times on the same weekday under one prepared course", () => {
  const parsed = parseSig("Dissolve 1 tablet in water and drink at noon on Monday or at noon on Friday or at bedtime on Monday for 3 days.");
  const views = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
  const expected = [
    ["mon", "NOON", ["2027-01-04T12:00:00+00:00"]],
    ["fri", "NOON", []],
    ["mon", "HS", ["2027-01-04T22:00:00+00:00"]]
  ] as const;
  for (const view of views) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(expected.length);
    const group = rows[0].choice!.groupId, branches = new Set<string>();
    for (const [i, row] of rows.entries()) {
      const [day, event, due] = expected[i], choice = row.choice!;
      expect(choice.groupId).toBe(group);
      expect(branches.has(choice.branchId)).toBe(false);
      branches.add(choice.branchId);
      expect(row.amounts?.[0].quantity?.value).toBe(1);
      expect(row.schedule?.recurrence?.dayOfWeek).toEqual([day]);
      expect(row.schedule?.recurrence?.anchors).toEqual([event]);
      expect(row.schedule?.recurrence?.courseLength?.value).toBe(3);
      const options = { ...week, alternativeChoices: { [group]: choice.branchId } };
      expect(nextDueDoses(dosage, { ...options, limit: 3 })).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(due.length);
    }
  }
});
