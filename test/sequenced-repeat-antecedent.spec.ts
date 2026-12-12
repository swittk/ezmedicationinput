import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet now then repeat 2 tablets if needed", ""],
  ["1 tablet now then repeat 2 tablets if needed", ""],
  ["Take 1 tablet now then repeat 2 tablets if pain persists or call the clinic", "call"],
  ["Take 1 tablet now then repeat 2 tablets if needed or wash hands", "wash"],
  ["1 tablet now then repeat 2 tablets if vomiting more than 3 times a day or wash hands", "wash"],
  ["กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าจำเป็น หรือล้างมือ", "wash"],
  ["1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน", ""]
])("keeps the guarded amount on the sequenced action in %s", (source, other) => {
  for (const input of views(source)) {
    const c = importCanonicalCourse(input);
    expect(c.stages).toHaveLength(1);
    expect(c.stages[0].administrations).toHaveLength(1);
    const row = c.stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.asNeeded).not.toBe(true);
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(other ? ["repeat", other] : ["repeat"]);
    expect(graph?.actions[0].args).toMatchObject([{ role: "amount", quantity: { value: 2, unit: "tab" } }]);
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    if (other) expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("2 tablets")).toHaveLength(2);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([", ", " then "])("preserves the event on the separate conditional follow-up after %s", link => {
  for (const input of views("Take 1 tablet now" + link + "repeat 2 tablets if needed at bedtime")) {
    const stages = importCanonicalCourse(input).stages;
    const rows = stages[stages.length - 1].administrations, follow = rows[rows.length - 1];
    expect(stages[0].administrations[0].asNeeded).not.toBe(true);
    expect(follow.asNeeded).toBe(true);
    expect(follow.amounts?.[0].quantity?.value).toBe(2);
    expect(follow.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(hit => [hit.time, hit.asNeeded])).toEqual([
      ["2027-01-01T00:00:00+00:00", false], ["2027-01-01T22:00:00+00:00", true]
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 3, quantityKind: "maximum" });
  }
});

it.each([", ", " then "])("keeps unequal authored course lengths distinct after %s", link => {
  for (const input of views("Take 1 tablet now for 2 days" + link + "repeat 2 tablets if needed for 3 days")) {
    const durations = [];
    for (const stage of importCanonicalCourse(input).stages) for (const row of stage.administrations)
      durations.push([row.amounts?.[0].quantity?.value, row.schedule?.recurrence?.courseLength?.value, !!row.asNeeded]);
    expect(durations).toEqual([[1, 2, false], [2, 3, true]]);
  }
});

it("leaves the authored medication choice unresolved across Then", () => {
  for (const input of views("Take 1 tablet now then repeat 2 tablets if dizzy or take 3 tablets at bedtime")) {
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
