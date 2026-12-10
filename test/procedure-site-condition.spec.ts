import { expect, it, vi } from "vitest";
import { parseSig } from "../src/index";
import { tokenize } from "../src/parser";
import * as chart from "../src/hpsg/chart";

it.each([
  "Clean external intimate area before shake bottle then take 1 tablet daily",
  "Clean external intimate area before rinse with clean water then take 1 tablet daily",
  "Clean external intimate area before rinse with clean water before shake bottle then take 1 tablet daily"
])("keeps the procedure's selected Site local in every complete reading of %s", source => {
  const probe = vi.spyOn(chart, "parseHpsgChart");
  try {
    const result = parseSig(source, { locale: "en" });
    const limit = tokenize(source, { locale: "en" }).length;
    const roots = probe.mock.results.flatMap(r => r.type === "return"
      ? r.value.signs.filter(s => s.span.start === 0 && s.span.end === limit) : []);
    expect(roots.length).toBeGreaterThan(0);
    for (const { synsem } of roots) {
      const action = synsem.valence.instructionActions?.find(a => a.predicate.lemma === "clean");
      const site = action?.args.find(a => a.role === "site");
      expect(site?.span && source.slice(site.span.start, site.span.end)).toBe("external intimate area");
      expect(synsem.valence.site).toBeUndefined();
    }
    expect(result.fhir[0].site).toBeUndefined();
    expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
  } finally {
    probe.mockRestore();
  }
});
