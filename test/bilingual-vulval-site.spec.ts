import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig } from "../src";

it.each([
  ["wash vulva", "45292006"],
  ["ล้างอวัยวะเพศหญิงภายนอก", "45292006"],
  ["ล้างบริเวณอวัยวะเพศหญิงภายนอก", "45292006"],
  ["ล้างบริเวณอวัยวะเพศภายนอก", "362207005"],
  ["wash external genitalia", "362207005"],
  ["ล้างช่องคลอด", "76784001"],
  ["ห้ามล้างเข้าไปในช่องคลอด", "76784001"]
])("keeps the exact anatomical Site on the selected Wash in %s", (source, code) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const c = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const m = c.stages.flatMap(s => s.administrations)[0];
    const a = m.syntax?.instructionGraph?.actions[0];
    expect(a?.predicate.lemma).toBe("wash");
    expect(a?.args).toMatchObject([{ role: AdviceArgumentRole.Site, coding: { system: "http://snomed.info/sct", code } }]);
    expect(m.amounts?.length ?? 0).toBe(0);
    if (code === "45292006") expect(formatSig(input, "long", { locale: "en" }).toLowerCase()).toContain("vulva");
  }
});
