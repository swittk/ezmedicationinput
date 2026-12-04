import { realizeInstructionAction } from "../src/instruction-graph";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter, hasRegisteredAdviceWording } from "../src/advice-locale-adapter";
import { describe, expect, it } from "vitest";
import {
  parseSig, formatSig, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses, evaluateMedicationCondition,
  getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  parseInstructionActions, AdviceArgumentRole
} from "../src/index";
import { resolveBodySitePhrase } from "../src/body-site-grammar";
import { buildBodySiteSpatialRelationExtension, sameBodySiteSpatialRelation } from "../src/body-site-spatial";
import { resolveBodySiteSpatialTargetText, bodySiteSelectionIncludes } from "../src/body-site-target";
import { buildTranslationPrimitiveElement } from "../src/fhir-translations";
import { getBodySiteText } from "../src/body-site-lookup";
const snomed = "http://snomed.info/sct";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = (source: string, options?: Parameters<typeof parseSig>[1]) => {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext)];
};
const query = {
  orderedAt: "2027-01-31T00:00:00Z", from: "2027-01-31T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};

describe("medication dosage-form withholding", () => {
  it.each(["tablet", "capsule", "dose"])("binds a %s nominal to the medication", nominal => {
    const form = nominal === "capsule" ? "capsule" : "tablet";
    const source = "Take 1 " + form + " daily, but skip the " + nominal + " if vomiting";
    for (const input of forms(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "state", name: "vomiting" }
      });
      for (const vomiting of [true, false]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { vomiting });
        expect(calculateTotalUnits({
          ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition
        })).toMatchObject({ totalUnits: vomiting ? 0 : 1, unit: form === "capsule" ? "cap" : "tab" });
        expect(nextDueDoses(input, { ...query, limit: 1, evaluateCondition }))
          .toEqual(vomiting ? [] : ["2027-01-31T08:00:00+00:00"]);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("keeps a held physical syringe independent of medication", () => {
    for (const input of forms("Take 1 tablet daily, but hold the syringe if vomiting")) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d",
        evaluateCondition: () => false })).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("syringe");
    }
  });
});

describe("calendar interval retention during anatomical condition selection", () => {
  it.each(["", "; skip the left eye dose if dizzy"])("keeps the authored one-month onset%s", condition => {
    const source = "Instill 1 drop in both eyes daily; after 1 month, instill 2 drops in both eyes daily" + condition;
    for (const input of forms(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[1].start).toMatchObject({
        anchor: "treatment-start", displacement: { value: 1, unit: "mo" }
      });
      const evaluateCondition = (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(predicate, { dizzy: false });
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition }))
        .toMatchObject({ totalUnits: 2, unit: "drop" });
      expect(calculateTotalUnits({ ...query, from: "2027-02-28T00:00:00Z", dosage: input,
        durationValue: 1, durationUnit: "d", evaluateCondition })).toMatchObject({ totalUnits: 4, unit: "drop" });
      expect(nextDueDoses(input, { ...query, from: "2027-02-28T00:00:00Z", limit: 1, evaluateCondition }))
        .toEqual(["2027-02-28T08:00:00+00:00"]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("general limbs and explicit limb-segment anatomy", () => {
  it.each([
    ["arm", "53120007", "แขน"],
    ["left arm", "53120007:272741003=7771000", "แขนซ้าย"],
    ["right arm", "53120007:272741003=24028007", "แขนขวา"],
    ["both arms", "53120007:272741003=51440002", "แขนทั้งสองข้าง"],
    ["upper arm", "40983000", "ต้นแขน"],
    ["left upper arm", "368208006", "ต้นแขนซ้าย"],
    ["right upper arm", "368209003", "ต้นแขนขวา"],
    ["both upper arms", "69273007", "ต้นแขนทั้งสองข้าง"],
    ["leg", "61685007", "ขา"],
    ["left leg", "61685007:272741003=7771000", "ขาซ้าย"],
    ["right leg", "61685007:272741003=24028007", "ขาขวา"],
    ["both legs", "61685007:272741003=51440002", "ขาทั้งสองข้าง"],
    ["lower leg", "362793004", "ขาท่อนล่าง"],
    ["left lower leg", "213384005", "ขาท่อนล่างซ้าย"],
    ["right lower leg", "213289002", "ขาท่อนล่างขวา"],
    ["both lower legs", "40927001", "ขาท่อนล่างทั้งสองข้าง"]
  ])("retains %s without narrowing its anatomy", (site, code, thai) => {
    for (const input of forms("Apply 1 g to " + site + " daily")) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].target?.coding?.some(c => c.code === code)).toBe(true);
      expect(course.stages[0].administrations[0].target?.text).toBe(site);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(site);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "g" });
    }
  });
  it("keeps explicit limb-segment reverse labels", () => {
    expect(getBodySiteText({ system: snomed, code: "40983000" })).toBe("upper arm");
    expect(getBodySiteText({ system: snomed, code: "362793004" })).toBe("lower leg");
  });
});

