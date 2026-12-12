import { describe, expect, it } from "vitest";
import { RouteCode } from "../src/types";
import {
  lookupBodySiteDefinition, resolveBodySitePhrase, resolveBodySiteRestrictionPredicate,
  formBodySiteRestriction, realizeBodySiteRestriction, composeBodySiteNominalModifiers
} from "../src/body-site-grammar";
import { lookupBodySiteDefinition as lookupFinalSite } from "../src/site-coding";
import { formatCanonicalClause } from "../src/format";
import { buildBodySiteSpatialRelationExtension, parseBodySiteSpatialRelationExtension } from "../src/body-site-spatial";
import { getBodySiteRelationDefinition } from "../src/relation-terminology";
import { getBodySiteText } from "../src/body-site-lookup";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import {
  BODY_SITE_RESTRICTION_EXTENSION_URL,
  canonicalFromFhir, canonicalToFhir
} from "../src/fhir";
import { parseClauseSign, tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import {
  HPSG_TYPE_SYSTEM,
  type HpsgFeatureNode,
  type HpsgFeatureValue
} from "../src/hpsg/type-system";
import { parseSig } from "./helpers/r5-parser";
import { parseSig as parseNativeSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse, buildBodySiteTopographicalModifierCoding, formatSig, fromFhirDosage, toDosageDetails, toFhirR5Dosages, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";

function featureGraphHasType(
  value: HpsgFeatureValue,
  expected: string,
  visited = new Set<object>()
): boolean {
  if (value.kind === "atom" || visited.has(value)) return false;
  if (value.type === expected) return true;
  visited.add(value);
  return Object.keys(value.features).some((key) =>
    featureGraphHasType(value.features[key], expected, visited)
  );
}

function findFeatureNode(
  value: HpsgFeatureValue,
  expected: string,
  visited = new Set<object>()
): HpsgFeatureNode | undefined {
  if (value.kind === "atom" || visited.has(value)) return undefined;
  if (value.type === expected) return value;
  visited.add(value);
  for (const key of Object.keys(value.features)) {
    const found = findFeatureNode(value.features[key], expected, visited);
    if (found) return found;
  }
  return undefined;
}

it("preserves exact and conflicting configured site aliases at both lookup boundaries", () => {
  const first = { text: "first site", aliases: ["Common Site"] };
  const last = { text: "last site", aliases: ["common site"] };
  const map = { first, last };
  expect(lookupBodySiteDefinition(map, "common site")).toBe(last);
  expect(lookupFinalSite(map, "common site")).toBe(first);
  for (const lookup of [lookupBodySiteDefinition, lookupFinalSite]) {
    expect(lookup(map, "unknown site")).toBeUndefined();
    expect(lookup({ ...map, "common site": first }, "common site")).toBe(first);
  }
});

describe("body-site terminal inheritance", () => {
  it("does not erase clinically meaningful modifiers into an exact base-site code", () => {
    for (const phrase of [
      "affected knee",
      "broken knee",
      "painful knee",
      "external knee",
      "irritated knee",
      "inflamed knee"
    ]) {
      const resolved = resolveBodySitePhrase(phrase, undefined, { allowTerminalModifierInheritance: true });
      expect(resolved?.coding, phrase).toBeUndefined();
    }
  });

  it("retains terminal inheritance for non-pathological administration qualifiers", () => {
    const resolved = resolveBodySitePhrase("dry knee", undefined, { allowTerminalModifierInheritance: true });
    expect(resolved?.coding?.code).toBe("72696002");
    expect(resolved?.displayText).toBe("dry knee");
  });
});

describe("Thai typed relative-site existential realization", () => {
  it.each([
    ["there is rash", "ที่มีผื่น"],
    ["there is eczema", "ที่มีผื่นแพ้"],
    ["there is psoriasis", "ที่มีผื่นสะเก็ดเงิน"],
    ["there is acne", "ที่เป็นสิว"],
    ["there are hives", "ที่เป็นลมพิษ"]
  ])("uses one complete condition phrase for %s", (source, thai) => {
    const predicate = resolveBodySiteRestrictionPredicate(source);
    expect(predicate.form).toBe("existential");
    const restriction = formBodySiteRestriction(predicate, undefined, `where ${source}`);
    expect(realizeBodySiteRestriction(restriction, "th")).toBe(thai);
    expect(realizeBodySiteRestriction(restriction, "en")).toContain(source);
  });

  it("does not turn a non-existential site state into an existential one", () => {
    const state = formBodySiteRestriction(resolveBodySiteRestrictionPredicate("irritated"));
    expect(state.predicate.form).toBe("state");
    expect(realizeBodySiteRestriction(state, "th")).toBe("ที่ระคายเคือง");
  });

  it("keeps the same Thai restriction through parsed clinical FHIR representation", () => {
    const parsed = parseSig("apply 1 mL to skin where there is rash");
    expect(parsed.meta.canonical.clauses[0]?.site?.restrictions?.[0]?.predicate.form)
      .toBe("existential");
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain("ที่มีผื่น");
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).not.toContain("ที่มีมีผื่น");
    expect(formatSig(toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0], "long",
      { locale: "th" })).toContain("ที่มีผื่น");
  });
});

describe("typed site-relative restrictions", () => {
  it.each([
    [
      "apply 1 mL to scalp where there is hair loss",
      {
        sourceText: "where there is hair loss",
        predicate: {
          text: "there is hair loss",
          form: "existential",
          focusText: "hair loss"
        }
      }
    ],
    [
      "apply 1 mL to scalp where affected",
      {
        sourceText: "where affected",
        predicate: {
          text: "affected",
          lemma: "affected",
          form: "state"
        }
      }
    ]
  ] as const)("attaches the relative predicate to the coded site in %s", (source, expected) => {
    const sign = parseClauseSign(source);
    const restrictedSite = sign && findFeatureNode(sign.fs, "restricted-site-phrase");
    expect(HPSG_TYPE_SYSTEM.isSubtype("restricted-site-phrase", "head-adjunct-phrase"))
      .toBe(true);
    expect(restrictedSite).toBeDefined();
    expect(restrictedSite?.features.HEAD_DTR).toMatchObject({ type: "site-sign" });
    expect(restrictedSite?.features.NON_HEAD_DTR).toMatchObject({ type: "site-relative-clause" });
    expect(featureGraphHasType(sign!.fs, "site-relative-clause")).toBe(true);
    expect(featureGraphHasType(sign!.fs, "restricted-site-phrase")).toBe(true);
    expect(sign?.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.site.relative-marker"
    }));
    expect(sign?.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.site.restriction-predicate"
    }));
    expect(restrictedSite?.type).toBe("restricted-site-phrase");
    expect(sign?.synsem.valence.site?.restrictions).toHaveLength(1);
    expect(sign?.synsem.valence.site?.restrictions?.[0]).toMatchObject(expected);
    expect(sign?.synsem.valence.site?.restrictions?.[0]?.relation).toBe("where");
    expect(sign?.synsem.valence.site?.restrictions?.[0]?.sourceText).toBe(expected.sourceText);
    expect(sign?.synsem.valence.site?.restrictions?.[0]?.predicate).toMatchObject(expected.predicate);
    expect((restrictedSite?.features.SYNSEM as HpsgFeatureNode | undefined)?.type).toBe("synsem");
    expect(sign?.construction).not.toMatchObject({
      kind: "head-adjunct",
      operation: "restrict-site",
      headSide: "left"
    });
    expect(sign?.synsem.head.method?.verb).toBe("apply");
    expect(sign?.synsem.head.dose).toMatchObject({ value: 1, unit: "mL" });
    expect(sign?.synsem.valence.site).toMatchObject({
      text: "scalp",
      coding: { system: "http://snomed.info/sct", code: "41695006" },
      restrictions: [{ relation: "where", ...expected }]
    });
    expect(sign?.synsem.head.schedule).toBeUndefined();
    expect(sign?.synsem.valence.prn).toBeUndefined();
    expect(sign?.synsem.cont.clinicalAdjunct).toBeUndefined();

    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause?.dose).toEqual({ value: 1, unit: "mL" });
    expect(clause?.site).toMatchObject({
      text: "scalp",
      coding: { system: "http://snomed.info/sct", code: "41695006" },
      restrictions: [{ relation: "where", ...expected }]
    });
    expect(clause?.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.site.relative-marker",
      spans: [expect.objectContaining({ text: "where" })]
    }));
    expect(clause?.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.site.restriction-predicate",
      spans: [expect.objectContaining({ text: expected.predicate.text })]
    }));
    expect(clause?.schedule).toBeUndefined();
    expect(clause?.prn).toBeUndefined();
    expect(clause?.clinicalAdjuncts).toBeUndefined();
    expect(parsed.fhir.site?.coding?.[0]?.code).toBe("41695006");
    expect(parsed.fhir.site?.extension).toContainEqual(expect.objectContaining({
      url: BODY_SITE_RESTRICTION_EXTENSION_URL
    }));
    expect(parsed.fhir.timing).toBeUndefined();
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toContain(expected.sourceText);

    const recovered = canonicalFromFhir(parsed.fhir);
    expect(recovered.site?.coding?.code).toBe("41695006");
    expect(recovered.site?.restrictions).toMatchObject([
      { relation: "where", ...expected }
    ]);
    expect(formatCanonicalClause(recovered, "long").toLowerCase())
      .toContain(expected.sourceText);
    expect(recovered.site?.restrictions?.[0]).not.toHaveProperty("coding");
    expect(recovered.site?.restrictions?.[0]?.predicate).not.toHaveProperty("coding");
  });
});

