import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([".", " in the evening."] as const)("retains each directly linked action when local activity timing also has shared scope (%s)", (ending) => {
  const result = parseSig(
    "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use " +
    "and apply to the wound and apply to the scalp and apply to the arm and apply to the face " +
    "and apply to the hand and apply to the back after use; use in the morning" + ending + " Do not douche the vagina",
    { locale: "en" }
  );
  const scopes = [];
  for (const payload of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(payload))).stages.flatMap(stage => stage.administrations);
    const applications = rows.filter(row => row.target?.text && /wound|scalp|arm|face|hand|back/i.test(row.target.text));
    expect(applications.map(row => row.target!.text!.toLowerCase())).toEqual(["wound", "scalp", "arm", "face", "hand", "back"]);
    expect(applications.map(row => row.choice)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    scopes.push(applications.map(row => row.schedule?.recurrence?.activityTiming?.map(timing => timing.relation) ?? []));
  }
  // The terminal qualifier can attach to the last Apply or to the entire Apply conjunction.
  // The later, separately authored Use schedule does not distinguish the two readings.
  const [canonicalScope, ...wireScopes] = scopes;
  expect([
    [[], [], [], [], [], ["after"]],
    [["after"], ["after"], ["after"], ["after"], ["after"], ["after"]]
  ]).toContainEqual(canonicalScope);
  for (const wireScope of wireScopes) expect(wireScope).toEqual(canonicalScope);
}, 15000);
