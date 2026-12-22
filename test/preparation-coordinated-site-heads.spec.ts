import { expect, it } from "vitest";
import { AdvicePolarity, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const prefix = "Shake bottle before use; pour 3 mL into the palm; mix with water; then rinse with clean water after use and ";
const support = "; use in the morning in the evening. Do not douche the vagina";

function views(text: string, locale: "th" | "en") {
  const parsed = parseSig(text, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings).toEqual([]);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(view => importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations));
}

it.each([
  { locale: "en", text: "apply to the wound or apply to the scalp after use", relations: ["after", "after"] },
  { locale: "th", text: "ทาที่แผล หรือทาที่หนังศีรษะหลังใช้", relations: ["after", "after"] },
  { locale: "en", text: "apply to the wound after use or apply to the scalp before use", relations: ["after", "before"] }
] as const)("keeps the preparation and daily use outside $text", ({ locale, text, relations }) => {
  for (const rows of views(prefix + text + support, locale)) {
    expect(rows.map(row => row.target?.text)).toEqual([undefined, "wound", "scalp", undefined]);
    expect(rows.map(row => row.amounts?.length ?? 0)).toEqual([1, 0, 0, 0]);
    expect(rows[0].amounts![0].quantity).toMatchObject({ value: 3, unit: "mL" });
    const preparation = rows[0].syntax!.instructionGraph!;
    expect(preparation.actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "mix", "rinse"]);
    expect(preparation.primaryOwnership?.dose?.actionIndex).toBe(1);
    expect(rows.map(row => !!row.choice)).toEqual([false, true, true, false]);
    expect(rows[1].choice!.groupId).toBe(rows[2].choice!.groupId);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
      .toEqual([undefined, [relations[0]], [relations[1]], undefined]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([undefined, undefined, undefined, ["MORN", "EVE"]]);
    expect(rows[3].syntax!.instructionGraph!.actions)
      .toMatchObject([{ predicate: { lemma: "douche" }, polarity: AdvicePolarity.Negate }]);
  }
});

it("distinguishes two procedures from two targets of one procedure", () => {
  for (const repeated of [true, false]) {
    const target = repeated ? "wash the face or wash the hands" : "wash the face or hands";
    for (const rows of views(prefix + target + " after use" + support, "en")) {
      expect(rows).toHaveLength(1);
      const graph = rows[0].syntax!.instructionGraph!;
      const edges = graph.connectorSpans!.filter(edge => edge.actionEndpoints);
      const washes = graph.actions.filter(action => action.predicate.lemma === "wash");
      expect(washes.map(action => action.args[0].text)).toEqual(repeated ? ["the face", "the hands"] : ["the face or hands"]);
      expect(washes.map(action => action.args.some(arg => arg.role === "activity"))).toEqual(repeated ? [false, true] : [true]);
      expect(edges.map(edge => [edge.coordination, edge.actionEndpoints!.leftActionIndex, edge.actionEndpoints!.rightActionIndex]))
        .toEqual(repeated ? [["conjunction", 3, 4], ["disjunction", 4, 5]] : [["conjunction", 3, 4]]);
      expect(graph.primaryOwnership?.dose?.actionIndex).toBe(1);
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    }
  }
});
