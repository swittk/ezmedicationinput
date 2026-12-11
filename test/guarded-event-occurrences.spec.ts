import { expect, it, vi } from "vitest";
import { parseSig } from "../src/index";
import { tokenize } from "../src/parser";
import * as chart from "../src/hpsg/chart";
import { selectedActionOccurrences, selectedLocalEventInstruction } from "../src/hpsg/action-binding";

it.each([
  { source: "ถ้าผิวแดง ล้างมือ หลังเขย่าขวดก่อนใช้", locale: "th", local: false, linked: false },
  { source: "If irritated, wash hands after rinse with warm water.", locale: "en", local: true, linked: false },
  { source: "If irritated, wash hands and clean skin after rinse before use.", locale: "en", local: false, linked: true }
] as const)("keeps actual guarded Event owners in every full-span reading of $source", ({ source, locale, local, linked }) => {
  const probe = vi.spyOn(chart, "parseHpsgChart");
  try {
    parseSig(source, { locale });
    const limit = tokenize(source, { locale }).length;
    const roots = probe.mock.results.flatMap(r => r.type === "return"
      ? r.value.signs.filter(s => s.span.start === 0 && s.span.end === limit) : []);
    let sites = 0, directives = 0, links = 0, localOwners = 0;
    let staleSite = 0, staleDirective = 0, staleLink = 0;
    for (const { synsem } of roots) {
      const v = synsem.valence, actions = v.instructionActions ?? [];
      for (const directive of v.instructionDirectives ?? []) {
        directives++;
        if (actions.indexOf(directive.frame) < 0) staleDirective++;
      }
      for (const link of v.instructionCoordinations ?? []) {
        links++;
        if (actions.indexOf(link.left) < 0 || actions.indexOf(link.right) < 0) staleLink++;
      }
      for (const scope of synsem.cont.scopedAdministrations ?? []) {
        for (const event of synsem.cont.eventSelections ?? []) {
          const row = selectedLocalEventInstruction(event);
          if (!row || row.coding || row.i18n || !event.owner ||
              scope.condition.frames.indexOf(event.owner) < 0 ||
              !event.arguments?.every(arg => event.owner!.args.indexOf(arg) >= 0)) continue;
          expect(scope.instructions ?? []).not.toContain(row);
        }
        const owner = scope.site?.actionOwner;
        if (!owner) continue;
        sites++;
        if (scope.condition.frames.indexOf(owner) < 0) staleSite++;
        // An outer Action may extend beyond its condition. Its predecessor
        // is still the correct owner inside the shorter condition.
        else if (actions.indexOf(owner) < 0 && selectedActionOccurrences(actions).current(owner)) localOwners++;
      }
    }
    expect(sites).toBeGreaterThan(0);
    expect(directives).toBeGreaterThan(0);
    if (linked) expect(links).toBeGreaterThan(0);
    if (local) expect(localOwners).toBeGreaterThan(0);
    expect({ staleSite, staleDirective, staleLink }).toEqual({ staleSite: 0, staleDirective: 0, staleLink: 0 });
  } finally {
    probe.mockRestore();
  }
});

it("keeps both selected food readings on the actual guarded administration", () => {
  const source = "If blood glucose is above 150 mg/dL, take 1 tablet PO with food";
  const original = chart.parseHpsgChart;
  const probe = vi.spyOn(chart, "parseHpsgChart").mockImplementation((context, grammar, options, closure) =>
    original(context, grammar, { limit: options?.limit }, closure));
  try {
    parseSig(source, { locale: "en" });
    const readings = new Set<string>();
    for (const result of probe.mock.results) if (result.type === "return") {
      for (const sign of result.value.signs) {
        const s = sign.synsem, event = s.cont.eventSelections?.[0];
        const guard = s.valence.instructionConditionAntecedents?.[0];
        if (sign.span.start || sign.tokens[sign.tokens.length - 1].sourceEnd !== source.length ||
            !event?.owner || !guard?.clinicalGuard) continue;
        expect(source.slice(guard.targetStart, guard.targetEnd)).toBe("take 1 tablet PO with food");
        expect(guard.frames).toContain(event.owner);
        expect(s.head.dose?.value).toBe(1);
        expect(source.slice(event.source.start, event.source.end)).toBe("with food");
        if (event.representation) readings.add(event.representation);
      }
    }
    expect([...readings].sort()).toEqual(["instruction", "schedule"]);
  } finally {
    probe.mockRestore();
  }
});
