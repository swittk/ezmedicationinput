import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const before = "Shake bottle before use; pour 3 mL into the palm; mix with water; then rinse with clean water after use and ";

function applications(text: string, options: ParseOptions) {
  const parsed = parseSig(before + "apply to " + text + "; use in the morning.", options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings).toEqual([]);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)].map(value => {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.amounts).toMatchObject([{ quantity: { value: 3, unit: "mL" } }]);
    expect(row.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 1 }, administrationActionIndex: 4 });
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "mix", "rinse", "apply"]);
    expect(graph.actions[3].args.some(arg => arg.role === "activity" && arg.relation === "after")).toBe(true);
    expect(graph.actions[4].args).toHaveLength(1);
    return { row, site: graph.actions[4].args[0] };
  });
}

it.each([
  { locale: "en", siteText: "the scalp", qualifier: " as needed", target: "scalp" },
  { locale: "th", siteText: "แผล", qualifier: " PRN", target: "wound" },
  { locale: "th", siteText: "หนังศีรษะ", qualifier: " PRN", target: "scalp" },
  { locale: "en", siteText: "the wound", qualifier: "", target: "wound" }
] as const)("preserves the selected application of $siteText$qualifier", ({ locale, siteText, qualifier, target }) => {
  for (const { row, site } of applications(siteText + qualifier, { locale })) {
    expect(row.target?.text).toBe(target);
    expect(site).toMatchObject({ role: "site", text: siteText });
    expect(!!row.asNeeded).toBe(!!qualifier);
  }
});

it.each(["instruction", "body"])("keeps a whole %s vocabulary Site separate from PRN", kind => {
  const text = "scalp as needed";
  const options: ParseOptions = kind === "body"
    ? { siteCodeMap: { [text]: { text, coding: { system: "urn:clinic", code: "region" } } } }
    : { instructionConceptMap: { [text]: { role: "site", code: "region", display: "Local region" } } };
  for (const { row, site } of applications("the " + text, options)) {
    expect(row.asNeeded || row.syntax?.prn?.enabled).toBeFalsy();
    expect(site).toMatchObject({ role: "site", text: "the " + text, coding: { code: "region" } });
  }
});
