import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseInstructionActions, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

describe("subordinate Action identity", () => {
  it.each([
    ["Do not swallow 1 tablet without chewing", "chew", "chewing", "without",
      "Do not swallow 1 tablet without chewing.", "ห้ามกลืน 1 เม็ดโดยไม่เคี้ยว."],
    ["Do not swallow 1 tablet without crushing", "crush", "crushing", "without",
      "Do not swallow 1 tablet without crushing.", "ห้ามกลืน 1 เม็ดโดยไม่บด."],
    ["Swallow 1 tablet after chewing", "chew", "chewing", "after",
      "Swallow 1 tablet after chewing.", "กลืน 1 เม็ดหลังเคี้ยว."],
    ["Chew 1 tablet before swallowing", "swallow", "swallowing", "before",
      "Chew 1 tablet before swallowing.", "เคี้ยว 1 เม็ดก่อนกลืน."],
    ["เคี้ยว 1 เม็ด ก่อนกลืน", "swallow", "กลืน", "before",
      "Chew 1 tablet before swallow.", "เคี้ยว 1 เม็ดก่อนกลืน."]
  ])("retains the governor, amount and exact Activity in %s", (source, normalized, text, relation, en, th) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      const head = graph!.actions[0];
      expect(head.relation).toBe(relation);
      expect(head.args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const activity = head.args.find(arg => arg.role === "activity");
      expect(activity).toMatchObject({ normalized, relation, text });
      expect(source.slice(activity!.span!.start, activity!.span!.end)).toBe(text);
      if (relation === "without") {
        expect(head.polarity).toBe("negate");
        expect(member.amounts?.[0]?.quantity).toBeUndefined();
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses an exact provider Activity alias and its own translation", () => {
    const source = "Chew 1 tablet before swallowing";
    const options = { instructionActionMap: { swallowing: { code: "taste", display: "Taste",
      i18n: { th: "ชิม" }, semanticClass: "manipulate", procedural: true, activityAliases: ["swallowing"] } } };
    for (const input of views(source, options)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Chew 1 tablet before swallowing.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("เคี้ยว 1 เม็ดก่อนชิม.");
    }
    const concept = { instructionConceptMap: { swallowing: {
      role: AdviceArgumentRole.Activity, code: "mine", display: "custom event", i18n: { th: "ของฉัน" } } } };
    for (const input of views(source, concept)) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ก่อนของฉัน");
    }
  });

  it("keeps opaque, qualified and independently measured complements distinct", () => {
    const unknown = parseInstructionActions("Chew 1 tablet before Zorbix")[0].args.find(arg => arg.role === "activity");
    expect(unknown?.text).toBe("Zorbix");
    expect(unknown?.coding).toBeUndefined();
    const actions = parseInstructionActions("Chew 1 tablet before swallowing 2 tablets");
    expect(actions.map(action => action.predicate.lemma)).toEqual(["chew", "swallow"]);
    expect(actions.map(action => action.args.find(arg => arg.role === "amount")?.quantity?.value)).toEqual([1, 2]);
    for (const input of views("Swallow 1 tablet after drinking water")) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("after drinking water");
    }
  });
});
