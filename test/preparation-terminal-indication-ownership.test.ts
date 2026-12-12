import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

const prefix = "Shake well. Pour 2 mL into the palm. Rub into the scalp, then rinse the scalp once daily as needed";

describe("A postposed cadence and indication follow their selected procedure", () => {
  for (const suffix of ["", ". Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday."]) {
    it(`does not give the prior transferred amount the rinse cadence${suffix ? " before a separate measured course" : ""}`, () => {
      const source = prefix + suffix;
      const result = parseSig(source, { locale: "en" });
      const procedural = result.meta.canonical!.clauses[0];
      const actions = procedural.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "rinse"]);
      expect(actions[2].args.some(a => a.role === "time")).toBe(false);
      const [site, time, need] = actions[3].args;
      expect(site).toMatchObject({ role: "site", text: "the scalp" });
      expect(time).toMatchObject({ role: "time", text: "once daily", coding: { code: "QD" } });
      expect(need).toMatchObject({ role: "manner", text: "as needed", asNeeded: true });
      expect(source.slice(time.span!.start, need.span!.end)).toBe("once daily as needed");
      expect(result.longText).toMatch(/rub into the scalp; then rinse the scalp once daily as needed/i);
      expect(result.longText).not.toMatch(/timing requires review/i);
      expect(result.fhir[0].timing).toBeUndefined();
      if (suffix) {
        expect(result.fhir[1].timing?.repeat).toMatchObject({ dayOfWeek: ["thu"], when: ["MORN"] });
        expect(result.fhir[2].timing?.repeat).toMatchObject({ dayOfWeek: ["tue", "thu"], when: ["HS"] });
      }
    });
  }
});
