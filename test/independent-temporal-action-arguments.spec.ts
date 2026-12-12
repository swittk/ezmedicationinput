import { expect, it } from "vitest";
import { AdviceRelation, fromFhir, getInstructionActionLocaleAdapter, parseSig,
  registerInstructionActionLocaleAdapter } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it.each([
  ["en", "If irritation occurs, ", "rinse the mouth after use", " and ", "wash the face after use", "conjunction"],
  ["en", "If irritation occurs, ", "rinse the mouth after use", ", ", "wash the face after use", undefined],
  ["th", "ถ้าระคายเคือง ", "ล้างหน้า หลังเขย่าขวดก่อนใช้", " หรือ", "ล้างมือ หลังเขย่าขวดก่อนใช้", "disjunction"],
  ["th", "ถ้าระคายเคือง ", "ล้างหน้า หลังเขย่าขวดก่อนใช้", " ", "ล้างมือ หลังเขย่าขวดก่อนใช้", undefined]
] as const)("keeps each Event with its own directive in %s across %s%s[%s]%s",
  (locale, guard, left, separator, right, coordination) => {
    const source = guard + left + separator + right;
    const saved = getInstructionActionLocaleAdapter("en");
    try {
      for (const forwarding of [false, true]) {
        if (forwarding) registerInstructionActionLocaleAdapter({
          ...saved, render(...args) { return saved.render(...args); }
        });
        const parsed = parseSig(source, { locale });
        const imported = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale });
        for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
          parseInstructionGraphExtension(parsed.fhir[0].extension)!, imported.meta.canonical.clauses[0].instructionGraph!]) {
          expect(graph.actions.map(a => source.slice(a.span.start, a.span.end))).toEqual([left, right]);
          expect(graph.connectorSpans?.find(c => c.coordination)?.coordination).toBe(coordination);
          for (const action of graph.actions) {
            const timed = action.args.filter(a => a.relation === AdviceRelation.After || a.relation === AdviceRelation.Before);
            expect(timed.map(a => [a.relation, a.text])).toEqual(locale === "en"
              ? [["after", "use"]] : [["after", "เขย่าขวด"], ["before", "ใช้"]]);
            for (const arg of timed)
              expect(arg.span && action.span.start <= arg.span.start && arg.span.end <= action.span.end).toBe(true);
          }
          if (coordination)
            expect(graph.relations?.filter(r => r.kind === AdviceRelation.If).map(r => r.toActionIndex)).toEqual([0, 1]);
        }
        expect(parsed.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
      }
    } finally {
      registerInstructionActionLocaleAdapter(saved);
    }
  });
