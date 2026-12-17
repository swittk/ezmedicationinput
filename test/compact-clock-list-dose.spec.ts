import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a compact clock list is the Action's Time, not its Object", () => {
  for (const input of [
    "Take 1 tablet at 8am/8pm",
    "Take 1 tablet at 08:00/20:00",
    "รับประทาน 1 เม็ด เวลา 08:00/20:00"
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});

describe("separators between written clocks stay inside one Time", () => {
  for (const [input, value] of [
    ["Take 2 puffs at 8am/2pm/8pm", 2],
    ["Take 2 puffs at 8am / 2pm / 8pm", 2],
    ["Take 1 tablet at 08:00/14:00/20:00", 1],
    ["รับประทาน 1 เม็ด เวลา 08:00/14:00/20:00", 1]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "14:00:00", "20:00:00"]);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(value);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
