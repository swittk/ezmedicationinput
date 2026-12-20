import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const registered = { code: "inspect", display: "Check", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };

const observed = "Observe for dizziness";
const daily = observed + " daily";
const next = ", take 2 tablets as needed";

it.each([
  daily + next,
  "Check blood pressure daily" + next,
  "Inspect for fever daily" + next,
  "Observe for 30 minutes daily" + next,
  daily + ", if needed take 2 tablets",
  daily + ", if needed, take 2 tablets",
  daily + ", take 2 tablets if dizzy",
  daily + " at 08:00" + next,
  daily + " for 3 days" + next,
  "สังเกตอาการเวียนศีรษะ วันละครั้ง, กิน 2 เม็ด เมื่อจำเป็น",
  "ตรวจความดันโลหิต วันละครั้ง, กิน 2 เม็ด เมื่อจำเป็น"
])("leaves the PRN dose without an invented recurrence in %s", source => {
  const options = source.startsWith("Inspect") ? { instructionActionMap: { inspect: registered } } : undefined;
  for (const dosage of views(source, options)) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.amounts?.[0].quantity?.value).toBe(2);
    expect(first.asNeeded).toBe(true);
    expect(first.schedule?.recurrence?.frequency).toBeUndefined();
    expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
    const action = first.syntax?.instructionGraph?.actions[0];
    expect(action?.predicate.semanticClass).toBe("observe");
    const thai = source.charCodeAt(0) > 127;
    expect(action?.args).toContainEqual(expect.objectContaining({ role: "time", text: thai ? "วันละครั้ง" : "daily" }));
    if (source.includes("08:00"))
      expect(action?.args).toContainEqual(expect.objectContaining({ role: "time", text: "08:00" }));
    if (source.includes("3 days"))
      expect(action?.args).toContainEqual(expect.objectContaining({ role: "duration", relation: "for" }));
    const label = formatSig(dosage, "long", { locale: thai ? "th" : "en", realizationMode: "normalized" });
    expect(label.indexOf(thai ? "วันละครั้ง" : "once daily")).toBeGreaterThanOrEqual(0);
    expect(label.indexOf(thai ? "วันละครั้ง" : "once daily")).toBeLessThan(label.indexOf(thai ? "2 เม็ด" : "2 tablets"));
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([daily + " if needed", observed + " if needed daily"])(
  "keeps a predicate before the delimiter on %s", prefix => {
    for (const dosage of views(prefix + ", take 2 tablets")) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      const graph = first.syntax?.instructionGraph;
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "time", text: "daily" }));
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

it("keeps an independently repeated dose optional after the delimiter", () => {
  for (const dosage of views(daily + ", if dizzy take 2 tablets twice daily")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBe(true);
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 16, quantityKind: "maximum" });
  }
});

it.each([observed + ", daily take 2 tablets", observed + ", take 2 tablets daily"])(
  "honors the tablet's own recurrence after the delimiter in %s", source => {
    for (const dosage of views(source)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.schedule?.recurrence?.frequency).toBe(1);
      expect(first.syntax?.instructionGraph?.actions[0].args.some(a => a.role === "time")).toBe(false);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
    }
  });

it("preserves both the observation and a separately guarded contact instruction", () => {
  for (const dosage of views(daily + ", if needed contact your doctor")) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "time", text: "daily" }));
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 1 }));
    expect(nextDueDoses(dosage, query)).toEqual([]);
  }
});

it.each([
  ["Check blood pressure if dizzy", "dizzy", ""],
  ["Check blood pressure daily if dizzy", "dizzy", "daily"],
  ["Inspect for fever daily if dizzy", "dizzy", "daily"],
])("keeps a substantive condition on its selected procedural Action: %s", (instruction, condition, cadence) => {
  const options = instruction.startsWith("Inspect") ? { instructionActionMap: { inspect: registered } } : undefined;
  for (const dosage of views(instruction + ", take 1 tablet twice daily", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.asNeeded).toBeFalsy();
    expect(row.predicate).toBeUndefined();
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.schedule?.recurrence?.frequency).toBe(2);
    expect(graph?.actions[0].predicate.semanticClass).toBe("observe");
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: condition })
    }));
    const times = graph?.actions[0].args.filter(a => a.role === "time").map(a => a.text);
    expect(times).toEqual(cadence ? [cadence] : []);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
  }
});

