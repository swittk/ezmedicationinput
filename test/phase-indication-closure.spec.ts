import { expect, it } from "vitest";
import { parseSig } from "../src/index";

const phase = (early: string, late: string, condition: string) =>
  `Take 1 tablet at ${early} or at noon and 2 tablets at ${late} if ${condition} for 2 days`;

it("keeps each bounded phase's indication on its own explicitly coordinated doses", () => {
  const source = [
    phase("7 am", "8 pm", "blue fuzz"), phase("8 am", "9 pm", "green fuzz"),
    phase("6 am", "7 pm", "red fuzz"), phase("9 am", "10 pm", "gray fuzz")
  ].join("; then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  const { items, fhirNext } = parsed;
  expect(items).toHaveLength(12);
  expect(fhirNext.step).toHaveLength(4);
  const times = [["07:00", "12:00", "20:00"], ["08:00", "12:00", "21:00"],
    ["06:00", "12:00", "19:00"], ["09:00", "12:00", "22:00"]];
  const reasons = ["blue fuzz", "green fuzz", "red fuzz", "gray fuzz"];
  for (let stage = 0; stage < 4; stage++) {
    const components = fhirNext.step![stage].component;
    expect(components).toHaveLength(3);
    expect(components.every(component => component.asNeeded === true)).toBe(true);
    for (let member = 0; member < 3; member++) {
      const row = items[stage * 3 + member];
      expect(row.fhir.asNeeded).toBe(true);
      expect(row.longText).toContain(reasons[stage]);
      if (member === 1) {
        expect(row.longText).toContain("noon");
        expect(row.fhir.timing?.repeat?.when).toEqual(components[member].timing?.repeat?.when);
      } else {
        expect(row.fhir.timing?.repeat?.timeOfDay?.[0]?.slice(0, 5)).toBe(times[stage][member]);
        expect(components[member].timing?.repeat?.timeOfDay?.[0]?.slice(0, 5)).toBe(times[stage][member]);
      }
    }
  }
});

it.each([", then", "; then", ". Then"])("closes the complete Event list before %s", delimiter => {
  const before = "Take 1 tablet 30 minutes before breakfast, lunch, and dinner for 7 days";
  const after = "take 1 tablet at breakfast, lunch, and dinner for 7 days.";
  const parsed = parseSig(before + delimiter + " " + after, { locale: "en" });
  expect(parsed.items).toHaveLength(2);
  expect(parsed.fhirNext.step).toHaveLength(2);
  const times = [["ACM", "ACD", "ACV"], ["CM", "CD", "CV"]];
  for (let i = 0; i < 2; i++) {
    const r5 = parsed.items[i].fhir.timing?.repeat;
    const r6 = parsed.fhirNext.step![i].component[0].timing?.repeat;
    for (const repeat of [r5, r6]) {
      expect(repeat?.when).toEqual(times[i]);
      expect(repeat?.offset).toBe(i === 0 ? 30 : undefined);
      expect(repeat?.boundsDuration?.value).toBe(7);
    }
  }
});
