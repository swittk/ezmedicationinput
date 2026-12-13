import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const prefix = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use";
it.each([
  [" and ", "use"],
  [" and ", "use in the morning in the evening"],
  [" and then ", "use in the morning in the evening"]
])("keeps a direct procedural Site and its indication local across %s and %s", (link, successor) => {
  const parsed = parseSig(prefix + link + "rinse the wound as needed; " + successor +
    ". Do not douche the vagina", { locale: "en" });
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations.some(a => a.asNeeded || a.syntax?.prn?.enabled)).toBe(false);
    expect(administrations.some(a => a.target?.text && /^(?:the )?wound$/i.test(a.target.text))).toBe(false);
    const actions = administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []);
    const rinse = actions.find(a => a.sourceText === "rinse the wound as needed");
    expect(rinse?.args).toMatchObject([
      { role: "site", text: "the wound" },
      { role: "manner", text: "as needed", asNeeded: true },
    ]);
    expect(actions).toContainEqual(expect.objectContaining({ sourceText: "rinse with clean water after use",
      args: expect.arrayContaining([expect.objectContaining({ role: "activity", text: "use" })]) }));
    expect(actions).toContainEqual(expect.objectContaining({ sourceText: "Do not douche the vagina" }));
  }
  expect(parsed.longText).toContain("rinse the wound as needed. Use");
  if (successor === "use") expect(parsed.longText).toContain("Use. Do not douche");
  else expect(parsed.longText).toContain("Use in the morning and in the evening. Do not douche");
});

it("does not reinterpret a clinic-defined compound Site as a separate indication", () => {
  const source = prefix + " and rinse the wound as needed; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, {
    locale: "en",
    siteCodeMap: { "wound as needed": { text: "wound as needed",
      coding: { system: "urn:clinic", code: "compound-site" } } },
  });
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const administrations = course.stages.flatMap(s => s.administrations);
    expect(administrations.some(a => a.asNeeded || a.syntax?.prn?.enabled)).toBe(false);
    expect(administrations.some(a => a.schedule?.recurrence?.anchors?.join() === "MORN,EVE")).toBe(true);
    const actions = administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []);
    expect(actions.find(a => a.sourceText === "rinse the wound as needed")?.args)
      .toMatchObject([{ role: "site", text: "the wound as needed",
        coding: { system: "urn:clinic", code: "compound-site" } }]);
  }
});
