import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse
} from "../src/index";

describe("current Destination Site translations", () => {
  it.each(["native", "R5", "R6"] as const)(
    "uses a current translation without changing the retained Destination in %s", view => {
      const parsed = parseSig("pour product into the palm 2 mL");
      const english = formatSig(parsed.meta.canonical.course!, "long", {
        locale: "en", realizationMode: "normalized"
      });
      const row = structuredClone(parsed.fhir[0]);
      const current = "ตำแหน่งฉบับปัจจุบัน";
      row.site!._text = { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
          { url: "lang", valueCode: "th" }, { url: "content", valueString: current }
        ]
      }] };
      const native = importCanonicalCourse(row);
      const input = view === "native" ? native : view === "R5" ? [row]
        : projectCanonicalCourse(native).fhirNext;
      const before = structuredClone(input);
      const sourceDestination = structuredClone(native.stages[0].administrations[0]
        .syntax!.instructionGraph!.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Destination));
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split(current).length - 1, th).toBe(1);
      expect(th).not.toContain("ฝ่ามือ");
      expect(th).not.toContain("palm");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
      const retained = importCanonicalCourse(input).stages[0].administrations[0]
        .syntax!.instructionGraph!.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Destination);
      expect(retained).toStrictEqual(sourceDestination);
      expect(input).toStrictEqual(before);
    }
  );
});
