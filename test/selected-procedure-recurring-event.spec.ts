import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, AdviceArgumentRole, type ParseOptions } from "../src";

const query = { from: "2026-12-20T00:00:00Z", orderedAt: "2026-12-20T00:00:00Z", timeZone: "UTC", limit: 2 };
function readings(text: string, options?: ParseOptions) {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)].map(wire => {
    const input = structuredClone(wire);
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    return { input, rows, actions };
  });
}

it.each([
  ["Do not shake the bottle every morning.", "shake", "MORN", "container", "bottle", "68276009"],
  ["Do not shake the bottle every night.", "shake", "NIGHT", "container", "bottle", "68276009"],
  ["Do not rinse with water every morning.", "rinse", "MORN", "substance", "water", "11713004"],
  ["Do not stir the liquid every evening.", "stir", "EVE", "object", "the liquid", undefined],
  ["Do not open the box every night.", "open", "NIGHT", "object", "the box", undefined]
] as const)("retains the actual nominal and independently governed Time: %s", (source, lemma, timing, role, nominal, code) => {
  for (const { input, actions, rows } of readings(source)) {
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([[lemma, "negate"]]);
    const args = actions[0].args;
    expect(args.map(a => a.role)).toEqual([role, "time"]);
    expect(args[0].normalized ?? args[0].text).toBe(nominal);
    if (code) expect(args[0].coding?.code).toBe(code);
    expect(args[1].normalized).toBe(timing);
  }
});

it.each([
  ["Do not swallow every morning.", "en"],
  ["ห้ามกลืนทุกเช้า.", "th"]
] as const)("does not reduce an authored recurring Event to a bare daypart: %s", (source, locale) => {
  for (const { input, actions } of readings(source, { locale })) {
    expect(actions[0].args).toMatchObject([{ role: "time", normalized: "MORN" }]);
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
  }
});

it("still prefers a real provider-declared homonym to a time interpretation", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "every morning": { code: "sample-kit", display: "Every Morning", role: AdviceArgumentRole.Object }
  } };
  for (const { actions } of readings("Do not shake every morning.", options)) {
    expect(actions[0].args).toMatchObject([{ role: "object", conceptId: "sample-kit" }]);
  }
});

it("keeps the independent measured prescription's own daily frequency", () => {
  for (const { rows, actions } of readings("Do not shake the bottle every morning. Take 2 mL daily.")) {
    expect(actions.filter(a => a.polarity === "negate")[0].args).toMatchObject([
      { role: "container", conceptId: "bottle" }, { role: "time", normalized: "MORN" }
    ]);
    const recipient = rows.find(row => row.amounts?.length);
    expect(recipient?.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(recipient?.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d" });
    expect(recipient?.schedule?.recurrence?.anchors).toBeUndefined();
  }
});

it("keeps each separate sentence's recurrence on its actual signed peer", () => {
  const source = "Do not chew or rinse every morning. Do not chew or rinse every evening.";
  for (const { input, rows, actions } of readings(source)) {
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
    expect(actions.map(action => [action.predicate.lemma, action.polarity]))
      .toEqual([["chew", "negate"], ["rinse", "negate"], ["chew", "negate"], ["rinse", "negate"]]);
    expect(actions[1].args.find(a => a.role === "time")?.normalized).toBe("MORN");
    expect(actions[3].args.find(a => a.role === "time")?.normalized).toBe("EVE");
  }
});
