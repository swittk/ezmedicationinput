import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

const route = (source: string) => {
  const r: any = parseSig(source);
  return r.meta.canonical.course.stages[0].administrations[0].route?.coding?.[0]?.code;
};

describe("a puff dose selects the respiratory route over the verb's default oral route", () => {
  it.each([
    "Take 2 puffs", "Take 2 puffs bid", "Take 1 puff as needed", "Take 2 puffs when short of breath",
    "Inhale 2 puffs when short of breath"
  ])("%s is inhaled", source => expect(route(source)).toBe("447694001"));

  it.each(["Take 2 puffs by mouth", "Take 2 tablets", "Take 1 tablet bid"])(
    "%s keeps its oral route", source => expect(route(source)).toBe("26643006"));
});
