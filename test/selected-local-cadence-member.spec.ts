import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Pour 2 mL into the palm and rub into the scalp, then rinse the scalp", "every 8 hours", "as needed", "Q8H"],
  ["Shake well. Pour 2 mL into the palm. Rub into the arm, then rinse the arm", "twice daily", "PRN", "BID"]
])("retains both selected local arguments before an independent dose in %s", (head, time, indication, code) => {
  const source = head + " " + time + " " + indication + ". Take 2 tablets twice daily.";
  const parsed = parseSig(source);
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = [];
    for (const stage of stages) for (const row of stage.administrations) rows.push(row);
    expect(rows).toHaveLength(2);
    const [application, oral] = rows;
    expect(application.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(application.asNeeded).toBeFalsy();
    const graph = application.syntax!.instructionGraph!;
    const rinse = graph.actions[graph.actions.length - 1];
    expect(rinse.predicate.lemma).toBe("rinse");
    const cadence = rinse.args.find(a => a.role === "time")!;
    const manner = rinse.args.find(a => a.role === "manner")!;
    expect(cadence.coding?.code).toBe(code);
    expect(source.slice(cadence.span!.start, cadence.span!.end)).toBe(time);
    expect(source.slice(manner.span!.start, manner.span!.end)).toBe(indication);
    expect(oral.asNeeded).toBeFalsy();
    expect(oral.schedule?.recurrence?.frequency).toBe(2);
    expect(oral.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
  }
});
