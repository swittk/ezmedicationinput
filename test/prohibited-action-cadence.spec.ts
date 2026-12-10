import { expect, it } from "vitest";
import { fromFhir, nextDueDosesDetailed, parseSig } from "../src/index";

const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };

it.each(["Do not shake", "Do not chew", "Do not drive", "Do not rinse"])(
  "does not turn the timing of %s into an administration", warning => {
    const result = parseSig(warning + " twice daily", { locale: "en" });
    for (const parsed of [result, fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "en" })]) {
      const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
      expect(frame.polarity).toBe("negate");
      expect(frame.args.find(v => v.role === "time")?.text).toBe("twice daily");
      expect(parsed.longText).toContain("twice daily");
      for (const course of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
        expect(nextDueDosesDetailed(course, query)).toEqual([]);
    }
  });

it.each(["then", "and"])("keeps a separately measured administration after %s", marker => {
  const result = parseSig("Do not shake twice daily " + marker + " take 1 tablet once weekly", { locale: "en" });
  for (const parsed of [result, fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "en" })]) {
    for (const course of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const due = nextDueDosesDetailed(course, query);
      expect(due.map(v => v.administration.amounts?.[0].quantity?.value)).toEqual([1, 1, 1]);
      expect(Date.parse(due[1].time) - Date.parse(due[0].time)).toBe(7 * 86400000);
    }
  }
});