it("localizes a symptom-qualified known body site without borrowing its SNOMED", () => {
  const site = resolveBodySitePhrase("painful rash");
  expect(site?.coding).toBeUndefined();
  expect(site?.siteI18n?.th).toBe("บริเวณผื่นที่ปวด");
});


describe("typed site coordination Thai realization", () => {
  it("retains typed disjunction translation across default R5 and R6 without a locale option", () => {
    const source = "ฉีดอินซูลิน 5 ยูนิตใต้ผิวหนังที่หน้าท้องหรือต้นขา สลับตำแหน่งทุกครั้ง ห้ามฉีดบริเวณที่ช้ำ";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0]?.administrationTargetGroup).toMatchObject({
      coordination: "disjunction",
      targets: [
        { coding: { code: "302553009" } },
        { coding: { code: "68367000" } }
      ]
    });
    expect(parsed.fhir.site?.coding).toBeUndefined();
    expect(parsed.fhir.site?.text).toBe("abdomen or thigh");
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain("ท้องหรือต้นขา");
    expect(formatSig(parsed.fhirNext, "long", { locale: "th" })).toContain("ท้องหรือต้นขา");
    const strictR5 = toFhirR5Dosages(toDosageDetails([parsed.fhir]));
    expect(strictR5).toHaveLength(1);
    expect(strictR5[0].site?.coding).toBeUndefined();
    expect(formatSig(strictR5[0], "long", { locale: "th" })).toContain("ท้องหรือต้นขา");
    expect(formatSig(fromFhirDosage(parsed.fhir).fhir, "long", { locale: "th" }))
      .toContain("ท้องหรือต้นขา");
    expect(parsed.meta.canonical.clauses[0]?.rawText).toContain("หน้าท้องหรือต้นขา");
  });

  it("realizes either-site choice with Thai clinical nouns without making simultaneous doses", () => {
    const parsed = parseSig("Apply 0.5 g to either arm or leg at bedtime.");
    expect(parsed.items).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0]?.administrationTargetGroup?.coordination)
      .toBe("disjunction");
    expect(parsed.fhir.site?.coding).toBeUndefined();
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain("แขนหรือขา");
    expect(formatSig(parsed.fhirNext, "long", { locale: "th" })).toContain("แขนหรือขา");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(0.5);
  });

  it.each([
    ["Apply to arm or leg where itchy", "arm or leg where itchy", "แขนหรือขาที่คัน", 1],
    ["ทาที่แขนที่คันหรือขา", "arm where itchy or leg", "แขนที่คันหรือขา", 0]
  ] as const)("keeps a local restriction inside one Site choice in %s", (source, en, th, index) => {
    const parsed = parseNativeSig(source);
    const group = parsed.meta.canonical.clauses[0].administrationTargetGroup!;
    expect(group.coordination).toBe("disjunction");
    expect(group.sourceText).toBe(source.slice(group.range!.start));
    expect(group.targets[index].restrictions?.[0].predicate.lemma).toBe("itching");
    expect(group.targets[1 - index].restrictions).toBeUndefined();
    const r5 = toFhirR5Dosages(parsed.fhir, parsed.course);
    expect(r5).toHaveLength(1);
    expect(r5[0].site?.coding).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, structuredClone(r5), structuredClone(parsed.fhirNext)]) {
      expect(importCanonicalCourse(input).stages[0].administrations).toHaveLength(1);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });

  it("retains an untranslated relative predicate once without claiming a complete Site translation", () => {
    const p = parseNativeSig("Apply to arm or leg where skin is rough");
    for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
      structuredClone(p.fhirNext)]) {
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("arm or leg where skin is rough");
      expect(th.match(/skin is rough/g)).toHaveLength(1);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("keeps bilateral coordinated anatomical targets distinct and translates them", () => {
    const parsed = parseSig("Apply 0.5 g to both arms and legs nightly.");
    expect(parsed.meta.canonical.clauses[0]?.administrationTargetGroup).toMatchObject({
      coordination: "conjunction",
      targets: [{ text: "both arms" }, { text: "both legs" }]
    });
    expect(parsed.items).toHaveLength(2);
    const th = parsed.items.map(item => formatSig(item.fhir, "long", { locale: "th" }));
    expect(th[0]).toContain("แขนทั้งสองข้าง");
    expect(th[1]).toContain("ขาทั้งสองข้าง");
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([0.5, 0.5]);
    const strictR5 = toFhirR5Dosages(toDosageDetails(parsed.items.map(item => item.fhir)));
    expect(strictR5.map(row => row.site?.coding?.[0]?.code)).toEqual(["53120007:272741003=51440002", "61685007:272741003=51440002"]);
    expect(strictR5.map(row => formatSig(row, "long", { locale: "th" })))
      .toEqual(th);
  });

  it("recognizes laterality on the forearm while retaining an uncoded calf rather than fabricating SNOMED", () => {
    const parsed = parseSig("Apply 1 mL to the left forearm and right calf at bedtime.");
    expect(parsed.meta.canonical.clauses[0]?.administrationTargetGroup).toMatchObject({
      coordination: "conjunction",
      targets: [{ text: "left forearm" }, { text: "right calf" }]
    });
    expect(parsed.items).toHaveLength(2);
    const th = parsed.items.map(item => formatSig(item.fhir, "long", { locale: "th" }));
    expect(th[0]).toContain("ปลายแขนซ้าย");
    expect(th[1]).toContain("น่องขวา");
    expect(parsed.items[0]?.fhir.site?.coding?.[0]?.code).toBe("66480008");
    expect(parsed.items[1]?.fhir.site?.coding).toBeUndefined();
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 1]);
  });
});


describe("typed eyelid administration location and length units", () => {
  it.each([
    ["Apply 1 centimeter of ointment inside lower eyelid twice daily", "cm line"],
    ["Apply 1 cm ribbon of ointment inside the left lower eyelid nightly", "cm ribbon"],
    ["Apply 1 centimetre of ointment inside right lower eyelid twice daily", "cm line"]
  ] as const)("preserves ocular length and route for internal eyelid administration: %s", (source, unit) => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe("54485002");
    expect(parsed.fhir.site?.text).toMatch(/eyelid/i);
    expect(parsed.fhir.timing?.repeat?.frequency ??
      (parsed.fhir.timing?.repeat?.when?.includes("NIGHT") ? 1 : undefined))
      .toBeDefined();
    expect(parsed.input).toBe(source);
    const strict = toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0];
    expect(strict.route?.coding?.[0]?.code).toBe("54485002");
    expect(strict.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit });
  });

  it("keeps ambiguous external lid cream application topical without an internal locative", () => {
    const parsed = parseSig("Apply 0.2 g of cream to lower eyelid twice daily");
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe("6064005");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity)
      .toMatchObject({ value: 0.2, unit: "g" });
  });

  it("does not interpret skin outside the lid as conjunctival drug administration", () => {
    const parsed = parseSig("Apply a thin layer of cream to skin outside the left lower eyelid twice daily");
    expect(parsed.fhir.route?.coding?.[0]?.code).not.toBe("54485002");
    expect(parsed.meta.canonical.clauses[0]?.rawText).toContain("outside");
  });
});


describe("coded anatomical spatial qualifiers", () => {
  it.each([
    ["center of chest", "26216008"],
    ["front of knee", "255549009"],
    ["inside cheek", "260521003"]
  ])("retains the precise qualifier for %s", (site, code) => {
    const parsed = parseSig(`Apply cream to ${site} BID`);
    const relation = parsed.meta.canonical.clauses[0]?.site?.spatialRelation;
    expect(relation?.relationCoding).toMatchObject({ system: "http://snomed.info/sct", code });
    const reopened = canonicalFromFhir(toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0]);
    expect(reopened.site?.spatialRelation?.relationCoding?.code).toBe(code);
  });
});


