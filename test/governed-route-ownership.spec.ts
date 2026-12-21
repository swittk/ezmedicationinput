import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, FhirPeriodUnit,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig, RouteCode
} from "../src";
import { parseInstructionActionProgram } from "../src/parser";
import { parseClauseSign } from "../src/parser";
import type { ParseOptions } from "../src/types";

const sources = [
  ["Wash hands, pull lower eyelid down, instill one drop in right eye, close eye.", "54485002"],
  ["Instill one drop in both eyes twice daily; do not touch dropper tip to eye.", "54485002"],
  ["Shake bottle before use; instill one drop in left eye at bedtime.", "54485002"],
  ["Shake inhaler, exhale fully, inhale one puff, hold breath 10 seconds.", "447694001"],
  ["Inhale 2 puffs twice daily; rinse mouth and spit after use.", "447694001"],
  ["Prime nasal spray with 6 sprays before first use; spray 2 sprays in each nostril daily.", "46713006"],
  ["Instill one drop into affected ear twice daily; keep ear upward for 1 minute.", "10547007"]
];

describe("governed route source ownership", () => {
  it.each(sources)("reparses the complete generated route for %s", (source, route) => {
    const parsed = parseSig(source);
    const expected = parsed.fhir[0];
    expect(expected.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const generated = formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" });
      const reparsed = parseSig(generated, { locale: "en" });
      const row = reparsed.fhir[0];
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
      expect(row.site?.coding?.map(({ system, code }) => ({ system, code })))
        .toEqual(expected.site?.coding?.map(({ system, code }) => ({ system, code })));
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({
        value: expected.doseAndRate?.[0]?.doseQuantity?.value,
        unit: expected.doseAndRate?.[0]?.doseQuantity?.unit
      });
      expect(row.timing?.repeat?.frequency).toBe(expected.timing?.repeat?.frequency);
      expect(row.timing?.repeat?.when).toEqual(expected.timing?.repeat?.when);
      expect(reparsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
      expect(row.additionalInstruction?.some(instruction => /^via /i.test(instruction.text ?? ""))).not.toBe(true);
    }
  });

  it("keeps the two local oral instructions and the sole inhaled dose across fresh wires", () => {
    const source = "Inhale 2 puffs twice daily; rinse mouth and spit after use.";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const member = rows[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(frame => frame.predicate.lemma)).toEqual(["rinse_mouth", "spit"]);
      expect(actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Activity, relation: "after", text: "use"
      }));
      expect(member.syntax?.instructionGraph?.opaqueSpans ?? []).toEqual([]);
    }
  });

  it("keeps listed preparations out of both independent administration clocks", () => {
    const parsed = parseSig("Wash hands, pull lower eyelid down, instill one drop in right eye at 08:00, then instill two drops in left eye at 20:00.");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(m => m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(members.map(m => m.target?.text)).toEqual(["right eye", "left eye"]);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "pull"]);
    }
  });

  it("keeps the priming amount and first-use event on the selected preparation", () => {
    const source = sources[5][0];
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "spray" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.activityTiming).toBeUndefined();
      const graph = members[0].syntax?.instructionGraph;
      const prime = graph?.actions.find(action => action.predicate.lemma === "prime");
      expect(prime?.sourceText).toBe(source.slice(0, source.indexOf(";")));
      expect(prime?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 6, unit: "spray" }
      }));
      expect(prime?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Activity, relation: "before", text: "first use"
      }));
      expect(graph?.opaqueSpans ?? []).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("closes the selected amount before the complete route governor", () => {
    const source = "Inhale 2 puffs via inhalation twice daily";
    const action = parseInstructionActionProgram(source).frames[0];
    expect(action.sourceText).toBe("Inhale 2 puffs");
    expect(action.args).toEqual([expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "puff" }
    })]);
  });

  it("keeps a prohibited route inside the negative action", () => {
    const source = "Do not instill 1 drop via otic route";
    const action = parseInstructionActionProgram(source).frames[0];
    expect(action.polarity).toBe(AdvicePolarity.Negate);
    expect(action.sourceText).toBe(source);
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.route).toBeUndefined();
    expect(parsed.fhir[0]?.method).toBeUndefined();
    expect(parsed.fhir[0]?.doseAndRate).toBeUndefined();
    expect(parsed.longText).toMatch(/do not instill/i);
    expect(parsed.longText).toMatch(/otic route/i);
  });

  it("keeps a preceding prohibited route separate from the affirmative route", () => {
    const source = "Do not instill via otic route; instill 1 drop via ophthalmic route in the right eye";
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
    const prohibition = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .find(action => action.polarity === AdvicePolarity.Negate);
    expect(prohibition?.sourceText).toBe("Do not instill via otic route");
    expect(parsed.longText).toMatch(/otic route/i);
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
  });

  it("uses the registered provider for the complete governed route daughter", () => {
    const source = "Inject 1 mL via peripheral line";
    const options = { routeMap: { "peripheral line": RouteCode["Intravenous route"] } };
    const parsed = parseSig(source, options);
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
    expect(parseInstructionActionProgram(source, 0, options).frames[0]?.sourceText).toBe("Inject 1 mL");
  });

  const genericIv = RouteCode["Intravenous route"];
  const centralIv = RouteCode["Intravenous central route (qualifier value)"];
  const overlappingRoutes = { "iv central line": centralIv, "central line": genericIv };

  it.each([
    { locale: "en", dose: "Inject 1 mL", route: "via IV central line", cadence: "every 8 hours" },
    { locale: "th", dose: "ฉีด 1 มล", route: "via IV central line", cadence: "ทุก 8 ชั่วโมง" }
  ])("keeps the complete registered route beside the dose and cadence in $locale", row => {
    const source = `${row.dose} ${row.route} ${row.cadence}`;
    const options = { locale: row.locale, routeMap: overlappingRoutes };
    expect(parseInstructionActionProgram(source, 0, options).frames[0]?.sourceText).toBe(row.dose);
    const parsed = parseSig(source, options);
    const start = source.indexOf(row.route);
    expect(parsed.meta.canonical.clauses[0].evidence.filter(entry => entry.rule === "hpsg.lex.route"))
      .toEqual([{ rule: "hpsg.lex.route", lexicalCategory: "route", spans: [{ start, end: start + row.route.length, text: row.route }] }]);
    const query = { from: "2026-12-04T00:00:00Z", orderedAt: "2026-12-04T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: centralIv }));
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
      expect(formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" }))
        .toContain("intravenous central");
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(
        ["00", "08", "16"].map(hour => `2026-12-04T${hour}:00:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "mL" });
    }
  });

  it.each([
    ["Inject 1 mL via central line", ["via central line"]],
    ["IV 1 mL intravenously every 8 hours", ["IV", "intravenously"]]
  ] as const)("keeps independently licensed generic route evidence in %s", (source, phrases) => {
    const parsed = parseSig(source, { routeMap: overlappingRoutes });
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: genericIv }));
    expect(parsed.meta.canonical.clauses[0].evidence.filter(entry => entry.rule === "hpsg.lex.route")
      .flatMap(entry => entry.spans.map(span => span.text))).toEqual(phrases);
  });

  const hyphenatedRoute = { "peripheral line.": genericIv };
  const oral = RouteCode["Oral route"];
  const overlappingRateRoutes = { "via peripheral line": genericIv, "via peripheral": oral, line: oral };

  it("selects the closest registered route spelling before alias fallbacks", () => {
    const source = "Inject 1 mL via peripheral-line every 8 hours";
    const subcutaneous = RouteCode["Subcutaneous route"];
    const intramuscular = RouteCode["Intramuscular route"];
    const candidates = [
      ["peripheral-line", genericIv], ["peripheral-line.", subcutaneous], ["peripheral line", intramuscular]
    ] as const;
    for (const [index, [, expected]] of candidates.entries()) {
      const routeMap = Object.fromEntries(candidates.slice(index).reverse());
      const [row] = parseSig(source, { routeMap }).fhir;
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: expected }));
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "mL" });
      expect(row.timing?.repeat).toMatchObject({ period: 8, periodUnit: "h" });
    }
  });

  it.each([
    { source: "via peripheral-line 100 mL/hr", phrase: "via peripheral-line", routeMap: hyphenatedRoute },
    { source: "100 mL/hr via peripheral-line", phrase: "via peripheral-line", routeMap: hyphenatedRoute },
    { source: "via peripheral line 100 mL/hr", phrase: "via peripheral line", routeMap: overlappingRateRoutes },
    { source: "100 mL/hr via peripheral line", phrase: "via peripheral line", routeMap: overlappingRateRoutes }
  ])("shares the exact governed route and typed rate in $source", ({ source, phrase, routeMap }) => {
    const parsed = parseSig(source, { routeMap });
    const start = source.indexOf(phrase);
    expect(parsed.meta.canonical.clauses[0].evidence).toContainEqual(expect.objectContaining({
      spans: [{ start, end: start + phrase.length, text: phrase }]
    }));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: genericIv }));
      expect(member.amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(member.amounts?.[0].quantity).toBeUndefined();
    }
  });

  it("retains the bare route alias without adding an opaque suffix", () => {
    const parsed = parseSig("Instill 1 drop ophthalmically");
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
  });

  it("does not infer a route from an administration device", () => {
    const source = "Instill 1 mL via the catheter";
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.route).toBeUndefined();
    expect(parsed.longText).toMatch(/catheter/i);
    expect(parseInstructionActionProgram(source).frames[0]?.sourceText).toBe(source);
  });
});


describe("standalone routes share the selected lexical owner", () => {
  const fixtures: Array<{ source: string; route: RouteCode; options?: ParseOptions }> = [
    { source: "P.O.", route: RouteCode["Oral route"] },
    { source: "by mouth", route: RouteCode["Oral route"] },
    { source: "intravenous route", route: RouteCode["Intravenous route"] },
    { source: "ophthalmic route", route: RouteCode["Ophthalmic route"] },
    { source: "ใต้ลิ้น", route: RouteCode["Sublingual route"] },
    { source: "ทางทวารหนัก", route: RouteCode["Per rectum"] },
    { source: "via peripheral line", route: RouteCode["Intravenous route"],
      options: { routeMap: { "peripheral line": RouteCode["Intravenous route"] } } },
    { source: "VIA PERIPHERAL LINE", route: RouteCode["Intravenous route"],
      options: { routeMap: { "peripheral line": RouteCode["Intravenous route"] } } }
  ];

  it.each(fixtures)("selects the complete route before projection: $source", ({ source, route, options }) => {
    const sign = parseClauseSign(source, options);
    expect(sign?.synsem.head.route?.code).toBe(route);
    expect(sign?.synsem.head.dose).toBeUndefined();
    expect(sign?.synsem.head.schedule).toBeUndefined();
    expect(sign?.evidence).toContainEqual(expect.objectContaining({ rule: "hpsg.lex.route" }));
    expect(sign?.tokens[0].sourceStart).toBe(0);
    expect(sign?.tokens.at(-1)?.sourceEnd).toBe(source.length);

    const parsed = parseSig(source, options), native = parsed.meta.canonical.course!;
    expect(parsed.meta.canonical.clauses[0].leftovers).toEqual([]);
    for (const input of [native, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
      expect(member.amounts ?? []).toEqual([]);
      expect(member.schedule?.recurrence).toBeUndefined();
      expect(course.instruction).toBe(source);
      for (const locale of ["en", "th"] as const) {
        const formatOptions = { locale, realizationMode: "normalized" as const };
        expect(formatSig(input, "long", formatOptions)).toBe(formatSig(native, "long", formatOptions));
      }
    }
  });
});

describe("explicit routes and preparation complements", () => {
  it.each(["water", "100 mL of water"])("keeps IN with its material, %s", material => {
    const source = "Dissolve 1 tablet in " + material + ", then drink";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Oral route"] }));
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["dissolve", "drink"]);
      const water = actions[0].args.find(arg => arg.conceptId === "water")!;
      expect(water.text).toBe(material);
      expect(source.slice(water.span!.start, water.span!.end)).toBe(material);
    }
  });

  it("keeps an unconsumed preparation free of an inferred route", () => {
    const parsed = parseSig("Dissolve 1 tablet in water twice daily");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.route).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args.some(arg => arg.conceptId === "water")).toBe(true);
    }
  });

  it("keeps a multiword registered route and reason separate from the measured preparation", () => {
    const source = "Dissolve 1 tablet via clinic route PRN pain";
    const options = { routeMap: { "clinic route": RouteCode["Sublingual route"] } };
    const parsed = parseSig(source, options);
    expect(parseInstructionActionProgram(source, 0, options).frames[0].sourceText).toBe("Dissolve 1 tablet");
    expect(parsed.meta.canonical.clauses[0].evidence.filter(item => item.rule === "hpsg.lex.route")
      .flatMap(entry => entry.spans.map(span => span.text))).toEqual(["via clinic route"]);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: "37839007" }));
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/sublingually/giu)).toHaveLength(1);
      expect(en.match(/pain/giu)).toHaveLength(1);
    }
  });
});
