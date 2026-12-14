import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseInstructionActions,
  toDosageDetails, toFhirR5Dosages, type FhirDosage } from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

function views(source: string, index: number, positioned: boolean, method?: string, sourceLocale = "en") {
  const actions = parseInstructionActions(source);
  const graph = buildInstructionGraphExtension({
    actions, sourceText: source, sourceLocale,
    primaryOwnership: { administrationActionIndex: index },
    primaryAdministrationSpan: positioned ? actions[index].span : undefined
  })!;
  const row: FhirDosage = { extension: [graph], method: method ? { text: method } : undefined };
  const details = toDosageDetails([row]);
  return [row, structuredClone(details), structuredClone(toFhirR5Dosages(details))];
}

it.each([
  ["en", "Swallow whole", "Swallow whole.", "กลืนทั้งเม็ด."],
  ["en", "Do not swallow whole", "Do not swallow whole.", "ห้ามกลืนทั้งเม็ด."],
  ["en", "Swish for 30 seconds", "Swish for 30 seconds.", "กลั้วปาก นาน 30 วินาที."],
  ["th", "กลั้วปาก 30 วินาที แล้วบ้วนทิ้ง", "Swish for 30 seconds แล้ว spit out.", "กลั้วปาก นาน 30 วินาที แล้ว บ้วนทิ้ง."]
])("renders the selected action of a graph-only %s instruction: %s", (locale, source, en, th) => {
  for (const positioned of [false, true]) for (const view of views(source, 0, positioned, undefined, locale)) {
    const row = importCanonicalCourse(view).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.primaryOwnership).toEqual({ administrationActionIndex: 0 });
    expect(row.amounts?.length ?? 0).toBe(0);
    for (const realizationMode of ["normalized", "roundtrip"] as const) {
      expect(formatSig(view, "long", { locale: "en", realizationMode })).toBe(en);
      expect(formatSig(view, "long", { locale: "th", realizationMode })).toBe(th);
    }
  }
});

it.each([false, true])("keeps procedural volume and duration with a separate method present: %s", supplied => {
  const source = "Swish 10 mL for 30 seconds, then spit";
  for (const view of views(source, 0, false, supplied ? "Swish" : undefined)) {
    const row = importCanonicalCourse(view).stages[0].administrations[0];
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.syntax?.instructionGraph?.actions[0].args[0].quantity).toMatchObject({ value: 10, unit: "mL" });
    const separator = supplied ? ". " : ", then ";
    for (const realizationMode of ["normalized", "roundtrip"] as const) {
      const finish = supplied ? "Spit" : "spit";
      expect(formatSig(view, "long", { locale: "en", realizationMode })).toBe(
        "Swish 10 mL for 30 seconds" + separator + finish + (realizationMode === "normalized" ? " out." : "."));
      expect(formatSig(view, "long", { locale: "th", realizationMode })).toBe(
        "กลั้วปาก 10 มิลลิลิตร นาน 30 วินาที" + separator + "บ้วนทิ้ง.");
    }
  }
});

it("retains the middle action of a graph-only procedure in order", () => {
  const source = "Shake well; Swish for 30 seconds; spit out";
  for (const view of views(source, 1, true)) {
    expect(formatSig(view, "long", { locale: "en", realizationMode: "roundtrip" }))
      .toBe("Shake well. Swish for 30 seconds; spit out.");
    expect(formatSig(view, "long", { locale: "th", realizationMode: "roundtrip" }))
      .toBe("เขย่าให้ทั่ว. กลั้วปาก นาน 30 วินาที; บ้วนทิ้ง.");
  }
});
