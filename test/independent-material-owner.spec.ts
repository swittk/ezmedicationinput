import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, nextDueDoses } from "../src";
import { AdviceArgumentRole, AdvicePolarity, type ParseOptions } from "../src/types";

function representations(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(x => JSON.parse(JSON.stringify(x)));
}

it.each([
  ["Take 3 tablets daily; drink plenty of water", "drink", "plenty-of-water", "en"],
  ["กิน 3 เม็ด วันละครั้ง; ดื่มน้ำตามมากๆ", "drink", "plenty-of-water", "th"],
  ["Take 3 tablets daily. Drink milk.", "drink", "milk", "en"]
])("keeps an independent material action separate from the prior dose: %s", (source, verb, id, locale) => {
  for (const input of representations(source, { locale })) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
    expect(members[0].schedule?.recurrence?.frequency).toBe(1);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(input, { orderedAt: from, from, timeZone: "UTC", limit: 2 }))
      .toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
    expect(members[0].syntax!.instructionGraph!.actions).toMatchObject([{ predicate: { lemma: verb },
      args: [expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: id })] }]);
  }
});

it.each(["clinic-berry", "changed-berry"])("keeps changed provider identity on the one owning Action: %s", code => {
  for (const input of representations("Take 3 tablets daily; drink Qberry", {
    instructionConceptMap: { qberry: { role: AdviceArgumentRole.Substance, code, display: code } }
  })) {
    const m = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(m).toHaveLength(1);
    expect(m[0].syntax!.instructionGraph!.actions[0].args[0].coding?.code).toBe(code);
    expect(m[0].amounts).toHaveLength(1);
  }
});

it("keeps a negative material Action signed, and a selected medication reference bound", () => {
  for (const input of representations("Take 3 tablets daily; do not drink alcohol")) {
    const m = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(m).toHaveLength(1);
    expect(m[0].syntax!.instructionGraph!.actions).toMatchObject([{ predicate: { lemma: "drink" }, polarity: AdvicePolarity.Negate }]);
  }
  for (const input of representations("Dissolve 1 tablet in water, then drink it each morning")) {
    const m = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(m).toHaveLength(1);
    expect(m[0].syntax!.instructionGraph!.actions.map(f => f.predicate.lemma)).toEqual(["dissolve", "drink"]);
    const start = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(input, { orderedAt: start, from: start, limit: 1, timeZone: "UTC", eventClock: { MORN: "08:00" } }))
      .toEqual(["2027-01-04T08:00:00+00:00"]);
  }
});

it("leaves a custom material and its bedtime on the independent conjunct, not the dose", () => {
  const source = "Take 3 tablets every morning and drink Qberry at bedtime";
  const from = "2027-01-04T00:00:00Z";
  for (const input of representations(source, {
    instructionConceptMap: { qberry: { role: AdviceArgumentRole.Substance, code: "clinic-berry", display: "Clinic berry" } }
  })) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
    const drinks = members[0].syntax?.instructionGraph?.actions.filter(frame => frame.predicate.lemma === "drink");
    expect(drinks).toHaveLength(1);
    expect(drinks![0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Substance, coding: expect.objectContaining({ code: "clinic-berry" }) }),
      expect.objectContaining({ role: AdviceArgumentRole.Time })
    ]));
    expect(nextDueDoses(input, { orderedAt: from, from, timeZone: "UTC", limit: 2, eventClock: { MORN: "08:00", HS: "21:00" } }))
      .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});
