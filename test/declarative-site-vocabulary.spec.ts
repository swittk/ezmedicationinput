import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole } from "../src/types";
import { parseClauseSign } from "../src/parser";

const locale = "en";
const coding = { system: "urn:clinic", code: "knee-l", display: "left knee" };
const options = { locale, siteCodeMap: { "left knee": { coding } } };

it("keeps both selected procedures unchanged under a disjoint anatomical entry", () => {
  const source = "Clean face after rinse with warm water and clean face after rinse with clean water then take 1 tablet daily";
  const plain = parseClauseSign(source, { locale })!;
  const custom = parseClauseSign(source, options)!;
  expect(custom.synsem).toEqual(plain.synsem);
  expect(custom.evidence).toEqual(plain.evidence);
  expect(custom.synsem.valence.instructionActions?.slice(0, 2).map(action => action.span.start))
    .toEqual([0, source.indexOf("clean face")]);
});

it("keeps an actual registered Site on the selected dose", () => {
  const result = parseSig("Apply 1 g to the left knee twice daily", options);
  expect(result.fhir[0].site?.coding?.[0]).toMatchObject(coding);
  expect(result.fhir[0].timing?.repeat?.frequency).toBe(2);
});

it("preserves the registered resolver boundary", () => {
  const calls: string[] = [];
  const source = "Apply 1 g to the wound twice daily";
  parseSig(source, { ...options, siteCodeResolvers: request => {
    calls.push(request.text);
    return undefined;
  } });
  expect(calls).toEqual(["wound"]);
});

it("keeps both declared codes and the selected second site when two dictionaries disagree", () => {
  const noun = "external intimate area";
  const activity = "rinse with clean water before shake bottle";
  const procedure = "Clean " + noun + " before " + activity;
  const source = procedure + " and " + procedure + " then take 1 tablet daily";
  const entry = { system: "urn:clinic", code: "external", display: noun };
  const anatomy = { locale, siteCodeMap: { [noun]: { coding: entry } } };
  const concepts = { [noun]: { role: AdviceArgumentRole.Site, code: "preferred", display: noun } };
  const second = source.lastIndexOf("Clean");
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
    durationValue: 2, durationUnit: FhirPeriodUnit.Day };
  const forms = (parsed: ReturnType<typeof parseSig>) => [
    parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)
  ].map(value => JSON.parse(JSON.stringify(value)));

  for (const withConcept of [true, false]) {
    const parsed = parseSig(source, withConcept ? { ...anatomy, instructionConceptMap: concepts } : anatomy);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of forms(parsed)) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].target).toBeUndefined();
      expect(rows[0].route?.coding?.[0]?.code).toBe("26643006");
      const actions = rows[0].syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(2);
      for (const [index, offset] of [0, second].entries()) {
        const item = actions?.[index];
        expect(item?.predicate.lemma).toBe("clean");
        expect(item?.span).toEqual({ start: offset, end: offset + procedure.length });
        expect(item?.args).toMatchObject([
          { role: AdviceArgumentRole.Site, text: noun,
            span: { start: offset + 6, end: offset + 6 + noun.length },
            ...(withConcept ? { conceptId: "preferred", coding: { code: "preferred" } } : { coding: entry }) },
          { role: AdviceArgumentRole.Activity, text: activity, relation: "before" }
        ]);
      }
      expect(nextDueDoses(input, query)).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }

  const topical = parseSig("Apply 1 g to " + noun + " twice daily",
    { ...anatomy, instructionConceptMap: concepts });
  for (const input of forms(topical)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.coding?.[0]).toMatchObject(entry);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
    expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
  }
});

it("uses the registered anatomical alias on each action without introducing an oral site", () => {
  const noun = "external intimate area";
  const entry = { system: "urn:clinic", code: "local-site", display: noun };
  const source = "Clean external intimate area before rinse with clean water before shake bottle and " +
    "Clean external intimate area before rinse with clean water before shake bottle then take 1 tablet daily";
  const result = parseSig(source, { locale, siteCodeMap: {
    local: { coding: entry, aliases: [noun], i18n: { en: noun, th: "บริเวณที่กำหนด" } }
  } });
  const actions = result.meta.canonical.clauses[0].instructionGraph!.actions;
  expect(actions).toHaveLength(2);
  for (const action of actions) {
    const argument = action.args.find(arg => arg.role === AdviceArgumentRole.Site);
    expect(argument?.coding).toMatchObject(entry);
    expect(argument?.i18n?.th).toBe("บริเวณที่กำหนด");
  }
  expect(result.fhir[0].site).toBeUndefined();
  expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
  for (const view of [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)])
    expect(formatSig(view, "long", { locale })).toContain(noun);
});

it("retains declared Site identity with a registered anatomical formatter", () => {
  const noun = "external intimate area";
  const entry = { system: "urn:clinic", code: "clinic-site", display: noun };
  const label = "บริเวณที่กำหนด";
  const siteCodeMap = { local: { coding: entry, aliases: [noun], i18n: { en: noun, th: label } } };
  const stock = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...stock, bodySiteObject(features) {
    return stock.bodySiteObject!(features);
  } });
  try {
    for (const source of ["Clean external intimate area before rinse with clean water",
      "Apply 2 g to external intimate area after cleaning"]) {
      const result = parseSig(source, { locale, siteCodeMap });
      const action = result.meta.canonical.clauses[0].instructionGraph!.actions[0];
      const argument = action.args.find(arg => arg.role === AdviceArgumentRole.Site);
      expect(argument?.coding).toMatchObject(entry);
      expect(argument?.coding).toBe(argument?.codings?.[0]);
      expect(argument?.i18n?.th).toBe(label);
      for (const view of [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)])
        expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain(label);
    }
  } finally { registerInstructionActionLocaleAdapter(stock); }
});

it("preserves exact registered Site names that contain another lexical role", () => {
  const left = "left anterior upper ocular access port", right = "right ocular port";
  const l = { system: "urn:clinic:custom-site", code: "L", display: left };
  const r = { system: "urn:clinic:custom-site", code: "R", display: right };
  const source = "Instill 1 drop in " + left + " and 2 drops in " + right +
    " every 4 hours max 3 doses daily. Take 1 tablet daily.";
  const result = parseSig(source, { locale, siteCodeMap: {
    "clinic-left": { coding: l, aliases: [left] }, "clinic-right": { coding: r, aliases: [right] }
  } });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const form of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const doses = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(doses.map(row => [row.amounts?.[0]?.quantity?.value, row.target?.coding?.[0]?.code]))
      .toEqual([[1, "L"], [2, "R"], [1, undefined]]);
    expect(doses[0].schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h",
      occurrenceCap: { max: 3, period: 1, periodUnit: "d" } });
  }
});
