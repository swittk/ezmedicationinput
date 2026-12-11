import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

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
