import { expect, it } from "vitest";
import { formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages } from "../src";

function parseThai(source: string) {
  const parsed = parseSig(source, { locale: "th" });
  return { parsed, views: [parsed.meta.canonical.course!,
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)] };
}

it.each([
  ["ถ้าระคายเคือง ให้ล้างด้วยน้ำสะอาด", "ถ้าระคายเคือง", "น้ำสะอาด", "If irritation, rinse with clean water."],
  ["ถ้าระคายเคืองให้ล้างด้วยน้ำสะอาด", "ถ้าระคายเคือง", "น้ำสะอาด", "If irritation, rinse with clean water."],
  ["ถ้าแสบตา ให้ ล้างด้วยน้ำอุ่น", "ถ้าแสบตา", "น้ำอุ่น", "If แสบตา, rinse with warm water."],
  ["ถ้า SBP < 90 ให้ล้างด้วยน้ำสะอาด", "ถ้า SBP < 90", "น้ำสะอาด", "If SBP < 90, rinse with clean water."],
  ["หากมีไข้ ให้ล้างด้วยน้ำสะอาด", "หากมีไข้", "น้ำสะอาด", "If fever, rinse with clean water."]
])("retains the selected condition and the substance in %s", (source, condition, substance, english) => {
  const { parsed, views } = parseThai(source);
  expect(parsed.longText).toContain(condition);
  const authoredConnectorSpace = source === "ถ้าแสบตา ให้ ล้างด้วยน้ำอุ่น";
  if (authoredConnectorSpace) views.push(structuredClone(toFhirR5Dosages(structuredClone(parsed.fhirNext))));
  for (const [index, view] of views.entries()) {
    const before = JSON.stringify(view);
    const member = importCanonicalCourse(view).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    expect(member.asNeeded).not.toBe(true);
    const thai = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(thai.split(condition)).toHaveLength(2);
    expect(thai.split(substance)).toHaveLength(2);
    expect(thai.indexOf(condition)).toBeLessThan(thai.indexOf("ล้าง"));
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
    // Native and R5 retain the original instruction. R6 rebuilds
    // this standalone procedure from its instruction details.
    const roundtrip = formatSig(view, "long", { locale: "th", realizationMode: "roundtrip" });
    if (index === 2 && authoredConnectorSpace) {
      expect([thai, "ถ้าแสบตาให้ ล้างด้วยน้ำอุ่น."]).toContain(roundtrip);
    } else {
      expect(roundtrip).toBe(index === 2 ? thai : source);
    }
    if (authoredConnectorSpace) {
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{
        predicate: { lemma: "rinse" },
        args: [{ role: "substance", normalized: "warm water", coding: { code: "11713004" } }]
      }]);
      expect(graph?.relations).toMatchObject([{
        kind: "if", toActionIndex: 0, condition: { text: "แสบตา" }
      }]);
      expect(member.amounts ?? []).toEqual([]);
      expect(nextDueDosesDetailed(view, {
        orderedAt: new Date("2027-01-04T00:00:00Z"),
        from: new Date("2027-01-04T00:00:00Z"), timeZone: "UTC", limit: 2
      })).toEqual([]);
    }
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("retains the postposed condition and an explicit choice beside a selected connector", () => {
  for (const view of parseThai("ล้างด้วยน้ำสะอาดถ้าระคายเคือง").views) {
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Rinse with clean water if irritation.");
  }
  for (const view of parseThai("ถ้าระคายเคือง ให้ล้างด้วยน้ำสะอาด หรือโทรหาแพทย์").views) {
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("If irritation, rinse with clean water or call doctor.");
  }
});

it("lets a selected action provider supply the verb without consuming its external condition", () => {
  const th = getInstructionActionLocaleAdapter("th");
  try {
    registerInstructionActionLocaleAdapter({ ...th, render(realizer, input) {
      if (input.frame.predicate.lemma === "rinse") return "ชำระด้วยน้ำสะอาด";
      return th.render(realizer, input);
    } });
    const { parsed, views } = parseThai("ถ้าระคายเคือง ให้ล้างด้วยน้ำสะอาด");
    expect(parsed.longText).toBe("ถ้าระคายเคืองให้ชำระด้วยน้ำสะอาด.");
    // Independent imported labels keep their own localized wording.
    for (const [index, view] of views.entries()) {
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(index === 0 ? "ถ้าระคายเคืองให้ชำระด้วยน้ำสะอาด." : "ถ้าระคายเคือง ให้ล้างด้วยน้ำสะอาด.");
    }
  } finally { registerInstructionActionLocaleAdapter(th); }
});
