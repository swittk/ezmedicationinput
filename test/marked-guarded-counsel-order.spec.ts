
import { expect, it } from "vitest";
import { AdvicePolarity, AdviceRelation, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const takeBeforeWarning = {
  en: "Take 1 tablet daily; then do not drive if drowsy.",
  th: "กินยา 1 เม็ด วันละครั้ง จากนั้นห้ามขับรถถ้าง่วงนอน"
};
const separate = {
  en: "Take 2 capsules at 20:00.",
  th: "กิน 2 แคปซูล เวลา 20:00."
};
const time = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byCode: { QD: ["09:00"] }, byFrequency: { "freq:1/d": ["09:00"] } }
};
function freshForms(parsed: ReturnType<typeof parseSig>) {
  const next = structuredClone(parsed.fhirNext);
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), next,
    structuredClone(toFhirR5Dosages(next))];
}

it.each([
  ["en", "alone"], ["th", "alone"], ["en", "first"], ["th", "first"], ["en", "last"], ["th", "last"]
] as const)("keeps the authored signed advice sequence on its measured owner (%s, %s)", (locale, order) => {
  const first = takeBeforeWarning[locale];
  const source = order === "alone" ? first : order === "last" ? separate[locale] + " " + first
    : first.replace(/\.?$/u, ".") + " " + separate[locale];
  const own = order === "last" ? 1 : 0;
  const expectedTimes = order === "alone"
    ? ["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]
    : ["2027-01-01T09:00:00+00:00", "2027-01-01T20:00:00+00:00",
       "2027-01-02T09:00:00+00:00", "2027-01-02T20:00:00+00:00"];
  function verify(input: ReturnType<typeof freshForms>[number]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(order === "alone" ? 1 : 2);
    expect(rows[own].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const graph = rows[own].syntax?.instructionGraph;
    const warnings = graph?.actions.filter(action => action.predicate.lemma === "drive") ?? [];
    expect(warnings).toHaveLength(1);
    expect(warnings[0].polarity).toBe(AdvicePolarity.Negate);
    const endpoint = graph!.actions.indexOf(warnings[0]);
    expect(graph!.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Then, administrationSource: true, toActionIndex: endpoint
    }));
    expect(graph!.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.If, toActionIndex: endpoint,
      condition: expect.objectContaining({ coding: expect.objectContaining({ code: "79519003" }) })
    }));
    expect(nextDueDoses(input, { ...time, limit: expectedTimes.length })).toEqual(expectedTimes);
    const supply = { ...time, dosage: input, durationValue: 2, durationUnit: "d" as const };
    if (order === "alone") expect(calculateTotalUnits(supply)).toMatchObject({ totalUnits: 2, unit: "tab" });
    else {
      expect(rows[1 - own].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(rows[1 - own].syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
      expect(() => calculateTotalUnits(supply)).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  }
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of freshForms(parsed)) {
    verify(input);
    for (const target of ["en", "th"] as const) {
      const generated = formatSig(input, "long", { locale: target, realizationMode: "normalized" });
      const reparsed = parseSig(generated, { locale: target });
      expect(reparsed.meta.leftoverText).toBeFalsy();
      verify(reparsed.meta.canonical.course!);
    }
  }
});

it("does not infer an overt sequence or move a guard onto the standing dose", () => {
  for (const input of freshForms(parseSig("Take 1 tablet daily; do not drive if drowsy."))) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.syntax?.instructionGraph?.relations?.some(edge => edge.kind === AdviceRelation.Then && !edge.implicit))
      .not.toBe(true);
    expect(nextDueDoses(input, { ...time, limit: 1 })).toEqual(["2027-01-01T09:00:00+00:00"]);
  }
});

it.each([["en", 4], ["th", 4], ["en", 8], ["th", 8]] as const)(
  "preserves every independent measured scope through authored and generated counsel (%s, %d)",
  (locale, count) => {
    const quantities = Array.from({ length: count }, (_, i) => i + 1);
    const clocks = quantities.map(value => String(value + 7).padStart(2, "0") + ":00");
    const source = quantities.map((value, i) => locale === "th"
      ? `กิน ${value} เม็ด เวลา ${clocks[i]} จากนั้นห้ามขับรถถ้าง่วงนอน.`
      : `Take ${value} ${value === 1 ? "tablet" : "tablets"} at ${clocks[i]}; then do not drive if drowsy.`).join(" ");
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const due = { ...time, limit: count };
    const expected = clocks.map(clock => "2027-01-01T" + clock + ":00+00:00");
    function verify(input: ReturnType<typeof freshForms>[number]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual(quantities);
      for (const row of rows) {
        const graph = row.syntax?.instructionGraph;
        expect(graph?.actions).toHaveLength(1);
        expect(graph?.actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma: "drive" } });
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.Then, administrationSource: true, toActionIndex: 0
        }));
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: 0,
          condition: expect.objectContaining({ coding: expect.objectContaining({ code: "79519003" }) })
        }));
      }
      expect(nextDueDoses(input, due)).toEqual(expected);
      expect(calculateTotalUnits({ ...due, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: count * (count + 1), unit: "tab" });
    }
    for (const input of freshForms(parsed)) {
      verify(input);
      for (const target of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale: target, realizationMode: "normalized" });
        const reread = parseSig(text, { locale: target });
        expect(reread.meta.leftoverText).toBeFalsy();
        verify(reread.meta.canonical.course!);
      }
    }
  }
);
