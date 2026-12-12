import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, RouteCode } from "../src";

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("Procedure Method licensed by its own explicit Route and Site", () => {
  it("keeps the initial treatment while a later rinse owns its manner", () => {
    for (const [source, method, site, actions] of [
      ["Shampoo scalp topically. Rinse thoroughly.", "Shampoo", "scalp", ["shampoo", "rinse"]],
      ["Rinse hands topically. Lather and rinse thoroughly.", "Rinse", "hands", ["rinse", "lather", "rinse"]]
    ] as const) {
      for (const input of views(parseSig(source))) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const [member] = members;
        expect(member.method?.text).toBe(method);
        expect(member.route?.coding?.[0].code).toBe(RouteCode["Topical route"]);
        expect(member.target?.text).toBe(site);
        const graph = member.syntax!.instructionGraph!;
        expect(graph.primaryOwnership?.administrationActionIndex).toBe(0);
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(actions);
        expect(graph.actions[actions.length - 1].args[0]).toMatchObject({
          role: "manner", conceptId: "thoroughly"
        });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .not.toMatch(/\bapply\b/i);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .not.toMatch(/^ทา/);
      }
    }
  });

  it("preserves an explicit alternative between primary and follow-up actions", () => {
    const parsed = parseSig("Shampoo scalp topically or rinse thoroughly.");
    for (const input of views(parsed)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Shampoo the scalp or rinse thoroughly.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("หรือ");
    }
  });

  it("keeps the second administration when its own measured amount is selected", () => {
    for (const [source, method, value] of [
      ["Shampoo scalp topically. Rinse 5 mL twice daily.", "Rinse", 5],
      ["Shampoo scalp topically. Apply 1 g to the scalp twice daily.", "Apply", 1]
    ] as const) {
      for (const input of views(parseSig(source))) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.method?.text)).toEqual(["Shampoo", method]);
        expect(members[0].target?.text).toBe("scalp");
        expect(members[1].amounts?.[0].quantity?.value).toBe(value);
      }
    }
  });

  it("retains a registered alias and its coding without promoting a negative directive", () => {
    const options = { instructionActionMap: { conditioner: {
      code: "conditioner", display: "Condition", semanticClass: "cleanse", procedural: true,
      aliases: ["condition", "soften"], primaryAdministrationHead: true,
      argumentParser: "site-relation" as const, realizer: "site-relation" as const,
      verbRouteHint: RouteCode["Topical route"],
      administrationMethod: { system: "urn:local:care", code: "cnd", display: "Condition" },
      i18n: { th: "นวด" }
    } } };
    for (const input of views(parseSig("Soften scalp topically then rinse thoroughly.", options))) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.method?.coding?.[0]).toMatchObject({ system: "urn:local:care", code: "cnd" });
      expect(member.target?.text).toBe("scalp");
    }
    for (const input of views(parseSig("Do not condition scalp topically. Rinse thoroughly.", options))) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.method).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "conditioner" }, polarity: "negate"
      });
    }
  });
});
