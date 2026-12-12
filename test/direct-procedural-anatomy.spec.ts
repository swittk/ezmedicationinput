import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))].map(input => ({
      input, course: importCanonicalCourse(input),
      en: formatSig(input, "long", { locale: "en", realizationMode: "normalized" }),
      th: formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
    }));
}

it("keeps the direct anatomical object and reciprocal manner in both languages", () => {
  for (const source of ["Rub hands together.", "ถูมือเข้าด้วยกัน"]) {
    for (const { course, input, en, th } of views(source)) {
      const [member] = course.stages[0].administrations;
      expect(member.syntax!.instructionGraph!.actions).toMatchObject([{
        predicate: { lemma: "rub" }, args: [
          { role: "site", coding: { code: "85562004" } },
          { role: "manner", conceptId: "together" }
        ]
      }]);
      expect(en).toBe("Rub hands together.");
      expect(th).toBe("ถูมือเข้าด้วยกัน.");
      expect(member.amounts ?? []).toHaveLength(0);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  }
});

it("keeps the direct site and manner before the selected result or elapsed duration", () => {
  for (const source of ["Rub hands together until dry.", "ถูมือเข้าด้วยกันจนแห้ง", "Rub both hands together until dry."]) {
    for (const { course, en, th } of views(source)) {
      const action = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(action.args).toMatchObject([{ role: "site" }, { role: "manner", conceptId: "together" },
        { role: "result", relation: "until" }]);
      expect(en).toBe(source.indexOf("both") >= 0 ? source : "Rub hands together until dry.");
      expect(th).toContain(source.indexOf("both") >= 0 ? "ถูมือทั้งสองข้างเข้าด้วยกัน" : "ถูมือเข้าด้วยกัน");
      expect(th).toContain("แห้ง");
      expect(th).not.toContain("ให้เกิด");
    }
  }
  for (const { course, en, th } of views("Rub hands together for 30 seconds.")) {
    const action = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
    expect(action.args).toMatchObject([{ role: "site" }, { role: "manner" },
      { role: "duration", quantity: { value: 30, unit: "s" } }]);
    expect(en).toBe("Rub hands together for 30 seconds.");
    expect(th).toContain("ถูมือเข้าด้วยกัน");
    expect(th).toContain("30 วินาที");
  }
});

it("retains the prohibition on the complete hand motion", () => {
  for (const { course, en, th } of views("Do not rub hands together.")) {
    expect(course.stages[0].administrations[0].syntax!.instructionGraph!.actions).toMatchObject([
      { polarity: "negate", args: [{ role: "site" }, { role: "manner" }] }
    ]);
    expect(en).toBe("Do not rub hands together.");
    expect(th).toBe("ห้ามถูมือเข้าด้วยกัน.");
  }
});

it("keeps the hands local and the separately selected application amount executable", () => {
  for (const [measure, value, unit] of [["", 1, "mL"], ["2 g ", 2, "g"]] as const) {
    const source = `Pour 1 mL into the palm, rub hands together, then apply ${measure}to the affected area twice daily.`;
    for (const { input, course, en, th } of views(source)) {
      expect(course.stages).toHaveLength(1);
      const [member] = course.stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value, unit } }]);
      expect(member.syntax!.site?.text).toBe("affected area");
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "amount", text: "1 mL" }));
      expect(actions[1]).toMatchObject({ predicate: { lemma: "rub" }, args: [{ role: "site" }, { role: "manner" }] });
      expect(en).toContain("rub hands together");
      expect(th).toContain("ถูมือเข้าด้วยกัน");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 14 * value, unit, quantityKind: "scheduled" });
    }
  }
});

it("preserves a timed motion and separately measured applications", () => {
  for (const { input } of views("Pour 1 mL into the palm, rub hands together twice daily.")) {
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 14, unit: "mL" });
  }
  const source = "Pour 1 mL into the palm, apply 1 g to the left arm, then apply 2 g to the right arm twice daily.";
  for (const { course } of views(source)) {
    expect(course.stages.map(stage => stage.administrations[0].amounts)).toMatchObject([
      [{ quantity: { value: 1, unit: "g" } }], [{ quantity: { value: 2, unit: "g" } }]
    ]);
  }
});

it.each([["your palm", " and "], ["the palm", "; "]])("links the amount in %s to its application", (vessel, link) => {
  const source = "Pour 2 mL into " + vessel + link + "rub it into your scalp before bed.";
  for (const { input, course, en, th } of views(source)) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe("scalp");
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: "destination", text: vessel, coding: expect.objectContaining({ code: "731973001" })
    }));
    expect(th).toContain("ฝ่ามือ");
    expect(graph.actions[1].args).toMatchObject([
      { role: "object", text: "it" }, { role: "site", text: "your scalp" }, { role: "time", normalized: "HS" }
    ]);
    expect(en).toMatch(/rub it into (the )?scalp before sleep/);
    expect(th).toContain("ถูยานี้เข้าไปในหนังศีรษะก่อนนอน");
    expect(nextDueDoses(input, { ...query, eventClock: { HS: "22:15" }, limit: 1 }))
      .toEqual(["2027-01-04T22:15:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 8, unit: "mL" });
  }
});

it("distinguishes a transfer to both palms from one palm sharing the same anatomy code", () => {
  for (const { course, th, en } of views("Pour 2 mL into your palms and rub it into your scalp before bed.")) {
    const row = course.stages[0].administrations[0];
    expect(row.target?.text).toBe("scalp");
    expect(en).toContain("into both palms");
    expect(th).toContain("ฝ่ามือทั้งสองข้าง");
    expect(row.amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
  }
});
