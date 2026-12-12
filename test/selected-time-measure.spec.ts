import { expect, it } from "vitest";
import { calculateTotalUnits, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses,
  parseSig, registerInstructionActionLocaleAdapter } from "../src";

it.each([false, true])("keeps the seven nights on the selected bedtime administration (forwarding %s)", forwarding => {
  const saved = getInstructionActionLocaleAdapter("th");
  if (forwarding) registerInstructionActionLocaleAdapter({ ...saved, render(...args) { return saved.render(...args); } });
  try {
    const parsed = parseSig("สอดยา 1 เม็ด ทางช่องคลอด ก่อนนอน 7 คืน", { locale: "th" });
    expect(parsed.fhir.map(row => row.site?.text)).toEqual(["vagina"]);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: 10, eventClock: { HS: "21:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].method?.text).toBe("Insert");
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["HS"], courseLength: { value: 7 } });
      expect(nextDueDoses(input, query)).toEqual(Array.from({ length: 7 }, (_, i) =>
        `2026-12-0${i + 1}T21:00:00+00:00`));
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  } finally {
    if (forwarding) registerInstructionActionLocaleAdapter(saved);
  }
});
