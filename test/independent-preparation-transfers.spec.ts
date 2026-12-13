import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([2, 6])("ties each measured preparation and its Route to its own actual consumer (%i)", count => {
  const source = Array.from({ length: count }, (_, i) =>
    "Measure " + (i + 4) + " mL of saline with a syringe and take by mouth").join("; ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.reduce((members, stage) =>
      members.concat(stage.administrations), [] as typeof course.stages[number]["administrations"]);
    expect(rows).toHaveLength(count);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], graph = row.syntax?.instructionGraph;
      expect(row.amounts?.[0]?.quantity).toMatchObject({value: i + 4, unit: "mL"});
      expect(row.route?.coding?.[0]?.code).toBe("26643006");
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["measure", "take"]);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: "amount", quantity: expect.objectContaining({value: i + 4, unit: "mL"})
      }));
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({role: "material", text: "a syringe"}));
      expect(graph?.actions[1].args.every(argument => argument.role !== "material")).toBe(true);
    }
  }
});

it("keeps mixed inferred and explicitly authored Routes on their own transferred amounts", () => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Measure " + (4 + i) + " mL of saline with a syringe and take" + (i % 2 ? " by mouth" : "")).join("; ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.reduce(
      (members, stage) => members.concat(stage.administrations), [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([4, 5, 6, 7, 8, 9]);
    for (const row of rows) {
      expect(row.route?.coding?.[0]?.code).toBe("26643006");
      expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["measure", "take"]);
    }
  }
});

it.each([" every 6 hours", " by mouth every 6 hours for 2 days"])(
  "retains each consumer’s separately written timing: %s", suffix => {
    const source = Array.from({ length: 6 }, (_, i) =>
      "Measure " + (4 + i) + " mL of saline with a syringe and take" + suffix).join("; ") + ".";
    const parsed = parseSig(source, { locale: "en" });
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.reduce(
        (members, stage) => members.concat(stage.administrations), [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([4, 5, 6, 7, 8, 9]);
      for (const row of rows) {
        const recurrence = row.schedule?.recurrence;
        expect(recurrence).toMatchObject({period: 6, periodUnit: "h"});
        if (suffix.endsWith("2 days")) {
          expect(recurrence?.courseLength?.value).toBe(2);
          expect(["d", "day", "days"]).toContain(recurrence?.courseLength?.unit);
        }
        else expect(recurrence?.courseLength).toBeUndefined();
        expect(row.route?.coding?.[0]?.code).toBe("26643006");
        expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["measure", "take"]);
      }
    }
  }
);

it.each(["", " by mouth every 6 hours"])("keeps the authored reason on each prepared dose%s", timing => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Measure " + (4 + i) + " mL of saline with a syringe and take" + timing + " as needed for nausea").join("; ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.reduce(
      (members, stage) => members.concat(stage.administrations), [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([4, 5, 6, 7, 8, 9]);
    for (const row of rows) {
      expect(row.asNeeded).toBe(true);
      if (timing) expect(row.schedule?.recurrence).toMatchObject({period: 6, periodUnit: "h"});
      else expect(row.schedule?.recurrence?.period).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["measure", "take"]);
    }
  }
  expect(parsed.fhir.map(row => row.asNeededFor?.[0]?.coding?.[0]?.code)).toEqual(
    Array.from({length: 6}, () => "422587007"));
});

it.each(["; ", ". ", ", "])("keeps preparation ingredients separate from the stated dose across %j", separator => {
  const source = "Dissolve 1 tablet in 100 mL water then take 5 mL" + separator +
    "Dissolve 2 tablets in 80 mL water then take 7 mL.";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.reduce((all, stage) =>
      all.concat(stage.administrations), [] as typeof course.stages[number]["administrations"]);
    expect(rows).toHaveLength(2);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], graph = row.syntax?.instructionGraph;
      expect(row.amounts).toHaveLength(1);
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: i ? 7 : 5, unit: "mL" });
      expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: i + 1, unit: "tab" }) }),
        expect.objectContaining({ role: "substance", quantity: expect.objectContaining({ value: i ? 80 : 100, unit: "mL" }) })
      ]));
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "then", administrationTarget: true }));
    }
  }
});
