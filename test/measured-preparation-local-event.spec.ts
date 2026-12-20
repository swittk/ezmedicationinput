import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const when = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
const custom = {
  instructionActionMap: {
    solvex: { code: "solvex", display: "Solvex", semanticClass: "prepare" as const, procedural: true, acceptsAmount: true,
      definesDose: true, argumentParser: "mix-substance" as const, realizer: "mix-substance" as const,
      argumentParserConfig: { primaryConcepts: ["water"] } }
  }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)].map(value => {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    return { wire, rows };
  });
}

it.each([
  ["Do not crush or dissolve 1 tablet every morning", "dissolve", false, false],
  ["ห้ามบด หรือละลาย 1 เม็ด ทุกเช้า", "dissolve", false, false],
  ["Take 2 mL daily. Do not crush or dissolve 1 tablet every morning", "dissolve", true, false],
  ["Do not crush or dissolve 1 tablet every morning. Take 2 mL daily", "dissolve", true, false],
  ["Do not crush or dissolve 1 tablet every morning PRN pain", "dissolve", false, true],
  ["Take 2 mL daily. Do not crush or dissolve 1 tablet every morning PRN pain", "dissolve", true, true],
  ["Do not crush or dissolve 1 tablet every morning PRN pain. Take 2 mL daily", "dissolve", true, true],
  ["Do not crush or solvex 1 tablet every morning PRN pain. Take 2 mL daily", "solvex", true, true]
] as const)("keeps the measured preparation’s selected Event in its warning: %s", (text, lemma, independent, prn) => {
  const result = parseSig(text, lemma === "solvex" ? custom : undefined);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const { wire, rows } of views(result)) {
    expect(rows.flatMap(m => m.amounts ?? []).map(m => m.quantity)).toMatchObject(independent ? [{ value: 2, unit: "mL" }] : []);
    expect(rows.every(m => !m.asNeeded)).toBe(true);
    expect(nextDueDoses(wire, when)).toEqual(independent ? ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"] : []);
    const graph = rows.find(m => m.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === lemma))?.syntax?.instructionGraph;
    const negatives = graph?.actions.filter(a => a.polarity === "negate");
    expect(negatives?.map(a => a.predicate.lemma)).toEqual(["crush", lemma]);
    const selected = negatives![1];
    expect(selected.args.find(a => a.role === "time")?.normalized).toBe("MORN");
    expect(selected.args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(selected.args.filter(a => a.role === "object")).toHaveLength(0);
    if (prn)
      expect(selected.args.find(a => a.role === "manner" && a.asNeeded)?.components?.[0].coding?.code).toBe("22253000");
  }
});

it("preserves the same standing instruction when the preparation is affirmative", () => {
  for (const { wire, rows } of views(parseSig("Dissolve 1 tablet every morning PRN pain"))) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].asNeeded).toBe(true);
    expect(nextDueDoses(wire, when)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })).toBe(
      "Dissolve 1 tablet daily in the morning as needed for pain."
    );
  }
});

it("keeps the original quantified preparation medium separate from the consuming dose", () => {
  const result = parseSig("Dissolve 1 tablet in water then take 2 capsules daily");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const { wire, rows } of views(result)) {
    expect(rows.flatMap(r => r.amounts ?? []).map(d => d.quantity)).toMatchObject([{ value: 2, unit: "cap" }]);
    const prep = rows[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "dissolve");
    expect(prep?.args.find(a => a.role === "substance")?.coding?.code).toBe("11713004");
    expect(nextDueDoses(wire, when)).toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
  }
});
