import { expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

it.each([
  ["Pour water into milk", "Pour water into milk."],
  ["Pour water into a clean cup", "Pour water into a clean cup."],
  ["Pour clean water into a glass", "Pour clean water into a glass."],
  ["Pour 2 mL into the water", "Pour 2 mL into water."],
  ["Pour 3 mL of product into a cup", "Pour 3 mL of product into a cup."],
  ["Pour blue compound 2 mL stock into the cup", "Pour blue compound 2 mL stock into the cup."]
])("keeps both transfer arguments and one measured occurrence in %s", (source, label) => {
  const parsed = parseSig(source, { locale: "en" });
  for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    expect(formatSig(view, "long", { locale: "en" })).toBe(label);
  }
});

it("keeps the locative adjective and the next command separate", () => {
  const source = "Pour 2 mL into a clean cup; then clean the wound";
  const parsed = parseSig(source, { locale: "en" });
  const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
  expect(actions.map(a => a.predicate.lemma)).toEqual(["pour", "clean"]);
  expect(actions[0].args.find(a => a.role === "destination")?.text).toBe("a clean cup");
  expect(actions[1].args.find(a => a.role === "site")?.text).toBe("the wound");
  expect(parsed.fhir[0].text).toContain("clean the wound");
});

it("does not attach the following prohibition to a destination", () => {
  const parsed = parseSig("Pour 1 mL into the cup; do not clean the wound");
  expect(parsed.longText).toContain("Do not clean the wound");
});
