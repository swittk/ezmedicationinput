import { expect, it } from "vitest";
import { EventTiming, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function administrations(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(view =>
    importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations));
}

it("keeps an immediately preceding scalp cadence and PRN outside the measured oral calendar", () => {
  for (const [first, ...oral] of administrations("Rub into the scalp twice daily as needed Take 1 tablet at bedtime " +
      "and at noon and in the morning and in the evening on Tuesdays and Thursdays hold the bedtime dose on Tuesday.")) {
    expect(first.target?.text).toBe("scalp");
    expect(first.asNeeded).toBe(true);
    expect(first.amounts?.length ?? 0).toBe(0);
    expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(first.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["EVE", "HS", "MORN", "NOON"]);
    for (const r of oral) {
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(r.asNeeded).toBeFalsy();
      const t = r.schedule?.recurrence;
      expect(t?.frequency).not.toBe(2);
      const held = t?.anchors?.includes(EventTiming["Before Sleep"]);
      expect(t?.dayOfWeek).toEqual(held ? ["thu"] : ["tue", "thu"]);
      expect(r.excludedWeekdays ?? []).toEqual(held ? ["tue"] : []);
    }
  }
});

it("retains the preparation and its own administration before a separately measured liquid", () => {
  for (const [first, ...oral] of administrations("Pour 1 mL into the palm; apply to the arm twice daily, " +
      "Take 5 mL at bedtime and at noon and in the morning on Tuesdays and Thursdays. Hold the morning dose on Tuesday.")) {
    expect(first.target?.text).toBe("arm");
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mL" });
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(first.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply"]);
    expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["HS", "MORN", "NOON"]);
    for (const r of oral) {
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(r.target).toBeUndefined();
      const t = r.schedule?.recurrence;
      expect(t?.dayOfWeek).toEqual(t?.anchors?.includes(EventTiming.Morning) ? ["thu"] : ["tue", "thu"]);
    }
  }
});

it.each(["and", "or"])("keeps each day paired with its own clock across %s on one stated dose", word => {
  const source = "Take 1 tablet every Monday at 08:00 " + word + " Thursday at 19:00 " + word + " Saturday at 20:00";
  for (const rows of administrations(source)) {
    expect(rows.map(m => [m.schedule?.recurrence?.dayOfWeek, m.schedule?.recurrence?.clocks])).toEqual([
      [["mon"], ["08:00:00"]], [["thu"], ["19:00:00"]], [["sat"], ["20:00:00"]]
    ]);
    for (const row of rows) expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    if (word === "or") {
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(new Set(rows.map(m => m.choice?.groupId)).size).toBe(1);
      expect(new Set(rows.map(m => m.choice?.branchId)).size).toBe(3);
    } else for (const row of rows) expect(row.choice).toBeUndefined();
  }
});

it("keeps unpunctuated applications on their own sites and sides of the event", () => {
  const source = "Apply to the arm after use apply to the scalp before use apply to the face after use";
  for (const rows of administrations(source)) {
    expect(rows.map(m => [m.target?.text, m.schedule?.recurrence?.activityTiming?.map(a => [a.relation, a.activity.text])]))
      .toEqual([["arm", [["after", "use"]]], ["scalp", [["before", "use"]]], ["face", [["after", "use"]]]]);
  }
});

it.each(["and", "or"] as const)("keeps both bare named times with their own weekday across %s", link => {
  for (const rows of administrations("Take 1 tablet Monday morning " + link + " Thursday evening")) {
    expect(rows.map(row => [row.schedule?.recurrence?.dayOfWeek, row.schedule?.recurrence?.anchors]))
      .toEqual([[["mon"], [EventTiming.Morning]], [["thu"], [EventTiming.Evening]]]);
    for (const row of rows) expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    if (link === "or") {
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    } else for (const row of rows) expect(row.choice).toBeUndefined();
  }
});