describe("Thai site-anchor lexical ambiguity", () => {
  it("retains both locative site and relative-where readings of ที่", () => {
    const source = "ทาครีมที่แขนวันละ 2 ครั้ง";
    const tokens = tokenize(source);
    const index = tokens.findIndex(token => token.lower === "ที่");
    expect(index).toBeGreaterThanOrEqual(0);
    const context: HpsgClauseContext = {
      state: new ParserState(source, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} as HpsgClauseContext["deps"]
    };
    const signs = siteLexicalRule().match(context, index);
    expect(signs?.some(sign => sign.type === "site-relative-marker-sign")).toBe(true);
    expect(signs?.some(sign => sign.type === "site-sign" &&
      sign.tokens.some(token => token.lower === "แขน"))).toBe(true);
    const dosage = parseSig(source).fhir;
    expect(dosage.site?.coding?.[0]?.code).toBe("53120007");
    expect(getBodySiteText("302538001")).toBe("entire upper arm");
    expect(dosage.timing?.repeat?.frequency).toBe(2);
  });
});

describe("standards-accurate middle versus median body-site qualifier", () => {

  it("keeps annotated unknown systems out of public topographical SNOMED construction", () => {
    const system = "http://snomed.info/sct";
    const unknown = { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    }] };
    const spatial = { relationText: "center", targetText: "head",
      relationCoding: { system, code: "26216008" }, targetCoding: { system, code: "69536005" } };
    expect(buildBodySiteTopographicalModifierCoding(spatial)?.code).toBe("69536005:106233006=26216008");
    expect(buildBodySiteTopographicalModifierCoding({ ...spatial,
      relationCoding: { code: "26216008" }, targetCoding: { code: "69536005" }
    })?.code).toBe("69536005:106233006=26216008");
    const supplied = [
      { ...spatial, relationCoding: { code: "26216008", _system: unknown } },
      { ...spatial, targetCoding: { code: "69536005", _system: unknown } }
    ];
    const before = structuredClone(supplied);
    expect(supplied.map(relation => buildBodySiteTopographicalModifierCoding(relation)))
      .toEqual([undefined, undefined]);
    expect(supplied).toStrictEqual(before);
  });

  it("does not mistake imported SNOMED Median for positional middle", () => {
    const medianCode = "69536005:106233006=260528009";
    const nested = "22253000:363698007=(" + medianCode + ")";
    // SNOMED 260528009 is Median (the midline), not generic 'middle'.
    // The original coding remains available even when no safe reverse phrase
    // has been registered for that modifier.
    expect(getBodySiteText(medianCode)).not.toBe("middle of head");
    expect(getBodySiteText(nested)).not.toBe("middle of head");
    expect(getBodySiteText("69536005:106233006=26216008")).toBe("center of head");
    expect(getBodySiteText("69536005:106233006=261183002")).toBe("top of head");
    const imported = canonicalFromFhir({
      site: { coding: [{ system: "http://snomed.info/sct", code: medianCode }] }
    });
    expect(imported.site?.coding?.code).toBe(medianCode);
    expect(canonicalToFhir(imported).site?.coding?.[0]?.code).toBe(medianCode);
    expect(buildBodySiteTopographicalModifierCoding({
      relationText: "middle",
      relationCoding: { system: "http://snomed.info/sct", code: "260528009", display: "Median" },
      targetText: "head",
      targetCoding: { system: "http://snomed.info/sct", code: "69536005" }
    })).toBeUndefined();
  });

  it("uses NCIt Middle and never SNOMED Median for a middle-of-site instruction", () => {
    const relation = getBodySiteRelationDefinition("middle")!;
    expect(relation.realization.en?.surface).toBe("middle");
    expect(relation.realization.th?.surface).toBe("กลาง");
    expect(relation.coding).toMatchObject({
      system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
      code: "C25569",
      display: "Middle"
    });

    const parsed = parseSig("Apply cream to the middle of the forearm");
    const site = parsed.meta.canonical.clauses[0]?.site;
    expect(site?.spatialRelation?.relationCoding).toMatchObject({
      system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
      code: "C25569", display: "Middle"
    });
    expect(site?.spatialRelation?.targetCoding?.code).toBe("14975008");
    expect(parsed.fhir.site?.text).toBe("middle of forearm");
    // NCIt Middle is not a SNOMED modifier; never produce an invalid
    // SNOMED expression containing either NCIt C25569 or Median 260528009.
    expect(parsed.fhir.site?.coding?.some(coding =>
      coding.system === "http://snomed.info/sct" &&
      (coding.code?.includes("260528009") || coding.code?.includes("C25569"))
    )).not.toBe(true);
    const spatial = parsed.fhir.site?.extension?.find(item =>
      item.url === "urn:ezmedicationinput:body-site-spatial-relation"
    );
    expect(spatial?.extension).toContainEqual(expect.objectContaining({
      url: "relation",
      valueCoding: expect.objectContaining({
        system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
        code: "C25569"
      })
    }));
    expect(spatial?.extension).toContainEqual(expect.objectContaining({
      url: "target",
      valueCodeableConcept: expect.objectContaining({
        coding: expect.arrayContaining([expect.objectContaining({
          system: "http://snomed.info/sct", code: "14975008"
        })])
      })
    }));
    const reloaded = canonicalFromFhir(parsed.fhir);
    expect(reloaded.site?.spatialRelation?.relationCoding?.code).toBe("C25569");
    const strict = toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0];
    expect(strict.site?.coding?.some(coding => coding.system === "http://snomed.info/sct" &&
      coding.code?.includes("260528009"))).not.toBe(true);
    expect(fromFhirDosage(strict).meta.canonical.clauses[0]?.site?.spatialRelation?.relationCoding)
      .toMatchObject({ code: "C25569", display: "Middle" });
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain("กลาง");
    expect(parsed.longText).toContain("middle of the forearm");
  });
});