describe("retained spatial target meaning", () => {
  const coding = { system: snomed, code: "22335008" };
  const relation = (text: string) => ({
    relationText: "above", targetText: "foot", targetCoding: coding,
    targetConcept: { text, coding: [coding] }
  });
  const row = (text: string) => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
    site: { extension: [buildBodySiteSpatialRelationExtension(relation("left foot"))!] },
    asNeededBoolean: true, asNeededFor: [{
      text: "pain", coding: [{ system: snomed, code: "22253000" }],
      extension: [buildBodySiteSpatialRelationExtension(relation(text))!]
    }]
  });
  it.each(["left foot", "left heel"])("retains the independently supplied %s reason target", target => {
    const input = row(target), before = fresh(input);
    const course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
    for (const value of [input, course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const text = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("left foot");
      if (target === "left heel") expect(text).toContain("left heel");
      else expect(text.split("left foot")).toHaveLength(2);
      const thai = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("เหนือเท้าซ้าย");
      if (target === "left heel") expect(thai).toContain("ส้นเท้าซ้าย");
      else expect(thai.split("เท้าซ้าย")).toHaveLength(2);
    }
    expect(projected.fhir[0].site).toEqual(input.site);
    expect(projected.fhir[0].asNeededFor).toEqual(input.asNeededFor);
    expect(input).toEqual(before);
  });
  it("lets the rendering owner prove equivalent resolved target labels", () => {
    expect(sameBodySiteSpatialRelation(relation("left foot"), relation("foot"), resolveBodySiteSpatialTargetText))
      .toBe(true);
    expect(sameBodySiteSpatialRelation(relation("left foot"), relation("left heel"), resolveBodySiteSpatialTargetText))
      .toBe(false);
  });
  it("reads the requested primitive translation without changing either carrier", () => {
    const targetConcept = { text: "talon gauche",
      _text: buildTranslationPrimitiveElement({ en: "left heel", th: "ส้นเท้าซ้าย" }) };
    const spatial = { relationText: "above", targetText: targetConcept.text, targetConcept };
    expect(resolveBodySiteSpatialTargetText({ relationText: "above", targetConcept }, "th"))
      .toBe("ส้นเท้าซ้าย");
    expect(resolveBodySiteSpatialTargetText({ relationText: "above", targetConcept,
      targetCoding: { system: "urn:clinic:site", code: "selected", display: "selected clinical site" }
    }, "th")).toBe("selected clinical site");
    const input = { site: { extension: [buildBodySiteSpatialRelationExtension(spatial)!] } };
    const before = fresh(input), course = importCanonicalCourse(input);
    for (const source of [course, importCanonicalCourse(fresh(projectCanonicalCourse(course).fhirNext))]) {
      const target = source.stages[0].administrations[0].siteSpatialRelation!;
      expect(resolveBodySiteSpatialTargetText(target)).toBe("talon gauche");
      expect(resolveBodySiteSpatialTargetText(target, "en-US")).toBe("left heel");
      expect(resolveBodySiteSpatialTargetText(target, "th")).toBe("ส้นเท้าซ้าย");
      expect(resolveBodySiteSpatialTargetText(target, "de")).toBe("talon gauche");
    }
    expect(projectCanonicalCourse(course).fhir[0].site).toEqual(input.site);
    expect(input).toEqual(before);
    expect(resolveBodySiteSpatialTargetText({ ...spatial, targetText: "left foot" }, "en")).toBe("left foot");
    expect(resolveBodySiteSpatialTargetText({
      relationText: "above", targetText: "left heel",
      targetConcept: { text: "foot", _text: buildTranslationPrimitiveElement({ en: "foot", th: "เท้า" }) }
    }, "th")).toBe("left heel");
  });
});

