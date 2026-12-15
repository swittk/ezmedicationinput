
import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["daily", "every day", "orally"])(
  "keeps the bound tablet and its %s qualifier beside unresolved follow-up text",
  qualifier => {
    const source = "Take 1 tablet " + qualifier + "; call the clinic if vomiting.";
    const result = parseSig(source);
    expect(result.meta.leftoverText ?? result.meta.canonical.clauses.map(c => c.rawText).join(" "))
      .toMatch(/call the clinic if vomiting/i);
    for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const administration = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages[0].administrations[0];
      expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      if (qualifier !== "orally")
        expect(administration.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
    if (qualifier === "orally")
      expect(result.fhir[0].route?.coding?.some(c => c.code === "26643006")).toBe(true);
  }
);
