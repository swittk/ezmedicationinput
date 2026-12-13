import { expect, it } from "vitest";
import { parseSig } from "../src/index";

it.each(["except if", "except when"])("treats %s as a negated native predicate", lead => {
  const result = parseSig("Take 1 tablet daily " + lead + " blood pressure is below 90 mmHg.");
  const slot = result.meta.canonical.course!.stages[0].administrations[0];
  expect(slot.syntax!.clinicalAdjuncts?.condition).toMatchObject({ kind: "not", condition: {
    kind: "measurement", name: "blood pressure", operation: "lt", value: 90
  } });
  expect(result.fhirNext.step?.[0]?.component[0].condition).toHaveLength(1);
});

it("keeps a conditional exception on its Thai/English timed recipient instead of inventing a course", () => {
  const phase = "Take 1 tablet at 7 am or at noon and 2 tablets at 8 pm ยกเว้นถ้าปวดเป็นเวลา 2 วัน";
  const result = parseSig(phase + ", then " + phase + ".");
  const stages = result.meta.canonical.course!.stages;
  expect(stages).toHaveLength(2);
  for (const stage of stages) {
    expect(stage.administrations).toHaveLength(3);
    for (const slot of stage.administrations) expect(slot.syntax!.schedule?.duration).toBeUndefined();
    expect(stage.administrations[0].syntax!.clinicalAdjuncts?.condition).toBeUndefined();
    expect(stage.administrations[1].syntax!.clinicalAdjuncts?.condition).toBeUndefined();
    expect(stage.administrations[2].syntax!.clinicalAdjuncts?.condition).toMatchObject({ kind: "not", condition: {
      kind: "state", name: "ปวดเป็นเวลา 2 วัน"
    } });
  }
});

it("keeps a real calendar exclusion and preserves incomplete conditional source", () => {
  const calendar = parseSig("Take 1 tablet daily except on Monday.");
  const clause = calendar.meta.canonical.course!.stages[0].administrations[0].syntax!;
  expect(clause.clinicalAdjuncts?.excludedWeekdays).toEqual(["mon"]);
  const partial = parseSig("Take 1 tablet daily except if.");
  expect(partial.meta.canonical.course!.stages[0].administrations[0].syntax!.leftovers
    .some(span => span.text === "except if")).toBe(true);
});
