import { expect, it } from "vitest";
import { formatSig, parseSig, RouteCode } from "../src";

it("leaves the full stop between the inhalation route and the breath hold", () => {
  const parsed = parseSig("Inhale 2 puffs via inhalation. Hold your breath for 5 seconds.", { locale: "en" });
  const clause = parsed.meta.canonical.clauses[0];
  expect(clause.route?.code).toBe("447694001");
  expect(clause.evidence?.filter(e => e.rule === "hpsg.lex.route").flatMap(e => e.spans?.map(s => s.text) ?? []))
    .toEqual(["via inhalation"]);
  expect(clause.instructionGraph?.relations).toMatchObject([
    { kind: "then", administrationSource: true, toActionIndex: 0, implicit: true, text: "." }
  ]);
});

it("keeps the final period only when selected by the supplied route alias", () => {
  for (const alias of ["clinic line.", "clinic line"]) {
    const parsed = parseSig("Inject 1 mL via clinic line. Wash hands.", {
      locale: "en", routeMap: { [alias]: RouteCode["Intravenous route"] }
    });
    expect(parsed.meta.canonical.clauses.flatMap(c =>
      c.evidence?.filter(e => e.rule === "hpsg.lex.route").flatMap(e => e.spans?.map(s => s.text) ?? []) ?? []
    )).toEqual(["via " + alias]);
    expect(parsed.fhir[0].route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
    expect(parsed.longText).toContain("Wash hands");
  }
});

it("retains an explicit IV route on both sides of a comma-delimited rate", () => {
  for (const source of ["Infuse via IV, 100 mL/hr.", "Infuse 100 mL/hr, IV."]) {
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.fhir[0].route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
    expect(parsed.fhir[0].doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, code: "mL/h" });
  }
});

it("keeps the measured priming action before first use without a material introducer", () => {
  const parsed = parseSig("เตรียมยาพ่นจมูก 6 พ่นก่อนการใช้ครั้งแรก", { locale: "th" });
  const frame = parsed.meta.canonical.clauses[0].instructionGraph?.actions[0];
  expect(frame?.predicate.lemma).toBe("prime");
  expect(frame?.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 6, unit: "spray" } }));
  expect(frame?.args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Prime nasal spray with 6 sprays before first use");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เตรียมยาพ่นจมูก 6 พ่นก่อนการใช้ครั้งแรก");
  }
});
