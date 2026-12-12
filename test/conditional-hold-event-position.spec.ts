import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("binds a conditional weekday Hold only to its own measured position", () => {
  for (const [amount, unit, value, day, code, guard, predicate] of [
    ["1 tablet", "tab", 1, "Sunday", "sun", "dizzy", { kind: "state", name: "dizzy", expected: true }],
    ["2 capsules", "cap", 2, "Tuesday", "tue", "dizzy", { kind: "state", name: "dizzy", expected: true }],
    ["1 tablet", "tab", 1, "Sunday", "sun", "pulse <60", { kind: "measurement", name: "pulse", operation: "lt", value: 60 }]
  ] as const) {
    const p = parseSig("Wash your hands. Take " + amount + " at noon and at bedtime and in the morning on " +
      day + "s and Thursdays, hold the morning dose on " + day + " if " + guard + ".", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
      toFhirR5Dosages(p.fhirNext)]) {
      const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["NOON", "HS"], ["MORN"]]);
      for (const row of rows) {
        expect(row.schedule?.recurrence?.dayOfWeek).toEqual([code, "thu"]);
        expect(row.excludedWeekdays).toBeUndefined();
        expect(row.asNeeded).toBeFalsy();
        expect(row.amounts?.[0].quantity).toMatchObject({ unit, value });
        expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
      }
      expect(rows[0].conditionTarget).toBeUndefined();
      expect(rows[0].syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "hold")).toBe(false);
      expect(rows[1].conditionTarget).toMatchObject({
        excludedWeekdays: [code], when: expect.arrayContaining(["MORN"]),
        condition: { kind: "not", condition: predicate }
      });
      const hold = rows[1].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "hold");
      expect(hold?.args).toMatchObject([{ role: "object", text: "the morning dose" }, { role: "time", text: day }]);
    }
  }
}, 30000);
