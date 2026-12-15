import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each([
  ["at bedtime", { when: ["HS"] }],
  ["at 08:00", { timeOfDay: ["08:00:00"] }],
  ["in the morning", { when: ["MORN"] }]
] as const)("retains the measured dose and authored %s at a sentence boundary", (position, repeat) => {
  const text = "Take 1 tablet " + position;
  const plain = parseSig(text);
  const punctuated = parseSig(text + ".");
  expect(punctuated.meta.leftoverText).toBeUndefined();
  for (const result of [plain, punctuated]) {
    const parts = result.fhirNext.step.flatMap(step => step.component);
    expect(parts).toHaveLength(1);
    expect(parts[0].method?.text).toBe("Take");
    expect(parts[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parts[0].timing?.repeat).toMatchObject(repeat);
  }
});