describe("review semantic site identity and route labels", () => {
  it.each([
    ["upper arm", "368208006", "left upper arm"],
    ["upper arm", "368209003", "right upper arm"],
    ["left upper arm", "368208006", "left upper arm"],
    ["ear canal", "368588007", "left ear canal"],
    ["heel", "723606006", "left heel"],
    ["foot", "723606006", "left heel"],
    ["right foot", "723606006", "left heel"],
    ["both heels", "56459004:272741003=51440002", "both heels"],
    ["heel", "56459004:272741003=51440002", "both heels"],
    ["left heel", "56459004:272741003=7771000", "left heel"],
    ["right heel", "56459004:272741003=24028007", "right heel"],
    ["left heel", "56459004:272741003=24028007", "right foot"],
    ["right heel", "56459004:272741003=7771000", "left foot"]
  ])("compares the registered anatomy and laterality of %s with %s", (text, code, expected) => {
    const row = { site: { text, coding: [{ system: "http://snomed.info/sct", code }] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }] };
    const before = JSON.stringify(row), r6 = toDosageDetails([row]);
    for (const candidate of [row, ...toFhirR5Dosages(r6)]) {
      expect(canonicalFromFhir(candidate).site?.text).toBe(expected);
      expect(candidate.site?.text).toBe(text);
      expect(candidate.site?.coding?.[0]?.code).toBe(code);
    }
    for (const candidate of [row, r6, toFhirR5Dosages(r6)]) {
      expect(formatSig(candidate, "long", { locale: "en" })).toContain(expected);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it("compares encoded laterality independently of the provider's chosen site label", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    registerInstructionActionLocaleAdapter({ ...stock, bodySiteLaterality: (text, side) => `${text} (${side})` });
    try {
      const matching = { site: { text: "both heels", coding: [{ system: "http://snomed.info/sct",
        code: "56459004:272741003=51440002" }] } };
      const conflicting = { site: { text: "left heel", coding: [{ system: "http://snomed.info/sct",
        code: "56459004:272741003=24028007" }] } };
      expect(canonicalFromFhir(matching).site?.text).toBe("both heels");
      expect(canonicalFromFhir(conflicting).site?.text).toBe("foot (right)");
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it("keeps typed partitive target coding when a provider changes display wording", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const customSites = { "back of knee": { text: "back of knee", i18n: { en: "back of knee" } } };
    const coded = resolveBodySitePhrase("below back of head")!;
    const uncoded = resolveBodySitePhrase("below back of knee", customSites)!;
    expect(coded.spatialRelation?.targetCoding?.code).toBe("182322006");
    expect(uncoded.spatialRelation?.targetCoding).toBeUndefined();
    registerInstructionActionLocaleAdapter({ ...stock, bodySiteDisplay: features => features.kind === "partitive"
      ? `back region of the ${features.whole.text}` : stock.bodySiteDisplay!(features) });
    try {
      const changed = resolveBodySitePhrase("below back of head")!;
      expect(changed.spatialRelation?.targetText).toBe("back region of the head");
      expect(changed.spatialRelation?.targetCoding).toEqual(coded.spatialRelation?.targetCoding);
      const changedUncoded = resolveBodySitePhrase("below back of knee", customSites)!;
      expect(changedUncoded.spatialRelation?.targetText).toBe("back region of the knee");
      expect(changedUncoded.spatialRelation?.targetCoding).toBeUndefined();
      expect(resolveBodySitePhrase("below head")?.spatialRelation?.targetCoding?.code).toBe("69536005");
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it.each(["in the left eye", "in the right ear", "top of the left foot"])(
    "preserves the complete unrecognized route phrase %s", text => {
      const row = { route: { text }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
      const before = JSON.stringify(row), r6 = toDosageDetails([row]);
      for (const input of [row, r6, toFhirR5Dosages(r6)]) for (const locale of ["en", "th"]) {
        const rendered = formatSig(input, "long", { locale });
        expect(rendered).toContain(text);
        expect(rendered).not.toMatch(/nasal route|ทางจมูก|บริเวณผิวหนัง/u);
      }
      expect(JSON.stringify(row)).toBe(before);
    });

  it.each([
    ["IN", "nasal route", "ทางจมูก"],
    ["TOP", "topically", "บริเวณผิวหนัง"],
    ["intranasal spray", "nasal route", "ทางจมูก"],
    ["ophthalmic left eye", "in the eye", "ตา"],
    ["intravenous central line", "intravenous", "intravenous central line"]
  ])("retains exact abbreviations and qualified full route heads: %s", (text, en, th) => {
    const row = { route: { text }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
    expect(formatSig(row, "long", { locale: "en" })).toContain(en);
    expect(formatSig(row, "long", { locale: "th" })).toContain(th);
  });
});


import * as bodySitePublic from "../src/index";
describe("declared bilateral anatomy survives compatible authored wording", () => {
  // Anatomical multiplicity does not apportion a bare imported administration total.
  it.each([
    { text: "both knees", count: 2 },
    { text: "both knees", code: "36701003", count: 2 },
    { text: "both knees", count: 3, explicit: true },
    { text: "supplied anatomical wording", count: 1 }
  ])("preserves known target counts for a patch at $text", config => {
    const site = { text: config.text,
      ...(config.code ? { coding: [{ system: "http://snomed.info/sct", code: config.code }] } : {}),
      ...(config.explicit ? { extension: [{ url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: config.count }] } : {}) };
    const row: bodySitePublic.FhirDosage = { site, doseAndRate: [{ doseQuantity: { value: 1, unit: "patch" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: bodySitePublic.FhirPeriodUnit.Day } } };
    const before = JSON.stringify(row), native = bodySitePublic.importCanonicalCourse(row);
    const projected = bodySitePublic.projectCanonicalCourse(native);
    for (const dosage of [native, projected.fhir, projected.fhirNext]) {
      const snapshot = JSON.stringify(dosage);
      expect(bodySitePublic.calculateTotalUnits({ dosage, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: bodySitePublic.FhirPeriodUnit.Day }).totalUnits).toBe(1);
      const recovered = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(dosage)).fhir[0].site;
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(recovered)).toBe(config.count > 1 ? config.count : undefined);
      expect(recovered?.text).toBe(config.text);
      if (config.code) expect(recovered?.coding).toEqual(site.coding);
      if (config.explicit) expect(recovered?.extension).toEqual(site.extension);
      expect(JSON.stringify(dosage)).toBe(snapshot);
    }
    expect(JSON.stringify(row)).toBe(before);
  });
  it.each([
    { code: "40638003", text: "left and right eyes", count: 2 },
    { code: "34338003", text: "left and right ears", count: 2, ear: true },
    { code: "40638003", text: undefined, count: 2 },
    { code: "1290032005", text: "right eye", count: 1 },
    { code: "81745001", text: "both eyes", count: 2 },
    { code: bodySitePublic.buildSnomedBodySiteLateralityPostcoordinationCode("81745001", bodySitePublic.SNOMED_CT_BILATERAL_QUALIFIER_CODE), text: "left and right eyes", count: 2 },
    { code: "40638003", text: "ocular targets", count: 4, explicit: true },
    // Complete recognized shared-head anatomy has the same count as "both eyes";
    // recognition does not select or insert a coding into the supplied site.
    { code: undefined, text: "left and right eyes", count: 2 },
    { code: undefined, text: "left or right eyes", count: 1 },
    { code: undefined, text: "left and left eyes", count: 1 },
    { code: undefined, text: "left and right ocular targets", count: 1 },
  ])("$code / $text", config => {
    const site = { ...(config.text ? { text: config.text } : {}),
      ...(config.code ? { coding: [{ system: "http://snomed.info/sct", code: config.code }] } : {}),
      ...(config.explicit ? { extension: [{ url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: config.count }] } : {}) };
    expect(bodySitePublic.getBodySiteAdministrationTargetCount(site)).toBe(config.count > 1 ? config.count : undefined);
    const row: bodySitePublic.FhirDosage = { site, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: bodySitePublic.FhirPeriodUnit.Day } } };
    const course = bodySitePublic.importCanonicalCourse(row), r6 = bodySitePublic.projectCanonicalCourse(course).fhirNext;
    for (const dosage of [row, course, r6]) {
      const before = JSON.stringify(dosage);
      expect(bodySitePublic.calculateTotalUnits({ dosage, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: bodySitePublic.FhirPeriodUnit.Day, context: { dosageForm: config.ear ? "ear drops, solution" : "eye drops, solution" } }).totalUnits).toBe(1);
      const projected = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(dosage)).fhir[0];
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(projected.site)).toBe(config.count > 1 ? config.count : undefined);
      if (config.text) expect(projected.site?.text).toBe(config.text);
      if (!config.code) expect(projected.site?.coding).toBeUndefined();
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it.each(["36701003", "69948000", "40927001", "63762007", "69273007", "244506005"])("uses declared bilateral identity %s without new vocabulary", code => {
    expect(bodySitePublic.getBodySiteAdministrationTargetCount({ text: "supplied anatomical wording", coding: [{ system: "http://snomed.info/sct", code }] })).toBe(2);
  });
});

describe("fresh typed site restriction meaning is authoritative", () => {
  it.each([
    { text: "rash is present", form: "existential", typed: true },
    { text: "there is rash", form: "existential", typed: true },
    { text: "rash is present", form: "raw", typed: false },
  ])("$text / $form", config => {
    const marker = { url: BODY_SITE_RESTRICTION_EXTENSION_URL, extension: [
      { url: "relation", valueCode: "where" }, { url: "sourceText", valueString: "where " + config.text },
      { url: "predicateText", valueString: config.text }, { url: "predicateForm", valueCode: config.form },
      ...(config.typed ? [{ url: "predicateLemma", valueString: "rash" }, { url: "predicateFocusText", valueString: "rash" }] : []),
      { url: "urn:test:restriction-note", valueString: "preserve supplied marker" },
    ] };
    const row: bodySitePublic.FhirDosage = { method: { text: "Apply" }, site: { text: "skin", extension: [marker] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: bodySitePublic.FhirPeriodUnit.Day } } };
    const course = bodySitePublic.importCanonicalCourse(row), r6 = bodySitePublic.projectCanonicalCourse(course).fhirNext;
    for (const input of [row, course, r6]) {
      const before = JSON.stringify(input);
      expect(bodySitePublic.formatSig(input, "long", { locale: "th" })).toContain(config.typed ? "ที่มีผื่น" : config.text);
      const output = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
      expect(output.site?.extension?.find(extension => extension.url === BODY_SITE_RESTRICTION_EXTENSION_URL)).toEqual(marker);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("focused review lexical site identity", () => {

  it("retains an internal-route-only lower-eyelid definition under a focus restriction", () => {
    const source = "Instill 1 drop inside the left lower eyelid only daily";
    const parsed = parseSig(source);
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Ophthalmic route"]);
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation?.targetText).toBe("left lower eyelid only");
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation?.targetCoding).toBeUndefined();
    expect(formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("left lower eyelid only");
  });


  it("retains the left-ear target through a locative focus restriction", () => {
    const target = resolveBodySitePhrase("left ear")!;
    const parsed = parseSig("Instill 1 drop inside the left ear only daily");
    const restricted = parsed.meta.canonical.clauses[0].site;
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe("10547007");
    expect(target.coding?.code).toBeTruthy();
    expect(restricted?.spatialRelation?.targetCoding).toMatchObject({ code: target.coding!.code, system: target.coding!.system });
    expect(restricted?.spatialRelation?.targetText).toBe("left ear only");
    expect(resolveBodySitePhrase("inside painful left ear")?.spatialRelation?.targetCoding).toBeUndefined();
  });

  it("keeps the known internal route for a coded custom focused target without a route hint", () => {
    const coding = { system: "urn:clinic:site", code: "custom-left-ear", display: "Left ear" };
    const parsed = parseSig("Instill 1 drop inside the left ear only daily", {
      siteCodeMap: { "left ear": { coding } }
    });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Otic route"]);
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation?.targetCoding).toMatchObject(coding);
  });

  it("retains external-locative and registered finer-site route ownership", () => {
    const external = parseSig("Apply 0.2 g of cream outside the left ear only");
    expect(external.fhir.route?.coding?.[0]?.code).not.toBe(RouteCode["Otic route"]);
    const finer = parseSig("Apply 0.2 g of cream inside the left outer ear only", {
      siteCodeMap: { "left outer ear": {
        text: "left outer ear", routeHint: RouteCode["Topical route"]
      } }
    });
    expect(finer.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Topical route"]);
    expect(finer.meta.canonical.clauses[0].site?.spatialRelation?.targetText).toBe("left outer ear only");
    expect(finer.meta.canonical.clauses[0].site?.spatialRelation?.targetCoding).toBeUndefined();
  });
});


describe("review e082 registered site restriction fallback", () => {
  it.each([undefined, "where the clinic predicate applies"])("keeps a site when the provider returns %s", wording => {
    const original = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...original, bodySiteRestriction: () => wording });
      const site = resolveBodySitePhrase("skin where itchy")!;
      expect(site.displayText).toBe("skin " + (wording ?? "where itchy"));
      expect(site.restrictions?.[0].sourceText).toBe("where itchy");
      expect(site.restrictions?.[0].predicate.lemma).toBe("itching");
    } finally { registerInstructionActionLocaleAdapter(original); }
  });
});


describe("fresh spatial target labels", () => {
  it.each(["left ear canal", "ear canal"])("retains the supplied %s label beside its authored concept", targetText => {
    const relation = { relationText: "near", targetText, targetConcept: { text: "ear canal", id: "retained-target" } };
    const before = structuredClone(relation);
    const extension = buildBodySiteSpatialRelationExtension(relation)!;
    expect(extension.extension?.filter(child => child.url === "targetText"))
      .toHaveLength(targetText === relation.targetConcept.text ? 0 : 1);
    const row = { site: { extension: [extension] } };
    for (const site of [row.site, toFhirR5Dosages(toDosageDetails([row]))[0].site!]) {
      const reopened = parseBodySiteSpatialRelationExtension(site)!;
      expect(reopened.targetText).toBe(targetText);
      expect(reopened.targetConcept).toEqual(relation.targetConcept);
    }
    expect(relation).toEqual(before);
  });
});


describe("attributive site composition retains each registered locale", () => {
  it("fills Thai from the complete modifier split without replacing the English override", () => {
    const source = "Do not inject into bruised irritated scalp";
    const frames = bodySitePublic.parseInstructionActions(source, 0, { siteCodeMap: {
      "irritated scalp": { text: "irritated scalp", i18n: { en: "irritated scalp" } }
    } });
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ polarity: "negate", sourceText: source, predicate: { lemma: "inject" } });
    expect(frames[0].args?.find(arg => arg.role === "site")).toMatchObject({
      text: "bruised irritated scalp", i18n: {
        en: "bruised irritated scalp", th: "หนังศีรษะที่ช้ำและระคายเคือง"
      }
    });
  });

  it("keeps an exact registered full phrase ahead of modifier composition", () => {
    const i18n = { en: "the supplied scalp target", th: "หนังศีรษะตามที่ระบุ" };
    const frames = bodySitePublic.parseInstructionActions("Do not inject into bruised irritated scalp", 0, { siteCodeMap: {
      "bruised irritated scalp": { text: "bruised irritated scalp", i18n }
    } });
    expect(frames[0].args?.find(arg => arg.role === "site")?.i18n).toEqual(i18n);
  });
});


describe("reviewd548 precise site identity and modifiers", () => {
  const snomed = "http://snomed.info/sct";
  const unknownSystem = { extension: [{
    url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
  }] };
  it.each(["legacy", "explicit", "unknown"])("ranks recoverable bilateral identity without changing %s codings", kind => {
    const coding = { code: "40638003", ...(kind === "explicit" ? { system: snomed }
      : kind === "unknown" ? { _system: unknownSystem } : {}) };
    const site = { coding: [{ system: "urn:clinic:site", code: "clinic-both-eyes" }, coding] };
    const row: bodySitePublic.FhirDosage = {
      site, route: { coding: [{ system: snomed, code: "54485002" }] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: bodySitePublic.FhirPeriodUnit.Day } }
    };
    const course = bodySitePublic.importCanonicalCourse(row);
    for (const input of [row, course, bodySitePublic.projectCanonicalCourse(course).fhirNext]) {
      const before = JSON.stringify(input), projected = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
      expect(projected.site?.coding).toEqual(site.coding);
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(projected.site)).toBe(kind === "unknown" ? undefined : 2);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (kind === "unknown") expect(text).not.toContain("both eyes");
      else expect(text).toContain("both eyes");
      expect(bodySitePublic.calculateTotalUnits({ dosage: input, from: "2026-12-01T00:00:00Z",
        orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: bodySitePublic.FhirPeriodUnit.Day,
        context: { dosageForm: "eye drops, solution" } }).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["lower eyelid only", "only lower eyelid"])("retains the registered finer anatomy in %s", text => {
    const lookup = bodySitePublic.lookupBodySite(text)!;
    expect(lookup.text).toBe(text);
    expect(lookup.coding?.code).toBeUndefined();
    expect(lookup.spatialRelation).toMatchObject({
      relationText: "lower", targetText: "eyelid",
      targetCoding: { system: snomed, code: "80243003" }, sourceText: text
    });
    const parsed = bodySitePublic.parseSig("Apply 1 g to " + text + " daily");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const site = bodySitePublic.importCanonicalCourse(input).stages[0].administrations[0];
      expect(site.siteSpatialRelation?.targetCoding?.code).toBe("80243003");
      expect(site.target?.coding?.length ?? 0).toBe(0);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("only");
    }
  });
  it.each([
    ["40983000", "upper arm", "arm", "53120007"],
    ["368208006", "left upper arm", "left arm", "53120007:272741003=7771000"],
    ["368209003", "right upper arm", "right arm", "53120007:272741003=24028007"]
  ])("keeps the exact code-only label for %s distinct from broader arm wording", (code, label, alias, aliasCode) => {
    expect(bodySitePublic.getBodySiteText(code)).toBe(label);
    const lookup = bodySitePublic.lookupBodySite(alias)!;
    expect(lookup.coding?.code).toBe(aliasCode);
    expect(lookup.text).toBe(alias);
    const row = { site: { coding: [{ system: snomed, code }] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] };
    const course = bodySitePublic.importCanonicalCourse(row);
    for (const input of [row, course, bodySitePublic.projectCanonicalCourse(course).fhirNext])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(label);
    expect(bodySitePublic.getBodySiteText("302538001")).toBe("entire upper arm");
  });
  it.each(["left foot", "left foot only"])("applies focus to the selected anatomy: %s", selected => {
    const source = "Apply 1 g to foot only daily";
    const options = { siteCodeSelections: { text: "foot only", resolution: {
      text: selected, coding: { system: snomed, code: "22335008", display: "Left foot" }
    } } };
    const before = JSON.stringify(options), parsed = bodySitePublic.parseSig(source, options);
    expect(parsed.input).toBe(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const row = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
      expect(row.site?.text).toBe("left foot only");
      expect(row.site?.coding?.[0]).toMatchObject({ system: snomed, code: "22335008" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("left foot only");
    }
    expect(JSON.stringify(options)).toBe(before);
  });
  it.each([
    ["hand", "731077003", "85562004"],
    ["foot", "731036002", "56459004"]
  ])("realizes selected equivalent %s anatomy once while retaining authored focus and spatial facts", (whole, selectedCode, targetCode) => {
    const sourceSite = "back of " + whole + " only";
    const selectedSite = "dorsum of " + whole;
    const source = "Apply 1 g to " + sourceSite + " daily";
    const options = { siteCodeSelections: {
      text: sourceSite, resolution: { text: selectedSite,
        coding: { system: snomed, code: selectedCode, display: selectedSite } }
    } };
    const savedOptions = JSON.stringify(options);
    const parsed = bodySitePublic.parseSig(source, options);
    expect(parsed.input).toBe(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = bodySitePublic.importCanonicalCourse(input);
      const administration = course.stages[0].administrations[0];
      const row = bodySitePublic.projectCanonicalCourse(course).fhir[0];
      expect(row.site?.text).toBe(selectedSite + " only");
      expect(row.site?.coding?.[0]).toMatchObject({ system: snomed, code: selectedCode });
      expect(administration.siteSpatialRelation).toMatchObject({
        relationText: "back", targetCoding: { system: snomed, code: targetCode },
        sourceText: sourceSite
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply 1 g once daily to the " + selectedSite + " only.");
    }
    const stock = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: undefined });
      const fallback = bodySitePublic.parseSig(source, options);
      const saved = JSON.stringify(fallback);
      expect(resolveBodySitePhrase(sourceSite)?.nominalModifiers).toEqual(["only"]);
      for (const input of [
        fallback.meta.canonical.course!,
        JSON.parse(JSON.stringify(bodySitePublic.toFhirR5Dosages(fallback.fhir, fallback.course))),
        JSON.parse(JSON.stringify(fallback.fhirNext))
      ]) {
        const course = bodySitePublic.importCanonicalCourse(input);
        const row = bodySitePublic.projectCanonicalCourse(course).fhir[0];
        expect(row.site?.text).toBe(selectedSite + " only");
        expect(row.site?.coding?.[0]).toMatchObject({ system: snomed, code: selectedCode });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Apply 1 g once daily to the " + selectedSite + " only.");
        expect(course.instruction).toBe(source);
        expect(course.stages[0].administrations[0].siteSpatialRelation?.sourceText).toBe(sourceSite);
      }
      expect(JSON.stringify(fallback)).toBe(saved);
    } finally { registerInstructionActionLocaleAdapter(stock); }
    expect(JSON.stringify(options)).toBe(savedOptions);
  });
  it.each([
    ["abdomen", "Use 1 g around the abdomen."],
    ["around the abdomen", "Use 1 g around the abdomen."],
    ["skin", "Use 1 g to the skin around the abdomen."]
  ])("resolves a code-only spatial target beside %s once", (text, expected) => {
    const marker = bodySitePublic.buildBodySiteSpatialRelationExtension({
      relationText: "around", targetCoding: { system: snomed, code: "302553009" }
    })!;
    const row = { site: { text, extension: [marker] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] };
    const course = bodySitePublic.importCanonicalCourse(row);
    for (const input of [row, course, bodySitePublic.projectCanonicalCourse(course).fhirNext]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(expected);
      expect(bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0].site?.extension).toContainEqual(marker);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("review5564 selected anatomy and localized focus", () => {
  const snomed = "http://snomed.info/sct";

  it.each([
    ["Clean the left eye only", "ตาซ้ายเท่านั้น", "1290031003"],
    ["Clean the right eye only", "ตาขวาเท่านั้น", "1290032005"],
    ["Clean the left eye", "ตาซ้าย", "1290031003"]
  ])("retains the exact Thai site restriction on the action: %s", (source, target, code) => {
    const actions = bodySitePublic.parseInstructionActions(source);
    const graph = { sourceText: source, sourceLocale: "en", actions };
    const site = actions[0].args.find(argument => argument.role === bodySitePublic.AdviceArgumentRole.Site)!;
    expect(site.i18n?.th).toBe(target);
    expect(site.coding).toMatchObject({ system: snomed, code });
    expect(bodySitePublic.realizeInstructionGraph(graph, "th")).toBe("ทำความสะอาด" + target);
    const parsed = bodySitePublic.parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain("ทำความสะอาด" + target + ".");
      if (!source.endsWith("only")) expect(text).not.toContain("เท่านั้น");
    }
  });

  it("dispatches modified site wording through the registered locale capability", () => {
    const stock = getInstructionActionLocaleAdapter("th");
    registerInstructionActionLocaleAdapter({ ...stock,
      bodySiteNominalModifiers: (head, modifiers) => head + " [" + modifiers.join(", ") + "]"
    });
    try {
      const source = "Clean the left eye only";
      const actions = bodySitePublic.parseInstructionActions(source);
      expect(bodySitePublic.realizeInstructionGraph({ sourceText: source, sourceLocale: "en", actions }, "th"))
        .toBe("ทำความสะอาดตาซ้าย [only]");
      expect(composeBodySiteNominalModifiers("ตาซ้าย", ["only"])).toBe("ตาซ้าย [only]");
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: undefined });
      expect(composeBodySiteNominalModifiers("ตาซ้าย", ["only"])).toBeUndefined();
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it("retains inherited side and selected focus without the modifier wording capability", () => {
    const source = "Apply 1 g to left hand twice daily";
    const options = { siteCodeSelections: {
      text: "left hand", resolution: { text: "hand only", coding: { system: snomed, code: "85562004" } }
    } };
    const savedOptions = JSON.stringify(options), stock = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: undefined });
      const parsed = bodySitePublic.parseSig(source, options), saved = JSON.stringify(parsed);
      expect(parsed.input).toBe(source);
      for (const input of [
        parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(bodySitePublic.toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))
      ]) {
        const before = JSON.stringify(input), course = bodySitePublic.importCanonicalCourse(input);
        const row = bodySitePublic.projectCanonicalCourse(course).fhir[0];
        expect(course.instruction).toBe(source);
        expect(row.site?.text).toBe("left hand only");
        expect(row.site?.coding).toEqual([{ system: snomed, code: "85562004" }]);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Apply 1 g twice daily to the left hand only.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("มือซ้ายเท่านั้น");
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(savedOptions);
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it("retains authored focus beside selected Thai anatomy without the modifier capability", () => {
    const source = "Instill 1 drop in the left eye only at bedtime";
    const options = { siteCodeSelections: { text: "left eye only", resolution: {
      text: "ตาซ้าย", coding: { system: snomed, code: "1290031003" }
    } } };
    const savedOptions = JSON.stringify(options), stock = getInstructionActionLocaleAdapter("th");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: undefined });
      const parsed = bodySitePublic.parseSig(source, options), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(bodySitePublic.toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = bodySitePublic.importCanonicalCourse(input);
        const row = bodySitePublic.projectCanonicalCourse(course).fhir[0];
        expect(course.instruction).toBe(source);
        expect(row.site?.text).toContain("only");
        expect(row.site?.coding?.[0]).toMatchObject({ system: snomed, code: "1290031003" });
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
        expect(row.timing?.repeat?.when).toEqual(["HS"]);
        for (const locale of ["en", "th"]) {
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toMatch(/only|เท่านั้น/u);
        }
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(savedOptions);
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it.each([
    ["entire left hand", "hand", "85562004", "entire left hand", "มือซ้าย"],
    ["entire right foot", "foot", "56459004", "entire right foot", "เท้าขวา"],
    ["left hand only", "hand", "85562004", "left hand only", "มือซ้ายเท่านั้น"],
    ["right foot only", "foot", "56459004", "right foot only", "เท้าขวาเท่านั้น"],
    ["left hand", "hand", "85562004", "left hand", "มือซ้าย"],
    ["left hand only", "entire hand", "85562004", "entire left hand only", "มือซ้าย"],
    ["entire left hand", "right hand", "78791008", "entire right hand", "มือขวา"],
    ["left hand only", "foot", "56459004", "foot only", "เท้าเท่านั้น"]
  ])("preserves authored side without replacing selected anatomy: %s -> %s",
    (sourceSite, selected, code, expected, thaiSite) => {
      const source = "Apply 1 g to " + sourceSite + " twice daily";
      const parsed = bodySitePublic.parseSig(source, { siteCodeSelections: {
        text: sourceSite, resolution: { text: selected, coding: { system: snomed, code } }
      } });
      expect(parsed.input).toBe(source);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const row = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
        expect(row.site?.text).toBe(expected);
        expect(row.site?.coding).toEqual([{ system: snomed, code }]);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Apply 1 g twice daily to the " + expected + ".");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain(thaiSite);
      }
    });
});


describe("selected anatomical wording replaces source-derived translations", () => {
  it("retains complete selected provider wording with the authored focus and source", () => {
    const source = "Apply 1 g to entire left hand twice daily";
    const selectedThai = "บริเวณมือขวาทั้งหมดตามคำแนะนำ";
    const parsed = bodySitePublic.parseSig(source, { siteCodeSelections: {
      text: "entire left hand", resolution: { text: "right hand",
        coding: { system: "http://snomed.info/sct", code: "78791008" }, i18n: { th: selectedThai } }
    } });
    const original = JSON.stringify(parsed);
    const translatedRow = canonicalToFhir(parsed.meta.canonical.clauses[0], undefined,
      { includeTranslationExtensions: true });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify([translatedRow])),
      JSON.parse(JSON.stringify(toDosageDetails([translatedRow])))]) {
      const row = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
      expect(row.site?.text).toBe("entire right hand");
      expect(row.site?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "78791008" });
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain(selectedThai);
      expect(thai).not.toContain("มือซ้าย");
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("selected site translation authority", () => {
  it.each([
    { site: "left hand", selected: "left hand", code: "85151006", expected: "left hand" },
    { site: "entire left hand", selected: "left hand", code: "85151006", expected: "entire left hand" },
    { site: "entire left hand", selected: "right hand", code: undefined, expected: "entire right hand" },
    { site: "left hand only", selected: "left hand", code: undefined, expected: "left hand only" }
  ])("retains complete supplied wording beside selected anatomy and authored focus: $site -> $selected / $code",
    ({ site, selected, code, expected }) => {
      const source = "Apply 1 g to " + site + " twice daily";
      const selectedThai = "บริเวณที่คลินิกระบุสำหรับผู้ป่วย";
      const parsed = bodySitePublic.parseSig(source, { siteCodeSelections: { text: site, resolution: {
        text: selected, ...(code ? { coding: { system: "http://snomed.info/sct", code } } : {}),
        i18n: { th: selectedThai }
      } } });
      const original = JSON.stringify(parsed);
      const translatedRow = canonicalToFhir(parsed.meta.canonical.clauses[0], undefined, { includeTranslationExtensions: true });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify([translatedRow])),
        JSON.parse(JSON.stringify(toDosageDetails([translatedRow])))]) {
        const before = JSON.stringify(input);
        const row = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
        expect(row.site?.text).toBe(expected);
        expect(row.site?.coding?.[0]?.code).toBe(code);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai.split(selectedThai)).toHaveLength(2);
        expect(thai).not.toContain("มือ");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(expected);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.input).toBe(source);
      expect(JSON.stringify(parsed)).toBe(original);
    });
});

describe("shared-head complementary anatomical sites", () => {
  it.each([
    ["left and right eyes", "40638003"],
    ["right and left eyes", "40638003"],
    ["left and right ear", "34338003"],
    ["right and left ears", "34338003"],
    ["left and right knees", "36701003"],
    ["left and right index fingers",
      bodySitePublic.buildSnomedBodySiteLateralityPostcoordinationCode(
        "83738005", bodySitePublic.SNOMED_CT_BILATERAL_QUALIFIER_CODE)]
  ])("resolves the complete shared anatomical head: %s", (text, code) => {
    const resolved = resolveBodySitePhrase(text);
    expect(resolved?.coding?.code).toBe(code);
    expect(bodySitePublic.getBodySiteAdministrationTargetCount({
      text: resolved?.displayText, coding: { ...resolved!.coding, code: resolved!.coding!.code! }
    })).toBe(2);
    expect(resolved?.lookupCanonical).toBe(text);
  });

  it.each([
    "left or right eyes",
    "left and left eyes",
    "left and both eyes",
    "left and right ocular targets",
    "left and right eyes nearby",
    "left eye and right ears"
  ])("retains a noncomplementary or incomplete phrase without bilateral identity: %s", text => {
    const resolved = resolveBodySitePhrase(text);
    expect(resolved?.coding).toBeUndefined();
    expect(resolved?.definition?.administrationTargetCount).toBeUndefined();
    expect(resolved?.lookupCanonical).toBe(text);
  });

  it("preserves an exact configured whole-phrase definition", () => {
    const resolved = resolveBodySitePhrase("left and right eyes", {
      "left and right eyes": {
        text: "selected ocular area",
        coding: { system: "urn:test:anatomy", code: "configured" },
        administrationTargetCount: 3
      }
    });
    expect(resolved?.coding).toMatchObject({ system: "urn:test:anatomy", code: "configured" });
    expect(resolved?.definition?.administrationTargetCount).toBe(3);
    expect(resolved?.displayText).toBe("selected ocular area");
  });

  it.each([
    ["eyes", "eye drops, solution"],
    ["ears", "ear drops, solution"]
  ])("retains typed bilateral membership through parsed and fresh-wire %s", (head, dosageForm) => {
    const source = "Instill 1 drop in the left and right " + head + " at 08:00 daily for 2 days";
    const parsed = bodySitePublic.parseSig(source);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const row = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(dosage)).fhir[0];
      expect(row.site?.text).toBe("both " + head);
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(row.site)).toBe(2);
      expect(bodySitePublic.calculateTotalUnits({
        dosage, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: bodySitePublic.FhirPeriodUnit.Day, context: { dosageForm }
      }).totalUnits).toBe(4);
    }
    expect(parsed.input).toBe(source);
  });
});

describe("registered bilateral identity before provider realization", () => {
  it.each([
    ["left and right eye", "40638003"],
    ["right and left ear", "34338003"],
    ["left and right knee", "36701003"],
    ["left and right index finger",
      bodySitePublic.buildSnomedBodySiteLateralityPostcoordinationCode(
        "83738005", bodySitePublic.SNOMED_CT_BILATERAL_QUALIFIER_CODE)]
  ])("keeps the semantic identity of %s when laterality wording changes", (text, code) => {
    const original = getInstructionActionLocaleAdapter("en");
    registerInstructionActionLocaleAdapter({ ...original,
      bodySiteLaterality: (head, side) => side === "both"
        ? "right and left " + head : original.bodySiteLaterality!(head, side)
    });
    try {
      const resolved = resolveBodySitePhrase(text)!;
      expect(resolved.coding?.code).toBe(code);
      expect(resolved.lookupCanonical).toBe(text);
      expect(bodySitePublic.getBodySiteAdministrationTargetCount({
        text: resolved.displayText, coding: { ...resolved!.coding, code: resolved!.coding!.code! }
      })).toBe(2);
      const source = { site: { text }, doseAndRate: [{ doseQuantity: { value: 1, unit: "pump" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: bodySitePublic.FhirPeriodUnit.Day } } };
      const before = JSON.stringify(source);
      const native = bodySitePublic.importCanonicalCourse(source);
      const projected = bodySitePublic.projectCanonicalCourse(native);
      for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
        const recovered = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0].site;
        expect(bodySitePublic.getBodySiteAdministrationTargetCount(recovered)).toBe(2);
        expect(bodySitePublic.calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: bodySitePublic.FhirPeriodUnit.Day,
          from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(2);
      }
      expect(JSON.stringify(source)).toBe(before);
    } finally { registerInstructionActionLocaleAdapter(original); }
  });
});


describe("paired anatomy retains focused heads and registration changes", () => {
  it.each([
    ["left and right eyes only", "40638003"],
    ["right and left eye only", "40638003"],
    ["only left and right eyes", "40638003"],
    ["left and right ears only", "34338003"],
    ["left and right knees only", "36701003"]
  ])("keeps bilateral identity, quantity and focus for %s", (text, code) => {
    const resolved = resolveBodySitePhrase(text)!;
    expect(resolved.coding?.code).toBe(code);
    expect(resolved.nominalModifiers).toEqual(["only"]);
    expect(bodySitePublic.getBodySiteAdministrationTargetCount(text)).toBe(2);
    const source: bodySitePublic.FhirDosage = {
      site: { text, coding: [resolved.coding!] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: bodySitePublic.FhirPeriodUnit.Day } }
    };
    const saved = JSON.stringify(source);
    const native = bodySitePublic.importCanonicalCourse(source);
    const projected = bodySitePublic.projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      expect(bodySitePublic.formatSig(input, "long", { locale: "en" })).toContain("only");
      const row = bodySitePublic.projectCanonicalCourse(bodySitePublic.importCanonicalCourse(input)).fhir[0];
      expect(row.site?.coding?.[0].code).toBe(code);
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(row.site)).toBe(2);
      expect(row.doseAndRate?.[0].doseQuantity).toEqual({ value: 1, unit: "drop" });
      expect(bodySitePublic.calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: bodySitePublic.FhirPeriodUnit.Day,
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(2);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps single-side, disjunctive and exact configured focused heads distinct", () => {
    expect(resolveBodySitePhrase("left eye only")?.coding?.code).toBe("1290031003");
    expect(bodySitePublic.getBodySiteAdministrationTargetCount("left eye only")).toBeUndefined();
    expect(resolveBodySitePhrase("left or right eye only")?.coding?.code).not.toBe("40638003");
    expect(bodySitePublic.getBodySiteAdministrationTargetCount("left or right eye only")).toBeUndefined();
    const selected = resolveBodySitePhrase("left and right eyes only", {
      "left and right eyes only": { text: "selected ocular area", coding: { system: "urn:clinic:site", code: "selected" },
        administrationTargetCount: 3 }
    });
    expect(selected?.coding).toEqual({ system: "urn:clinic:site", code: "selected" });
    expect(selected?.definition?.administrationTargetCount).toBe(3);
    expect(selected?.displayText).toBe("selected ocular area");
  });

  it("recomputes warmed target counts after advice coordination registration and restoration", () => {
    const text = "left plus right eye";
    const original = getAdviceLocaleAdapter("en");
    expect(bodySitePublic.getBodySiteAdministrationTargetCount(text)).toBeUndefined();
    try {
      registerAdviceLocaleAdapter({ ...original, siteCoordination: input => input === text
        ? { left: "left", connector: "and", right: "right eye" }
        : original.siteCoordination?.(input) });
      expect(resolveBodySitePhrase(text)?.coding?.code).toBe("40638003");
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(text)).toBe(2);
      expect(bodySitePublic.getBodySiteAdministrationTargetCount(text)).toBe(2);
    } finally { registerAdviceLocaleAdapter(original); }
    expect(bodySitePublic.getBodySiteAdministrationTargetCount(text)).toBeUndefined();
  });
});


describe("body-site code label lookup", () => {
  it("retains stock precedence and independent custom-map labels", () => {
    const coding = { system: "urn:clinic:site", code: "TARGET" };
    const first = {
      "Clinic Region": { coding },
      later: { coding, text: "later alias" }
    };
    const second = { selected: { coding, text: "selected clinic region" } };
    expect(getBodySiteText(coding, { siteCodeMap: first })).toBe("clinic region");
    expect(getBodySiteText(coding, { siteCodeMap: second })).toBe("selected clinic region");
    expect(getBodySiteText(coding, { siteCodeMap: first })).toBe("clinic region");
    for (const [code, text] of [["723979003", "left buttock"], ["40983000", "upper arm"]]) {
      expect(getBodySiteText(code, { siteCodeMap: {
        clinic: { coding: { code }, text: "clinic alias" }
      } })).toBe(text);
    }
  });

  it("preserves coding systems and fallback resolver wording", () => {
    const coding = { system: "urn:clinic:site", code: "723979003" };
    expect(getBodySiteText(coding)).toBeUndefined();
    expect(getBodySiteText(coding, { siteCodeMap: {
      clinic: { coding, text: "clinic region" }
    } })).toBe("clinic region");
    const unknownSystem = { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    }] };
    expect(getBodySiteText({ code: "723979003", _system: unknownSystem })).toBeUndefined();
    expect(getBodySiteText(coding, { siteTextResolvers: request =>
      request.originalCoding.system === "urn:clinic:site" ? "selected label" : undefined
    })).toBe("selected label");
    expect(getBodySiteText("723979003", { siteTextResolvers: () => "selected label" })).toBe("left buttock");
  });
});

