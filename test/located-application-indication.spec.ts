import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps each linked indication on the unmeasured application that selected its own site", () => {
  const source = "Apply to below left knee before sleep and when itchy. Apply to below right elbow before sleep and when itchy.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const detached = structuredClone(view);
    const rows = importCanonicalCourse(detached).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.target?.text, r.schedule?.recurrence?.anchors, r.amounts, r.asNeeded])).toEqual([
      ["below left knee", ["HS"], undefined, true], ["below right elbow", ["HS"], undefined, true]
    ]);
    const wording = formatSig(detached, "long", { locale: "en", realizationMode: "normalized" });
    expect(wording.match(/as needed for itch below the (?:left knee|right elbow)/g)).toEqual([
      "as needed for itch below the left knee", "as needed for itch below the right elbow"
    ]);
  }
});
