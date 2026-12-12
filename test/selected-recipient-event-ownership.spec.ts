import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["and", "or"])("keeps both selected event qualifiers on their own coded sites across %s", (connector) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and apply to the wound after use " +
    connector + " apply to the scalp before use; use in the morning. Do not douche the vagina";
  const coding = (value: string) => ({ code: "target-" + value, display: value, system: "urn:ezmed:scope-fixture" });
  const sig = parseSig(source, { locale: "en", siteCodeMap: {
    wound: { coding: coding("wound"), text: "wound" },
    scalp: { coding: coding("scalp"), text: "scalp" }
  } });
  for (const encoded of [sig.meta.canonical.course, sig.fhir, sig.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(encoded)));
    const members = course.stages.flatMap(stage => stage.administrations);
    const receivers = members.filter(row => row.method?.text === "Apply");
    expect(receivers).toHaveLength(2);
    expect(receivers.map(row => [row.target?.coding?.[0]?.code,
      row.schedule?.recurrence?.activityTiming?.map(event => [event.relation, event.activity.text])])).toEqual([
        ["target-wound", [["after", "use"]]], ["target-scalp", [["before", "use"]]]
      ]);
    if (connector === "or") {
      expect(members).toHaveLength(4);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
      expect(members[0].target).toBeUndefined();
      expect(members[0].patientInstruction ?? "").not.toMatch(/apply to/i);
      expect(members[3].choice).toBeUndefined();
      expect(members[3].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      expect(receivers[0].choice?.groupId).toBe(receivers[1].choice?.groupId);
      expect(receivers[0].choice?.branchId).toBeDefined();
      expect(receivers[0].choice?.branchId).not.toBe(receivers[1].choice?.branchId);
    }
  }
}, 60000);
