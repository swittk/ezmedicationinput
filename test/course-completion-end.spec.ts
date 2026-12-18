import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a course that ends when the supply or condition ends", () => {
  it.each([
    ["Take 1 tablet daily until finished.", "Until finished"],
    ["Take 1 tablet daily until gone.", "Until finished"],
    ["กินวันละ 1 เม็ด จนหมด", "Until finished"],
    ["Take 1 tablet daily until healed.", "Until healed"],
    ["กินวันละ 1 เม็ด จนหาย", "Until healed"]
  ])("reads %s without inventing a date", (sig, instruction) => {
    const [item] = parseSig(sig).items;
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.fhir.additionalInstruction?.map(value => value.text)).toContain(instruction);
    expect(item.fhir.timing?.repeat?.boundsPeriod).toBeUndefined();
    expect(item.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
  });

  it.each([
    "Take 1 tablet daily until finished eating.",
    "Take 1 tablet daily until the pain is gone."
  ])("does not take a longer condition for supply completion: %s", sig => {
    const [item] = parseSig(sig).items;
    expect(item.fhir.additionalInstruction?.map(value => value.text) ?? []).not.toContain("Until finished");
    expect(item.meta.leftoverText).toContain("until");
  });
});
