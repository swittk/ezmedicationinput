import { expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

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

it.each([
  { locale: "en", source: "Dissolve 1 tablet in water then drink 2 mL twice daily", patient: [2] },
  { locale: "th", source: "ละลายยา 1 เม็ด ในน้ำ 100 มล แล้วดื่ม 5 มล", patient: [5] },
  { locale: "en", source: "Dissolve 1 tablet in warm water then drink 2 mL; " +
    "Dissolve 1 tablet in warm water then drink 3 mL", patient: [2, 3] }
] as const)("keeps both the ingredient and the recipient's own dose for $source", ({ locale, source, patient }) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual(patient);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.reduce((all, stage) =>
      all.concat(stage.administrations), [] as typeof course.stages[number]["administrations"]);
    expect(rows).toHaveLength(patient.length);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], graph = row.syntax?.instructionGraph;
      expect(row.amounts).toHaveLength(1);
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: patient[i], unit: "mL" });
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: "amount", quantity: expect.objectContaining({ value: 1, unit: "tab" })
      }));
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "then", administrationTarget: true }));
    }
  }
});

it("keeps prepared and directly measured amounts at their own times across sentence boundaries", () => {
  const parsed = parseSig("Mix 1 packet with water, then drink it each morning. " +
    "Dissolve 2 tablets in water then drink each afternoon. Take 3 capsules every evening.");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.reduce((out, stage) =>
      out.concat(stage.administrations), [] as typeof course.stages[number]["administrations"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 1, unit: "packet" }, { value: 2, unit: "tab" }, { value: 3, unit: "cap" }
    ]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["AFT"], ["EVE"]]);
    expect(rows[0].syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["mix", "drink"]);
    expect(rows[1].syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["dissolve", "drink"]);
  }
});

it("keeps an explicit route and its course length on the measured successor", () => {
  const parsed = parseSig("Mix 1 packet with water, then drink it each morning. Take 2 tablets by mouth for 3 days.");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const [first, second] = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect(first.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(second.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(second.route?.coding?.[0]?.code).toBe("26643006");
    const length = second.schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(3);
    expect(length?.code ?? length?.unit).toBe(FhirPeriodUnit.Day);
  }
});

it("keeps the transfer local when independent measured commands surround it", () => {
  const parsed = parseSig("Take 2 tablets by mouth each morning. Mix 1 packet with water, " +
    "then drink it each evening. Take 3 tablets by mouth each afternoon.");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const [first, prepared, last] = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect([first, prepared, last].map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "tab" }, { value: 1, unit: "packet" }, { value: 3, unit: "tab" }
    ]);
    expect([first, prepared, last].map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["AFT"]]);
    expect(first.route?.coding?.[0]?.code).toBe("26643006");
    expect(last.route?.coding?.[0]?.code).toBe("26643006");
    expect(prepared.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["mix", "drink"]);
  }
});

it("binds an explicit reference without inventing a recurrence or using the vehicle as a dose", () => {
  const parsed = parseSig("Mix 1 packet with 30 mL of water, then drink it.");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const [row] = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "packet" } }]);
    expect(row.schedule?.recurrence?.period).toBeUndefined();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
    expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "substance", text: "30 mL of water" }));
    expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({ role: "object", text: "it" }));
  }
});

it("keeps the explicit consuming course bound separate from a later measured recurrence", () => {
  const parsed = parseSig("Mix 1 packet with water, then drink it for 5 days. Take 2 tablets each morning.");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const [first, next] = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect(first.amounts).toMatchObject([{ quantity: { value: 1, unit: "packet" } }]);
    const length = first.schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(5);
    expect(length?.code ?? length?.unit).toBe(FhirPeriodUnit.Day);
    expect(first.schedule?.recurrence?.period).toBeUndefined();
    expect(next.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
    expect(next.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(next.schedule?.recurrence?.courseLength).toBeUndefined();
  }
});