it("keeps the Thai local need with the observation rather than the following daily dose", () => {
  for (const dosage of views("ตรวจความดันโลหิต วันละครั้ง เมื่อจำเป็น, กิน 2 เม็ด วันละ 2 ครั้ง")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.frequency).toBe(2);
    expect(row.amounts?.[0].quantity?.value).toBe(2);
    expect(row.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "time", text: "วันละครั้ง" }));
    expect(row.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "when", toActionIndex: 0 }));
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(16);
  }
});

it("keeps a guarded contact and an observation course from becoming a prescription", () => {
  for (const wire of views("Observe for dizziness for 3 days. If fever returns, call the clinic.")) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.some(row => row.asNeeded || row.schedule?.recurrence?.courseLength || row.amounts?.length)).toBe(false);
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    const actions = graphs.flatMap(g => g.actions);
    expect(actions.map(a => a.predicate.semanticClass)).toEqual(["observe", "communicate"]);
    expect(actions[0].args.map(a => a.text)).toEqual(["dizziness", "for 3 days"]);
    expect(actions[1].args.map(a => a.text)).toEqual(["the clinic"]);
    const contact = graphs.find(g => g.actions.includes(actions[1]))!;
    expect(contact.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: contact.actions.indexOf(actions[1]), condition: expect.objectContaining({ text: "fever returns" })
    }));
    expect(nextDueDoses(wire, query)).toEqual([]);
  }
});

it.each([
  ["If dizzy OR nauseous", "any"],
  ["If dizzy OR if nauseous", "any"],
  ["If dizzy AND if nauseous", "all"],
] as const)("keeps both findings of %s on the observation, not the following medication", (lead, operator) => {
  const text = lead + ", check blood pressure daily. Take 1 tablet twice daily.";
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const rows = course.stages.flatMap(stage => stage.administrations);
    const procedure = rows.find(row => row.syntax?.instructionGraph?.actions.some(action => action.predicate.semanticClass === "observe"));
    const graph = procedure?.syntax?.instructionGraph;
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ operator,
        operands: [expect.objectContaining({ text: "dizzy", coding: expect.objectContaining({ code: "404640003" }) }),
          expect.objectContaining({ text: "nauseous" })] })
    }));
    const dose = rows.find(row => row.amounts?.[0].quantity?.value === 1);
    expect(dose?.schedule?.recurrence?.frequency).toBe(2);
    expect(dose?.asNeeded || dose?.predicate || dose?.syntax?.instructionGraph?.relations?.length).toBeFalsy();
    expect(nextDueDoses(course, query)).toHaveLength(6);
  }
});

it("keeps a nested conjunction and a provider finding inside the observing action's disjunction", () => {
  const options: ParseOptions = { instructionActionMap: { inspect: registered },
    symptomMap: { glarfy: { text: "local symptom", coding: { system: "urn:example:finding", code: "local-finding" } } } };
  const source = "If dizzy or glarfy and tired, inspect temperature daily. Take 1 tablet twice daily.";
  for (const wire of views(source, options)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const graph = rows.find(row => row.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "inspect"))?.syntax?.instructionGraph;
    expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0, condition: { operator: "any", operands: [
      { text: "dizzy" }, { operator: "all", operands: [{ text: "glarfy", coding: { code: "local-finding" } }, { text: "tired" }] }
    ] } });
    expect(rows.find(row => row.amounts?.length)?.asNeeded).toBeFalsy();
  }
});
