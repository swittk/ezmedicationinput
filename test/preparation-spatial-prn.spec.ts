import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each(["tab", "tablet"])("keeps a preparation's spatial site separate from its indication for one %s", unit => {
  const source = `dissolve 1 ${unit} under tongue prn chest pain`;
  const parsed = parseSig(source);
  const en = "Dissolve 1 tablet under the tongue as needed for chest pain.";
  expect(parsed.longText).toBe(en);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const saved = JSON.stringify(parsed);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const administration = course.stages[0].administrations[0];
    expect(administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(administration.route).toBeUndefined();
    expect(administration.siteSpatialRelation).toMatchObject({
      relationCoding: { code: "351726001" }, targetCoding: { code: "21974007" }
    });
    expect(administration.asNeeded).toBe(true);
    expect(administration.syntax?.prn?.reason?.coding?.code).toBe("29857009");
    const graph = administration.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 0, argumentIndex: 0, preparation: "amount" });
    expect(graph.actions).toMatchObject([{
      sourceText: source, predicate: { lemma: "dissolve" },
      args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }]
    }]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ละลาย 1 เม็ด ใต้ลิ้น ใช้เมื่อเจ็บหน้าอก.");
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
});

const query = { orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: "d" as const };

it.each([
  ["", "Dissolve 1 tablet under the tongue.", undefined],
  [" PRN for chest pain", "Dissolve 1 tablet under the tongue as needed for chest pain.", undefined],
  [" twice daily", "Dissolve 1 tablet twice daily under the tongue.", 2],
  [" daily for 2 days", "Dissolve 1 tablet once daily for 2 days under the tongue.", 1],
  [" after breakfast", "Dissolve 1 tablet after breakfast under the tongue.", 1],
  [" with milk", "Dissolve 1 tablet with milk under the tongue.", undefined]
] as const)("selects the spatial Site once beside a preparation%s", (tail, expected, total) => {
  const source = "Dissolve 1 tablet under the tongue" + tail;
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.route).toBeUndefined();
    expect(member.siteSpatialRelation?.targetCoding?.code).toBe("21974007");
    const graph = member.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose?.preparation).toBe("amount");
    const action = graph.actions[0];
    expect(action.args[graph.primaryOwnership!.dose!.argumentIndex]).toMatchObject({
      role: "amount", quantity: { value: 1, unit: "tab" }
    });
    for (const arg of action.args) expect(arg.text).not.toContain("tongue");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(expected);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("ใต้ลิ้น")).toHaveLength(2);
    if (total) expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(total);
    else {
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("does not discard the nominal when a condition takes the whole procedure", () => {
  const parsed = parseSig("Dissolve 1 tablet under the tongue if needed");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toBe("Dissolve 1 tablet under the tongue if needed.");
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("retains an uncovered nominal and preserves an uncoded spatial target", () => {
  const qualified = parseSig("Dissolve 1 tablet of Zorbix under tongue");
  const object = qualified.meta.canonical.clauses[0].instructionGraph?.actions[0].args[0];
  expect(object).toMatchObject({ role: "object", text: "1 tablet of Zorbix under tongue" });
  const unknown = parseSig("Dissolve 1 tablet under Zorbix");
  for (const input of [unknown.meta.canonical.course!, unknown.fhir, unknown.fhirNext]) {
    const site = importCanonicalCourse(input).stages[0].administrations[0].siteSpatialRelation;
    expect(site?.targetCoding).toBeUndefined();
    expect(site?.sourceText).toBe("under Zorbix");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
      .toLowerCase().split("zorbix")).toHaveLength(2);
  }
});

it("keeps a configured direct dose distinct from its time and any mixing vehicle on fresh wires", () => {
  const instructionActionMap = { solubilize: { code: "customprep", display: "Solubilize", i18n: { th: "ละลาย" },
    semanticClass: "prepare", procedural: true, acceptsAmount: true, definesDose: true,
    argumentParser: "mix-substance", realizer: "mix-substance" } } as const;
  for (const [tail, expected] of [
    ["under the tongue after breakfast", "Solubilize 1 tablet after breakfast under the tongue."],
    ["in 10 mL water", "Solubilize 1 tablet in 10 mL water."]
  ]) {
    const parsed = parseSig("Solubilize 1 tablet " + tail, { instructionActionMap });
    expect(parsed.longText).toBe(expected);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      expect(formatSig(JSON.parse(JSON.stringify(input)), "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(expected);
    }
  }
});
