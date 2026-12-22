import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const preparation = "Shake bottle before use; pour 3 mL into the palm; mix with water; then rinse with clean water after use ";

it.each([
  { locale: "en", link: "then", site: "the scalp", indication: "as needed", use: "use in the morning", anchors: ["MORN"] },
  { locale: "th", link: "and", site: "แผล", indication: "as needed", use: "use in the evening", anchors: ["EVE"] },
  { locale: "th", link: "and then", site: "หนังศีรษะ", indication: "PRN", use: "use", anchors: undefined },
  { locale: "en", link: "and", site: "the wound", indication: "", use: "use in the morning", anchors: ["MORN"] }
] as const)("keeps $site $indication local before $use", ({ locale, link, site, indication, use, anchors }) => {
  const procedure = ["rinse", site, indication].filter(Boolean).join(" ");
  const source = preparation + link + " " + procedure + "; " + use + ".";
  const parsed = parseSig(source, { locale });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.asNeeded || row.syntax?.prn?.enabled).toBeFalsy();
    expect(row.target).toBeUndefined();
    expect(row.schedule?.recurrence?.anchors).toEqual(anchors);
    expect(row.amounts).toMatchObject([{ quantity: { value: 3, unit: "mL" } }]);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose?.actionIndex).toBe(1);
    const rinses = graph.actions.filter(action => action.predicate.lemma === "rinse");
    expect(rinses).toHaveLength(2);
    expect(rinses[0].args.some(arg => arg.role === "activity" && arg.relation === "after")).toBe(true);
    expect(rinses[0].args.some(arg => arg.role === "manner")).toBe(false);
    expect(rinses[1].sourceText).toBe(procedure);
    expect(rinses[1].args[0]).toMatchObject({ role: "site", text: site });
    const manners = rinses[1].args.filter(arg => arg.role === "manner");
    expect(manners.map(arg => arg.text)).toEqual(indication ? [indication] : []);
    if (indication) {
      expect(manners[0].asNeeded).toBe(true);
      expect(source.slice(manners[0].span!.start, manners[0].span!.end)).toBe(indication);
    }
  }
});
