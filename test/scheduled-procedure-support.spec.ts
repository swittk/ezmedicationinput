import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["Shampoo with the medication then leave for 5 minutes then rinse thoroughly. Use twice weekly", "en", "manner"],
  ["สระผมด้วยยา ทิ้งไว้ 5 นาที แล้วล้างออกให้สะอาด ใช้สัปดาห์ละ 2 ครั้ง", "th", "result"]
] as const)("keeps the leave time with its procedure and the twice-weekly cadence with the shampoo in %s", (source, locale, role) => {
  const parsed = parseSig(source, { locale });
  const clock = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.method?.text).toBe("Shampoo");
    expect(row.route?.text).toBe("topical");
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "wk" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const actions = row.syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(f => f.predicate.lemma)).toEqual(["shampoo", "leave", "rinse", "use"]);
    expect(actions[1].args).toMatchObject([{ role: "duration", quantity: { value: 5, unit: "min" } }]);
    expect(actions[2].args[0].role).toBe(role);
    expect(nextDueDoses(input, clock).map(value => value.slice(0, 10))).toEqual(["2026-12-01", "2026-12-04", "2026-12-08"]);
  }
});
