import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["en", "If SBP < 90, take 1 tablet every morning for 7 days or until symptoms improve", "or until symptoms improve", "symptoms improve"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วันหรือจนกว่าจะดีขึ้น", "หรือจนกว่าจะดีขึ้น", "จะดีขึ้น"]
])("displays an alternative stopping criterion once without editing the %s command", (locale, text, end, result) => {
  const parsed = parseSig(text, { locale });
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const before = JSON.stringify(input);
    const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
    expect(label).toContain(end);
    expect(label.split(result)).toHaveLength(2);
    expect(JSON.stringify(input)).toEqual(before);

    const model = importCanonicalCourse(input);
    const row = model.stages[0].administrations[0];
    const graph = row.syntax!.instructionGraph!;
    const binding = graph.primaryOwnership!.dose!;
    expect(graph.actions[binding.actionIndex].args[binding.argumentIndex]).toMatchObject({
      role: "amount", quantity: { value: 1, unit: "tab" }
    });
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "result", text: result }));
    const again = formatSig(model, "long", { locale, realizationMode: "normalized" });
    expect(again).toContain(end);
    expect(again.split(result)).toHaveLength(2);
    expect(JSON.stringify(input)).toEqual(before);
  }
});
