import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([["and", "conjunction"], ["or", "disjunction"]] as const)(
  "keeps separate authored Site occurrences through a long signed %s",
  (marker, coordination) => {
    const descriptions = [
      ["rub the eye", "rub", "site", "the eye", "81745001"],
      ["touch the applicator", "touch", "object", "the applicator", "408101000"],
      ["rinse with water", "rinse", "substance", "water", "11713004"],
      ["wash the face", "wash", "site", "the face", "89545001"]
    ] as const;
    for (const n of [8, 16, 32]) {
      const wording: string[] = [];
      for (let at = 0; at < n; at++) wording.push(descriptions[at % descriptions.length][0]);
      const source = "Do not " + wording.join(" " + marker + " ") + ".";
      const value = parseSig(source, { locale: "en" });
      expect(value.meta.leftoverText).toBeUndefined();
      for (const input of [value.meta.canonical.course!, value.fhir, value.fhirNext, toFhirR5Dosages(value.fhir, value.course)]) {
        const wire = JSON.parse(JSON.stringify(input));
        const course = importCanonicalCourse(wire);
        expect(course.instruction).toBe(source);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const graph = members[0].syntax!.instructionGraph!;
        expect(graph.coverage?.complete).toBe(true);
        expect(graph.actions).toHaveLength(n);
        expect(graph.connectorSpans).toHaveLength(n - 1);
        for (let i = 0; i < n; i++) {
          const [text, lemma, role, argument, coding] = descriptions[i % descriptions.length];
          const action = graph.actions[i];
          expect([action.predicate.lemma, action.polarity]).toEqual([lemma, "negate"]);
          expect(source.slice(action.span.start, action.span.end)).toBe(i === 0 ? "Do not " + text : text);
          expect(action.args.map(arg => [arg.role, arg.text, arg.coding?.code])).toContainEqual([role, argument, coding]);
          if (i) expect(graph.connectorSpans?.[i - 1]).toMatchObject({
            coordination, actionEndpoints: { leftActionIndex: i - 1, rightActionIndex: i }
          });
        }
        expect(nextDueDoses(wire, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2 })).toEqual([]);
      }
    }
  }, 20_000
);