describe("complete unresolved anatomical nominal ownership", () => {
  it("does not select a lone modifier from a governed unknown anatomical phrase", () => {
    const source = "Apply a thin ribbon of ointment to the lower conjunctival sac of the left eye at bedtime";
    const phrase = "lower conjunctival sac of the left eye";
    const parsed = parseNativeSig(source), snapshot = JSON.stringify(parsed);
    const outputs: Array<{ en: string; th: string }> = [];
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      if (rows[0].site) {
        expect(rows[0].site.text).toContain(phrase);
        expect(rows[0].site.coding ?? []).toHaveLength(0);
      }
      expect(rows[0].timing?.repeat?.when).toEqual(["HS"]);
      expect(rows[0].doseAndRate).toBeUndefined();
      const action = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find(frame => frame.predicate.lemma === "apply");
      const manner = action?.args.find(argument => argument.role === "manner");
      expect(manner).toMatchObject({
        conceptId: "thin-ribbon-manner", coding: {
          system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
          code: "thin-ribbon-manner"
        }
      });
      expect(manner?.quantity).toBeUndefined();
      expect(action?.args.find(argument => argument.role === "site")?.text).toContain(phrase);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      for (const text of [en, th]) {
        expect(text.toLowerCase().split(phrase)).toHaveLength(2);
        expect(text).not.toContain("to the lower;");
      }
      expect(en).toContain("Apply ointment in a thin ribbon");
      expect(th).toContain("ทาขี้ผึ้งเป็นแถบบางๆ");
      expect(en).not.toContain(". Thin ribbon.");
      expect(th).not.toContain("Thin ribbon");
      outputs.push({ en, th });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(outputs[1]).toEqual(outputs[0]);
    expect(outputs[2]).toEqual(outputs[0]);
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});


describe("FULL6208297780 complete symptom before route", () => {
  it.each([
    [false, "Apply 1 g to eczema topically twice daily"],
    [true, "Apply 1 g to eczema topically twice daily"],
    [false, "Apply 1 g to eczema twice daily"]
  ] as const)("keeps the complete selected nominal with whole provider=%s: %s", (provider, source) => {
    const coding = { system: "urn:clinic:site", code: "COMPLETE" };
    const parsed = parseNativeSig(source, provider ? { siteCodeMap: {
      "eczema topically": { text: "clinic selected complete site", coding }
    } } : undefined), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.site?.text).toBe(provider ? "clinic selected complete site" : "eczema");
      expect(row.site?.coding ?? []).toEqual(provider ? [coding] : []);
      expect(row.route?.coding?.[0].code).toBe(RouteCode["Topical route"]);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(provider ? "clinic selected complete site" : "eczema");
        expect(text).not.toContain("eczema topically");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("complete unresolved anatomical nominal ownership", () => {

it.each([false, true])("retains a complete known symptom as a governed Site with provider=%s", provider => {
    const source = "Apply 1 g to eczema twice daily";
    const requests: string[] = [];
    const coding = { system: "urn:clinic:site", code: "ECZEMA", display: "Clinic eczema site" };
    const parsed = parseNativeSig(source, provider ? {
      siteCodeResolvers: request => {
        requests.push(request.canonical);
        return request.canonical === "eczema" ? { text: "clinic eczema site", coding } : undefined;
      }
    } : undefined), original = JSON.stringify(parsed);
    if (provider) expect(requests).toContain("eczema");
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      if (provider) expect(rows[0].site?.coding).toContainEqual(coding);
      else {
        expect(rows[0].site?.text).toBe("eczema");
        expect(rows[0].site?.coding ?? []).toHaveLength(0);
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain("eczema");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("Thai selected anatomical head keeps its modifiers", () => {
  const r5: bodySitePublic.FhirDosage[] = [{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":bodySitePublic.FhirPeriodUnit.Day}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}];
  const r6: bodySitePublic.FhirR6DosageInstruction = {"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"concept":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}}]}]};
  for (const label of ["hand", "Hand"]) for (const available of [true, false]) {
    it(`retains focus with supplied head ${label} and modifier capability=${available}`, () => {
      const original = getInstructionActionLocaleAdapter("th");
      registerInstructionActionLocaleAdapter({ ...original,
        bodySiteNominalModifiers: available ? (head, modifiers) => `[${modifiers.join(", ")}] ${head}` : undefined
      });
      try {
        const source = structuredClone(r5), wire = structuredClone(r6);
        source[0].site!._text!.extension![0].extension![1].valueString = label;
        wire.step![0].component![0].site!.concept!._text!.extension![0].extension![1].valueString = label;
        for (const input of [bodySitePublic.importCanonicalCourse(source), source, wire]) {
          const before = structuredClone(input), course = bodySitePublic.importCanonicalCourse(input);
          const member = course.stages[0].administrations[0];
          expect(member.target).toMatchObject({ text: "hand only", coding: [{ code: "85562004" }] });
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
          for (const style of ["short", "long"] as const) {
            const text = bodySitePublic.formatSig(input, style, { locale: "th", realizationMode: "normalized" });
            expect(text).toContain(available ? `[only] ${label}` : "hand only");
            expect(text.split("only")).toHaveLength(2);
            expect(bodySitePublic.formatSig(input, style, { locale: "en", realizationMode: "normalized" }))
              .toContain("the hand only");
          }
          expect(input).toStrictEqual(before);
        }
      } finally { registerInstructionActionLocaleAdapter(original); }
    });
  }
  it.each(["hand only", "clinic treatment area", "เฉพาะบริเวณมือ"])("retains a complete supplied site translation: %s", label => {
    const input = structuredClone(r5);
    input[0].site!._text!.extension![0].extension![1].valueString = label;
    const before = structuredClone(input);
    for (const style of ["short", "long"] as const) {
      expect(bodySitePublic.formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(label);
    }
    expect(input).toStrictEqual(before);
  });
});

it("keeps anatomical placement with a bare coded target across dosage projections", () => {
  for (const text of [undefined, "left ear canal"]) for (const display of ["opening of the left ear canal", "left ear canal opening", "opening of the left external auditory canal"]) {
    const source = { site: { text, coding: [{ system: "http://snomed.info/sct", code: "368588007", display,
      _display: bodySitePublic.withPrimitiveTranslation(undefined, "th", "ปากช่องหูซ้าย") }] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
    const projected = projectCanonicalCourse(importCanonicalCourse(source));
    for (const input of [source, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(display);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ปากช่องหูซ้าย");
    }
  }
});

it("uses the active laterality provider for a bilateral nominal with a registered plural", async () => {
  const original = getInstructionActionLocaleAdapter("en");
  const coding = { system: "http://snomed.info/sct", code: "731075006:272741003=51440002" };
  expect(getBodySiteText(coding)).toBe("both soles");
  try {
    registerInstructionActionLocaleAdapter({ ...original,
      bodySiteLaterality: (text, side) => side === "both" ? "each " + text : text });
    expect(getBodySiteText(coding)).toBe("each sole of foot");
    expect(await bodySitePublic.getBodySiteTextAsync(coding)).toBe("each sole of foot");
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
  expect(getBodySiteText(coding)).toBe("both soles");
});
