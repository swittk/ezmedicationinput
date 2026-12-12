import { expect, it } from "vitest";
import { parseSig } from "../src";

const low = "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วัน";
const pulse = "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน";

it.each([[low, pulse], [pulse, low]])("keeps the measured action, recurring time and bound at each occurrence of %s", (first, second) => {
  const parts = [first, second, first];
  const parsed = parseSig(parts.join("; "), { locale: "th" });
  const clauses = parsed.meta.canonical.clauses;
  const components = (parsed.fhirNext.step ?? []).flatMap(step => step.component ?? []);
  for (const rows of [clauses, parsed.fhir, components]) expect(rows).toHaveLength(parts.length);
  for (let i = 0; i < parts.length; i++) {
    const [threshold, dose, when, days] = parts[i] === low ? [90, 1, "MORN", 7] : [60, 2, "EVE", 3];
    expect(clauses[i]).toMatchObject({
      rawText: parts[i],
      clinicalAdjuncts: { condition: { kind: "measurement", operation: "lt", value: threshold } },
      schedule: { when: [when], period: 1, periodUnit: "d", duration: days, durationUnit: "d" }
    });
    for (const row of [parsed.fhir[i], components[i]]) expect(row).toMatchObject({
      condition: [{ operation: "lt", valueQuantity: { value: threshold } }],
      doseAndRate: [{ doseQuantity: { value: dose } }],
      timing: { repeat: { when: [when], period: 1, periodUnit: "d", boundsDuration: { value: days, code: "d" } } }
    });
  }
});
