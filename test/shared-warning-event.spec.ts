import { describe, expect, it } from "vitest";
import { formatSig, fromFhir, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";
import { AdviceArgumentRole, AdviceRelation } from "../src/types";

it("retains each warning's own temporal Activity without publishing an extra fragment", () => {
  const source = "Do not clean skin after rinse with warm water and clean face after rinse with clean water then take 1 tablet daily";
  const parsed = parseSig(source, { locale: "en" });
  for (const result of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" })]) {
    const graph = result.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
    expect(graph.actions.map(a => a.args.filter(arg => arg.relation === AdviceRelation.After)
      .map(arg => arg.text))).toEqual([["rinse with warm water"], ["rinse with clean water"]]);
    expect(result.longText.match(/rinse with clean water/giu)).toHaveLength(1);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(1);
    expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
  }
});

const timed = "Take 2 tablets at 06:00 and take 2 tablets at 07:00";

it.each([
  ["en", timed + " if dizzy, avoid 2 cups of coffee.", /avoid 2 cups of coffee/gi],
  ["en", timed + " if dizzy contact your doctor.", /contact your doctor/gi],
  ["th", "รับประทาน 2 เม็ด เวลา 06:00 และรับประทาน 2 เม็ด เวลา 07:00 ถ้าเวียนหัว งดกาแฟ เวลา 07:00", /งดกาแฟ/g]
] as const)("keeps a single guarded directive off the scheduled doses (%s)", (locale, source, warning) => {
  const parsed = parseSig(source, { locale });
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const detached = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(detached).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows.some(row => row.asNeeded || row.predicate || row.conditionAllocationUnresolved)).toBe(false);
    const label = formatSig(detached, "long", { locale, realizationMode: "normalized" });
    expect(label.match(warning)).toHaveLength(1);
    expect(label).toMatch(/if dizzy|ถ้าเวียนหัว|ถ้าเวียนศีรษะ/i);
  }
});

it("keeps a quantified object of a warning separate from the medication even when the unit is registered", () => {
  const parsed = parseSig("Take 1 tablet at 06:00 and take 2 tablets at 07:00 if dizzy, avoid 2 pastilles at 07:00.", {
    locale: "en",
    unitMap: { pastilles: "tab" },
    instructionConceptMap: { pastilles: { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" } }
  });
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const detached = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(detached).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows.some(row => row.asNeeded || row.predicate || row.conditionAllocationUnresolved)).toBe(false);
    const label = formatSig(detached, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/if dizzy, avoid 2 pastilles at 07:00/gi)).toHaveLength(1);
  }
});

it("retains the indication when the warning is a separate sentence", () => {
  const parsed = parseSig(timed + " if dizzy. Avoid coffee.", { locale: "en" });
  const rows = parsed.meta.canonical.course!.stages[0].administrations;
  expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
});

it.each([
  ["en", "Take 2 tablets at 07:00. Avoid food at 07:00."],
  ["th", "รับประทาน 2 เม็ด เวลา 07:00 ถ้าเวียนหัว งดอาหาร เวลา 07:00"]
] as const)("keeps the food argument under the warning at its clock (%s)", (locale, source) => {
  const parsed = parseSig(source, { locale });
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(value));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/avoid food/i);
    expect(th).toContain("งดอาหาร");
    expect(en).not.toMatch(/with food/i);
    expect(th).not.toContain("พร้อมอาหาร");
  }
});

it("keeps an independent meal instruction alongside a timed warning", () => {
  const parsed = parseSig("Take 2 tablets at 07:00 with food. If dizzy, avoid coffee at 07:00.", { locale: "en" });
  expect(parsed.longText.match(/with food/gi)).toHaveLength(1);
  expect(parsed.longText.match(/avoid coffee/gi)).toHaveLength(1);
});