describe("provider-owned complete site restriction wording", () => {
  it("keeps the parsed predicate separate from a complete provider phrase", () => {
    const original = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...original, bodySiteRestriction: () => "on tender areas" });
      const site = resolveBodySitePhrase("skin where the area is tender")!;
      expect(site.displayText).toBe("skin on tender areas");
      expect(site.features.qualifier?.i18n?.en).toBe("the area is tender");
      expect(site.restrictions?.[0].predicate.text).toBe("the area is tender");
      expect(site.restrictions?.[0].sourceText).toBe("where the area is tender");
      expect(resolveBodySitePhrase("skin where itchy")!.features.qualifier?.i18n?.en).toBe("itchy");
    } finally { registerInstructionActionLocaleAdapter(original); }
  });
});

describe("stock lateral members of a supplied bilateral site", () => {
  it.each([
    ["wrist", "8205005", "5951000", "9736006"],
    ["hip", "29836001", "287679003", "287579007"],
    ["hand", "85562004", "85151006", "78791008"],
    ["forearm", "14975008", "66480008", "64262003"]
  ])("binds the selected left %s without withholding its right member", (name, base, left, right) => {
    const site = "both " + name + "s";
    const target = { text: site, coding: { system: snomed, code: base + ":272741003=51440002" },
      administrationTargetCount: 2 };
    const source = "Apply 1 patch to " + site + " at 08:00 daily; skip the left " + name + " dose on Fridays";
    for (const input of forms(source, { siteCodeMap: { [site]: target } })) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.find(a => a.target?.coding?.some(c => c.code === left))?.excludedWeekdays).toContain("fri");
      expect(members.find(a => a.target?.coding?.some(c => c.code === right))?.excludedWeekdays ?? []).not.toContain("fri");
      for (const [date, total] of [["2027-01-01", 1], ["2027-01-02", 2]] as const)
        expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
          from: date + "T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit: "patch" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const member = { text: "left " + name, coding: { system: snomed, code: left } };
    expect(bodySiteSelectionIncludes({ ...target, coding: { system: snomed, code: base } }, member)).toBe(true);
    expect(bodySiteSelectionIncludes({ ...target, administrationTargetCount: 3 }, member)).toBe(false);
    expect(bodySiteSelectionIncludes({ ...target, coding: { system: "urn:clinic:site", code: target.coding.code } }, member)).toBe(false);
  });
});

describe("authored metric total under selective anatomical withholding", () => {
  it.each(["2", "2-4"])("retains the unsplit %s g total and complete unresolved selector", amount => {
    const source = "Apply " + amount + " g to both knees daily; skip the left knee dose if dizzy";
    const parsed = parseSig(source), clauses = parsed.meta.canonical.clauses;
    expect(clauses).toHaveLength(1);
    expect(clauses[0].site?.coding?.code).toBe("36701003");
    expect(clauses[0].administrationTargetGroup).toBeUndefined();
    expect(clauses[0].dose).toMatchObject(amount === "2"
      ? { value: 2, unit: "g" } : { range: { low: 2, high: 4 }, unit: "g" });
    expect(clauses[0].clinicalAdjuncts?.condition).toBeUndefined();
    expect(clauses[0].clinicalAdjuncts?.conditionTarget).toMatchObject({
      allocationUnresolved: true, site: { coding: { code: "82169009" } },
      condition: { kind: "not", condition: { kind: "state", name: "dizzy" } }
    });
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("left knee");
  });

  it("keeps independently authored per-site amounts executable", () => {
    const source = "Apply 2 g to the left knee daily and 3 g to the right knee daily; skip the left knee dose if dizzy";
    for (const input of forms(source)) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { dizzy: true });
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition }))
        .toMatchObject({ totalUnits: 3, unit: "g" });
    }
  });
});


