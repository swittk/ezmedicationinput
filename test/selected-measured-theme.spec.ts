import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, toDosageDetails, toFhirR5Dosages } from "../src";

it("keeps the preparation material and its independent warning once beside an edited Theme", () => {
  const parsed = parseSig("Dissolve 1 tablet of ticlopidine in 1 tablet saline. Do not swallow.");
  const row = structuredClone(parsed.fhir[0]);
  row.doseAndRate![0].doseQuantity!.value = 2;
  const r6 = toDosageDetails([row]);
  for (const input of [[row], r6, toFhirR5Dosages(r6)]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const graph = member.syntax!.instructionGraph!, binding = graph.primaryOwnership!.dose!;
    const action = graph.actions[binding.actionIndex];
    expect(action.args[binding.argumentIndex].role).toBe(AdviceArgumentRole.Amount);
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Material)?.quantity).toMatchObject({ value: 1, unit: "tab" });
    for (const realizationMode of ["normalized", "roundtrip"] as const) {
      const en = formatSig(input, "long", { locale: "en", realizationMode });
      const th = formatSig(input, "long", { locale: "th", realizationMode });
      expect(en).toBe("Dissolve 2 tablets of ticlopidine in 1 tablet saline. Do not swallow.");
      expect(th).toBe("ละลายticlopidine 2 เม็ดในsaline 1 เม็ด. ห้ามกลืน.");
    }
  }
});

it("keeps independent wording supplied beside a measured preparation", () => {
  const row = parseSig("Dissolve 1 tablet of Zorbix in 120 mL water").fhir[0];
  expect(row.additionalInstruction ?? []).toHaveLength(0);
  row.additionalInstruction = [{ text: "Use the green cup supplied with Zorbix." }];
  for (const input of [row, toDosageDetails([row])]) {
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/120 mL/gu)).toHaveLength(1);
    expect(label).toContain("green cup supplied with Zorbix");
  }
});
