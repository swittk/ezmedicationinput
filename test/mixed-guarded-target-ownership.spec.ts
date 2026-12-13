import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

it.each([" and ", " or ", "; ", ". "])(
  "keeps each preparation and measurement on its actual recipient across %j", separator => {
  const first = "If irritated, clean skin after rinse with warm water and if systolic blood pressure is above 140 mmHg, take 1 tablet every morning";
  const second = "if irritated, clean skin after rinse with warm water and if systolic blood pressure is above 170 mmHg, take 2 tablets every evening";
  const source = first + separator + second + ".";
  const selected = parseClauseSign(source, { locale: "en" });
  const connector = separator.trim();
  const boundary = selected?.synsem.cont.utterance?.links[0];
  expect(boundary).toMatchObject({
    kind: connector === "or" ? "alternative" : connector === "and" ? "coordination" : "independent",
    from: 0, to: 1,
    sourceRange: { start: first.length + (connector === "and" || connector === "or" ? 1 : 0),
      end: first.length + connector.length + (connector === "and" || connector === "or" ? 1 : 0) }
  });
  if (connector === ";" || connector === ".") expect(boundary?.phaseBoundary).toBe(true);
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const detached = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(detached);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(2);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], graph = row.syntax!.instructionGraph!;
      expect(row.asNeeded).not.toBe(true);
      expect(row.predicate).toMatchObject({
        kind: "measurement", name: "sbp", operation: "gt", value: i ? 170 : 140, unit: "mmHg"
      });
      expect(row.amounts?.[0].quantity).toMatchObject({ value: i + 1, unit: "tab" });
      expect(row.schedule?.recurrence?.anchors).toEqual([i ? "EVE" : "MORN"]);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["clean", "take"]);
      const prep = graph.actions[0];
      expect(prep.span.start).toBe(i ? first.length + separator.length + "if irritated, ".length : "If irritated, ".length);
      expect(prep.args).toContainEqual(expect.objectContaining({
        role: "activity", relation: "after", text: "rinse with warm water"
      }));
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { text: "irritated" } }]);
    }
    const normalized = formatSig(detached, "long", { locale: "en", realizationMode: "normalized" });
    expect(normalized.match(/clean the skin after rinse with warm water/gi)).toHaveLength(2);
    expect(normalized.match(/after rinse with warm water/gi)).toHaveLength(2);
    expect(normalized).toContain("only if SBP > 140 mmHg");
    expect(normalized).toContain("only if SBP > 170 mmHg");
  }
});