describe("EC independent spatial target facts", () => {
  it.each(["left eye", "right eye"])("keeps a display-only %s reason location distinct or deduplicated", reasonTarget => {
    const relation = (display: string) => ({
      relationText: "around", targetConcept: { coding: [{ display }] }
    });
    const row = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { extension: [buildBodySiteSpatialRelationExtension(relation("left eye"))!] },
      asNeededBoolean: true, asNeededFor: [{
        text: "pain", coding: [{ system: snomed, code: "22253000" }],
        extension: [buildBodySiteSpatialRelationExtension(relation(reasonTarget))!]
      }]
    };
    const before = fresh(row), course = importCanonicalCourse(row), projected = projectCanonicalCourse(course);
    expect(sameBodySiteSpatialRelation(relation("left eye"), relation(reasonTarget), resolveBodySiteSpatialTargetText))
      .toBe(reasonTarget === "left eye");
    for (const input of [row, course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("left eye");
      if (reasonTarget === "right eye") expect(text).toContain("right eye");
      else expect(text.split("left eye")).toHaveLength(2);
    }
    expect(projected.fhir[0].site).toEqual(row.site);
    expect(projected.fhir[0].asNeededFor).toEqual(row.asNeededFor);
    expect(row).toEqual(before);
  });
  it("uses an annotation-only target translation only for its selected concept", () => {
    const coding = { system: snomed, code: "8205005" };
    const targetConcept = { coding: [coding],
      _text: buildTranslationPrimitiveElement({ th: "ข้อมือของคนไข้" }) };
    const relation = { relationText: "around", targetCoding: coding, targetConcept };
    expect(resolveBodySiteSpatialTargetText(relation, "th")).toBe("ข้อมือของคนไข้");
    expect(resolveBodySiteSpatialTargetText({ ...relation, targetText: "left wrist" }, "th"))
      .toBe("left wrist");
    expect(resolveBodySiteSpatialTargetText({ ...relation,
      targetCoding: { ...coding, display: "selected wrist" } }, "th")).toBe("selected wrist");
    expect(resolveBodySiteSpatialTargetText({ ...relation,
      targetCoding: { system: snomed, code: "22335008" } }, "th")).not.toBe("ข้อมือของคนไข้");
    const row = { site: { extension: [buildBodySiteSpatialRelationExtension(relation)!] } };
    const before = fresh(row), course = importCanonicalCourse(row), projected = projectCanonicalCourse(course);
    for (const input of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const spatial = importCanonicalCourse(input).stages[0].administrations[0].siteSpatialRelation!;
      expect(resolveBodySiteSpatialTargetText(spatial, "th")).toBe("ข้อมือของคนไข้");
      expect(spatial.targetConcept?.text).toBeUndefined();
    }
    expect(projected.fhir[0].site).toEqual(row.site);
    expect(row).toEqual(before);
  });
});


describe("EC existing registered provider capabilities", () => {
  it("offers the selected site restriction to a complete registered provider", () => {
    const locale = "qsr", original = getInstructionActionLocaleAdapter(locale);
    const source = "Apply 1 g to skin where itchy";
    const options = { siteCodeMap: { skin: { coding: { system: snomed, code: "39937001" },
      i18n: { en: "skin", [locale]: "PROVIDER-SKIN" } } } };
    const parseSite = () => parseInstructionActions(source, 0, options).flatMap(frame => frame.args)
      .find(arg => arg.role === AdviceArgumentRole.Site)!;
    try {
      registerInstructionActionLocaleAdapter({ ...original, locale,
        bodySiteRestriction: () => "PROVIDER-RESTRICTION" });
      const site = parseSite();
      expect(site.text).toContain("skin where itchy");
      expect(site.i18n?.[locale]).toBe("PROVIDER-SKIN PROVIDER-RESTRICTION");
      registerInstructionActionLocaleAdapter({ ...original, locale, bodySiteRestriction: () => undefined });
      expect(parseSite().i18n?.[locale]).toBeUndefined();
      expect(parseSite().text).toContain("skin where itchy");
    } finally { registerInstructionActionLocaleAdapter({ ...original, locale }); }
  });
  it("keeps action defaults for recognition-only registration and honors actual advice wording", () => {
    const locale = "qmd", advice = getAdviceLocaleAdapter(locale), action = getInstructionActionLocaleAdapter(locale);
    const frame = parseInstructionActions("May touch the affected area")[0];
    try {
      registerInstructionActionLocaleAdapter({ ...action, locale,
        applyPositiveModality(text, _frame, modalityText) {
          return (modalityText ?? "PROVIDER-DEFAULT") + " " + text;
        } });
      registerAdviceLocaleAdapter({ ...advice, locale, referentIdentity: text => text.toLowerCase() });
      expect(hasRegisteredAdviceWording(locale)).toBe(false);
      expect(realizeInstructionAction(frame, locale)).toContain("PROVIDER-DEFAULT");
      registerAdviceLocaleAdapter({ ...advice, locale, realizeModality: () => "ADVICE-OVERRIDE" });
      expect(hasRegisteredAdviceWording(locale, "realizeModality")).toBe(true);
      expect(realizeInstructionAction(frame, locale)).toContain("ADVICE-OVERRIDE");
    } finally {
      registerAdviceLocaleAdapter({ ...advice, locale });
      registerInstructionActionLocaleAdapter({ ...action, locale });
    }
  });
});
