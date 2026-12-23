import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const window = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3 };

it.each(["Dilute 3 mL at 07:00 or 19:00", "เจือจาง 3 มิลลิลิตร เวลา 07:00 หรือ 19:00"])(
  "the preparation owns both alternative clock points after rendering and exchange: %s", source => {
    for (const locale of ["en", "th"] as const) {
      let text = source;
      for (let generation = 0; generation < 2; generation++) {
        const parsed = parseSig(text);
        const values = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)];
        for (const value of values) {
          const wire = JSON.parse(JSON.stringify(value));
          const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
          const frame = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.predicate.lemma === "dilute");
          expect(frame?.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 3, unit: "mL" } }));
          const argument = frame?.args.find(arg => arg.role === "time");
          expect(argument?.text).toMatch(/07:00.*19:00/);
          const edge = rows.flatMap(row => row.syntax?.instructionGraph?.connectorSpans ?? []).find(span => span.coordination === "disjunction");
          expect(edge).toBeDefined();
          expect(text.slice(edge!.start, edge!.end)).toMatch(/^(or|หรือ)$/);
          expect(argument!.span!.start).toBeLessThan(edge!.start);
          expect(argument!.span!.end).toBeGreaterThan(edge!.end);
          expect(nextDueDoses(wire, window)).toEqual([]);
        }
        text = formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" });
      }
    }
});
