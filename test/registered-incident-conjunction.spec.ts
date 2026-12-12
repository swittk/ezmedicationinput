import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([[".", false], [" in the evening.", true]] as const)("retains each directly linked action when local activity timing also has shared scope (%s)", (ending, shared) => {
  const result = parseSig(
    "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use " +
    "and apply to the wound and apply to the scalp and apply to the arm and apply to the face " +
    "and apply to the hand and apply to the back after use; use in the morning" + ending + " Do not douche the vagina",
    { locale: "en" }
  );
  for (const payload of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(payload))).stages.flatMap(stage => stage.administrations);
    const applications = rows.filter(row => row.target?.text && /wound|scalp|arm|face|hand|back/i.test(row.target.text));
    expect(applications.map(row => row.target!.text!.toLowerCase())).toEqual(["wound", "scalp", "arm", "face", "hand", "back"]);
    expect(applications.map(row => row.choice)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(applications.map(row => row.schedule?.recurrence?.activityTiming?.[0]?.relation)).toEqual(
      [shared ? "after" : undefined, shared ? "after" : undefined, shared ? "after" : undefined,
        shared ? "after" : undefined, shared ? "after" : undefined, "after"]
    );
  }
}, 15000);
