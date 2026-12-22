import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

function views(text: string, locale: string) {
  const parsed = parseSig(text, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(wire => JSON.parse(JSON.stringify(wire)) as typeof wire);
}

describe("The selected route belongs to its own presentation", () => {
  it.each([
    ["en", "Inject 1 unit subcutaneously at 08:00", "2 tablets at 22:00", "34206005", "740685003"],
    ["th", "ฉีดใต้ผิวหนัง 1 ยูนิต เวลา 08:00", "2 เม็ด เวลา 22:00", "34206005", "740685003"],
    ["en", "Instill 1 drop in the left eye at 08:00", "2 tablets at 22:00", "54485002", "738994005"],
    ["th", "หยอดตาซ้าย 1 หยด เวลา 08:00", "2 เม็ด เวลา 22:00", "54485002", "738994005"]
  ])("does not label newly stated tablets with the previous injection or ocular route (%s %s)", (locale, first, second, route, method) => {
    for (const boundary of [". ", ", "]) for (const wire of views(first + boundary + second + ".", locale)) {
      const administrations = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(2);
      expect(administrations[0].route?.coding?.[0]?.code).toBe(route);
      expect(administrations[0].method?.coding?.[0]?.code).toBe(method);
      expect(administrations[1].route).toBeUndefined();
      expect(administrations[1].method).toBeUndefined();
      expect(administrations[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      const from = "2027-01-01T00:00:00Z";
      expect(nextDueDosesDetailed(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 })
        .map(due => [due.time, due.administration.amounts?.[0]?.quantity?.value])).toEqual([
        ["2027-01-01T08:00:00+00:00", 1], ["2027-01-01T22:00:00+00:00", 2]
      ]);
    }
  });

  it.each([
    ["en", "Take 1 tablet at 08:00. 2 capsules at 22:00."],
    ["th", "กิน 1 เม็ด เวลา 08:00. 2 แคปซูล เวลา 22:00."]
  ])("retains disjoint oral and headless amounts without inventing the latter route (%s)", (locale, source) => {
    for (const wire of views(source, locale)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.unit)).toEqual(["tab", "cap"]);
      expect(rows[0].route?.coding?.[0]?.code).toBe("26643006");
      expect(rows[1].route).toBeUndefined();
      expect(rows[1].method).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
    }
  });

  it.each([
    ["en", "Inject 1 unit subcutaneously at 08:00. Then 2 units at 22:00.", "Inject 1 unit subcutaneously at 08:00. Take 2 tablets at 22:00."],
    ["th", "ฉีดใต้ผิวหนัง 1 ยูนิต เวลา 08:00. จากนั้น 2 ยูนิต เวลา 22:00.", "ฉีดใต้ผิวหนัง 1 ยูนิต เวลา 08:00. กิน 2 เม็ด เวลา 22:00."]
  ])("keeps the selected route of a true continuation or of an explicit new Method (%s)", (locale, continuation, explicit) => {
    for (const [text, code] of [[continuation, "34206005"], [explicit, "26643006"]]) for (const wire of views(text, locale)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.route?.coding?.[0]?.code)).toEqual(["34206005", code]);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    }
  });

  it.each([
    ["en", "Inject 1 unit subcutaneously at 08:00. 2 tablets daily.", "cadence"],
    ["th", "ฉีดใต้ผิวหนัง 1 ยูนิต เวลา 08:00. 2 เม็ด วันละครั้ง.", "cadence"],
    ["en", "Instill 1 drop in the left eye at 08:00. 2 tablets at bedtime.", "bedtime"],
    ["th", "หยอดตาซ้าย 1 หยด เวลา 08:00. 2 เม็ด ก่อนนอน.", "bedtime"],
    ["en", "Inject 1 unit subcutaneously at 08:00. 2 tablets.", "bare"],
    ["th", "ฉีดใต้ผิวหนัง 1 ยูนิต เวลา 08:00. 2 เม็ด.", "bare"],
    ["en", "Inject 1 unit subcutaneously at 08:00. 2 tablets for 7 days.", "course"],
    ["th", "ฉีดใต้ผิวหนัง 1 ยูนิต เวลา 08:00. 2 เม็ด เป็นเวลา 7 วัน.", "course"]
  ])("does not make a different authored presentation inherit a route without a Clock (%s %s)", (locale, text, kind) => {
    for (const wire of views(text, locale)) {
      const [prior, recipient] = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(prior.route?.coding?.[0]?.code).toBe(kind === "bedtime" ? "54485002" : "34206005");
      expect(prior.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(recipient.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(recipient.route).toBeUndefined();
      expect(recipient.method).toBeUndefined();
      const timing = recipient.schedule?.recurrence;
      expect(timing?.clocks).toBeUndefined();
      if (kind === "bedtime") expect(timing?.anchors).toEqual(["HS"]);
      if (kind === "cadence") expect(timing).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      if (kind === "course") {
        expect(timing?.courseLength?.value).toBe(7);
        expect(timing?.courseLength?.code ?? timing?.courseLength?.unit).toMatch(/^(d|days?)$/);
      }
      if (kind === "bare") expect(recipient.schedule).toBeUndefined();
    }
  });
});
