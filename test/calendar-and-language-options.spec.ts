import { expect, it } from "vitest";
import { AdviceRelation, parseSig, registerMedicationDateResolver, toFhirR5Dosages } from "../src";

it("keeps the authored event arguments on each guarded action with calendar and wording preferences", () => {
  const source = "ถ้าระคายเคือง ล้างหน้า หลังเขย่าขวดก่อนใช้ และถ้าผิวแดง ล้างมือ หลังเขย่าขวดก่อนใช้";
  const datePolicy = { calendars: ["Buddhist", "gregory"], referenceDate: "2026-12-12" };
  const i18n = { locale: "th-TH", inherit: "th" };
  const base = parseSig(source, { locale: "th" }).meta.canonical.clauses[0].instructionGraph!;
  for (const options of [{ datePolicy }, { i18n }, { datePolicy, i18n }]) {
    const result = parseSig(source, { locale: "th", ...options });
    const graph = result.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(a => a.args)).toEqual(base.actions.map(a => a.args));
    expect(graph.relations?.filter(r => r.kind === AdviceRelation.If).map(r => [r.text, r.toActionIndex]))
      .toEqual([["ถ้าระคายเคือง", 0], ["ถ้าผิวแดง", 1]]);
    for (const action of graph.actions) for (const arg of action.args) {
      if (arg.span) expect(source.slice(arg.span.start, arg.span.end)).toBe(arg.text);
    }
    expect(result.fhir.every(row => !row.doseAndRate?.length && !row.timing)).toBe(true);
  }
});

it("resolves explicit calendar and field order in the selected schedule", () => {
  const result = parseSig("Take 1 tablet on 12/31/2026 and 01/07/2027", {
    datePolicy: { dateOrder: "MDY", referenceDate: "2026-12-12" },
    i18n: { locale: "en-GB", inherit: "en" }
  });
  const dates = ["2026-12-31", "2027-01-07"];
  expect(result.fhir[0].timing?.event).toEqual(dates);
  expect(toFhirR5Dosages(result.fhir, result.course)[0].timing?.event).toEqual(dates);
  expect(result.fhirNext.step![0].component[0].timing?.event).toEqual(dates);
});

it("retains the registered calendar resolver and stops on its first failed call", () => {
  const calls: number[] = [];
  registerMedicationDateResolver({
    id: "test-authored-calendar",
    resolveYear(year) {
      calls.push(year);
      throw new Error("calendar lookup failed");
    }
  });
  expect(() => parseSig("Take 1 tablet on 28/9/3026 and 29/9/3026", {
    datePolicy: { calendars: ["test-authored-calendar"], referenceDate: "2026-12-12" }
  })).toThrow("calendar lookup failed");
  expect(calls).toEqual([3026]);
});
