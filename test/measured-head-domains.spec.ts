import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["Instill one drop inside left lower eyelid morning and evening", 1, "drop", ["MORN", "EVE"]],
  ["Swish and swallow 5 mL four times daily after meals and at bedtime", 5, "mL", ["PC", "HS"]]
] as const)("keeps the selected measured head and its independently stated adjuncts in %s",
  (source, value, unit, anchors) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value, unit });
      expect(member.schedule?.recurrence?.anchors).toEqual(anchors);
      if (unit === "drop") {
        expect(member.method?.text).toBe("Instill");
        expect(member.target?.text).toContain("left lower eyelid");
      } else {
        expect(member.method?.text).toBe("Swallow");
        expect(member.schedule?.recurrence?.frequency).toBe(4);
        expect(member.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["swish", "swallow"]);
      }
    }
  });
