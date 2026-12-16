import { fromFhirDosage as importCoordinatedDosage } from "../src/index";
import { conditionToR6 } from "../src/dosage-course";
import { AdviceArgumentRole as CoordinatedAdviceRole } from "../src/types";
import { canonicalToFhir } from "../src/fhir";
import { realizeInstructionAction } from "../src/instruction-graph";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter, hasRegisteredAdviceWording } from "../src/advice-locale-adapter";
import { describe, expect, it } from "vitest";
import {
  parseSig, formatSig, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses, evaluateMedicationCondition, toFhirR5Dosages, RouteCode,
  getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  parseInstructionActions, AdviceArgumentRole, FhirPeriodUnit, type FhirDosage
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
      const itchy = resolveBodySitePhrase("skin where itchy")!;
      expect(itchy.displayText).toBe("skin on tender areas");
      expect(itchy.features.qualifier).toMatchObject({
        text: "itchy", canonical: "itching",
        coding: { system: snomed, code: "418363000" },
        i18n: { en: "itching", th: "คัน" }
      });
      expect(itchy.restrictions).toHaveLength(1);
      expect(itchy.restrictions?.[0]).toMatchObject({
        relation: "where", sourceText: "where itchy",
        predicate: { text: "itchy", lemma: "itching" }
      });
    } finally { registerInstructionActionLocaleAdapter(original); }
    expect(resolveBodySitePhrase("skin where itchy")!.displayText).toBe("skin where itchy");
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


describe("EC O10 explicit dose allocation", () => {
  const allocationUrl = "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation";
  const order = "2026-12-04T08:00:00Z";
  const query = { orderedAt: order, from: order, timeZone: "UTC", limit: 12 };
  const oneDay = (input: Parameters<typeof importCanonicalCourse>[0], from = order) =>
    calculateTotalUnits({ ...query, from, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits;
  const views = (input: Parameters<typeof importCanonicalCourse>[0]) => {
    const course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
    return [input, course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const heels = { text: "both heels", coding: [{ system: snomed, code: "362804005" }],
    extension: [{ url: "urn:clinic:site-note", valueString: "Retain both heels" }] };
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["09:00:00"] };
  it.each(["pump", "g"])("keeps an independent %s quantity as one total across both heels", unit => {
    const row: FhirDosage = { site: heels, doseAndRate: [{ doseQuantity: { value: 1, unit } }],
      timing: { repeat: daily } };
    for (const input of views(row)) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.targetCount).toBe(2);
      expect(member.doseAllocation).toBe("total");
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
      expect(oneDay(input)).toBe(1);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("both heels");
      expect(en).not.toContain("per administration target");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ส้นเท้าทั้งสองข้าง");
      expect(th).not.toContain("แต่ละจุด");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(projectCanonicalCourse(importCanonicalCourse(row)).fhir[0].site).toEqual(heels);
  });
  it.each([false, true])("retains a range's total versus explicit per-target allocation %s", perTarget => {
    const marker = { url: allocationUrl, valueCode: "per-target",
      extension: [{ url: "urn:clinic:allocation-note", valueString: "Authored per site" }] };
    const row: FhirDosage = { site: heels,
      doseAndRate: [{ doseRange: { low: { value: 1, unit: "pump" }, high: { value: 2, unit: "pump" } } }],
      timing: { repeat: daily }, ...(perTarget ? { modifierExtension: [marker] } : {}) };
    for (const input of views(row)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.targetCount).toBe(2);
      expect(member.doseAllocation).toBe(perTarget ? "per-target" : "total");
      expect(member.amounts?.[0].range).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
      expect(oneDay(input)).toBe(perTarget ? 4 : 2);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (perTarget) expect(text).toContain("per administration target");
      else expect(text).not.toContain("per administration target");
      const output = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      if (perTarget) expect(output.modifierExtension).toContainEqual(marker);
    }
  });
  it("distinguishes the original bare-wire eye total from parsed each-eye meaning", () => {
    const source = "หยอดตา 2 ข้าง ข้างละ 1 หยด ทุก 15 นาที จำนวน 8 ครั้ง";
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.fhir[0].text).toBe(source);
    const site = { coding: [{ system: snomed, code: "40638003", display: "Structure of both eyes" }] };
    const dose = { route: { coding: [{ system: snomed, code: "54485002" }] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      timing: { repeat: { frequency: 1, period: 15, periodUnit: FhirPeriodUnit.Minute, count: 8 } } };
    const raw: FhirDosage = { ...dose, site };
    const rawR6 = { step: [{ component: [{ ...dose, site: { concept: site } }] }] };
    for (const [perTarget, inputs] of [
      [true, [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]],
      [false, [raw, rawR6]]
    ] as const) for (const input of inputs) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.targetCount).toBe(2);
      expect(member.doseAllocation).toBe(perTarget ? "per-target" : "total");
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      for (const [from, expectedCount] of [[order, 8], ["2026-12-04T08:15:00Z", 7], ["2026-12-04T10:00:00Z", 0]] as const) {
        expect(nextDueDoses(input, { ...query, from })).toHaveLength(expectedCount);
        expect(oneDay(input, from)).toBe(expectedCount * (perTarget ? 2 : 1));
      }
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      // The same allocation fact controls the preview and unchanged supply.
      expect(text).toContain(perTarget ? "ตาข้างละ" : "ตาทั้งสองข้าง");
      expect(text.includes("ข้างละ")).toBe(perTarget);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("retains each-target allocation beside an independently authored timing modifier", () => {
    const parsed = parseSig("หยอดตา 2 ข้าง ข้างละ 1 หยด ทุก 15 นาที จำนวน 8 ครั้ง", { locale: "th" });
    const original = parsed.meta.canonical.clauses[0];
    const clause = { ...original, schedule: { ...original.schedule, administrationOffsetMinutes: 15 } };
    const before = fresh(clause), row = canonicalToFhir(clause);
    const member = importCanonicalCourse(row).stages[0].administrations[0];
    expect(member.targetCount).toBe(2);
    expect(member.doseAllocation).toBe("per-target");
    expect(member.delayMinutes).toBe(15);
    expect(row.modifierExtension).toEqual(expect.arrayContaining([
      { url: allocationUrl, valueCode: "per-target" },
      expect.objectContaining({ valueQuantity: expect.objectContaining({ value: 15, code: "min" }) })
    ]));
    expect(clause).toEqual(before);
  });
  it.each([false, true])("uses allocation for rolling-cap admission as well as supply %s", perTarget => {
    const row: FhirDosage = { site: { text: "both eyes", coding: [{ system: snomed, code: "40638003" }] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00", "20:00:00"] } },
      maxDosePerPeriod: [{ numerator: { value: 2, unit: "drop" }, denominator: { value: 1, unit: "d", code: "d", system: "http://unitsofmeasure.org" } }],
      ...(perTarget ? { modifierExtension: [{ url: allocationUrl, valueCode: "per-target" }] } : {}) };
    for (const input of views(row)) {
      expect(nextDueDoses(input, { ...query, limit: 2 }).map(Date.parse)).toEqual([
        Date.parse(order), Date.parse(perTarget ? "2026-12-05T08:00:00Z" : "2026-12-04T20:00:00Z")
      ]);
      expect(oneDay(input)).toBe(2);
    }
  });
});


describe("EC coded spatial identity followthrough", () => {
  it("ignores equivalent Coding display wording while retaining authored target distinctions", () => {
    const relation = (display: string, version?: string, system = snomed) => {
      const coding = { system, code: "1290031003", display, ...(version ? { version } : {}) };
      return { relationText: "around", targetCoding: coding, targetConcept: { coding: [coding] } };
    };
    const first = relation("left eye");
    expect(sameBodySiteSpatialRelation(first, relation("Left ocular structure"), resolveBodySiteSpatialTargetText)).toBe(true);
    expect(sameBodySiteSpatialRelation(first, relation("left eye", "2026"), resolveBodySiteSpatialTargetText)).toBe(false);
    expect(sameBodySiteSpatialRelation(first, relation("left eye", undefined, "urn:clinic:site"), resolveBodySiteSpatialTargetText)).toBe(false);
    expect(sameBodySiteSpatialRelation(
      { ...first, targetText: "upper left eyelid", targetConcept: { ...first.targetConcept, text: "upper left eyelid" } },
      { ...first, targetText: "lower left eyelid", targetConcept: { ...first.targetConcept, text: "lower left eyelid" } },
      resolveBodySiteSpatialTargetText)).toBe(false);
  });
});


describe("independent nasal administrations retain their selected sides", () => {
  it.each(["พ่นจมูกข้างขวา 2 พัฟ ตอนเช้า นาน 3 วัน; พ่นจมูกข้างซ้าย 1 พัฟ ก่อนนอน นาน 3 วัน", "Spray 2 puffs into the right nostril in the morning for 3 days; spray 1 puff into the left nostril at bedtime for 3 days."])("retains both amounts, sides and explicit three-day bounds: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const nasalQuery = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z",
      timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 2, unit: "puff" }, { value: 1, unit: "puff" }
      ]);
      expect(members.map(member => member.target?.coding?.[0].code)).toEqual(["723609004", "723608007"]);
      expect(members.map(member => member.route?.coding?.[0].code))
        .toEqual([RouteCode["Nasal route"], RouteCode["Nasal route"]]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
      expect(members.map(member => member.schedule?.recurrence?.courseLength?.value)).toEqual([3, 3]);
      expect(nextDueDoses(input, { ...nasalQuery, limit: 20 })).toEqual([5, 6, 7].flatMap(day => [
        "2026-01-0" + day + "T08:00:00+00:00", "2026-01-0" + day + "T22:00:00+00:00"
      ]));
      expect(calculateTotalUnits({ ...nasalQuery, dosage: input, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 9, unit: "puff" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("common naris nominals retain nasal route and authored side", () => {
  it.each([
  {
    "id": "thai-right",
    "site": "รูจมูกขวา",
    "code": "723609004",
    "amount": 2,
    "anchor": "MORN",
    "thaiSite": "รูจมูกขวา",
    "source": "พ่นรูจมูกขวา 2 พัฟ ตอนเช้า"
  },
  {
    "id": "thai-left",
    "site": "รูจมูกซ้าย",
    "code": "723608007",
    "amount": 1,
    "anchor": "HS",
    "thaiSite": "รูจมูกซ้าย",
    "source": "พ่นรูจมูกซ้าย 1 พัฟ ก่อนนอน"
  },
  {
    "id": "thai-into-right",
    "site": "รูจมูกขวา",
    "code": "723609004",
    "amount": 2,
    "anchor": "MORN",
    "thaiSite": "รูจมูกขวา",
    "source": "พ่นเข้ารูจมูกขวา 2 พัฟ ตอนเช้า"
  },
  {
    "id": "english-right-control",
    "site": "right nostril",
    "code": "723609004",
    "amount": 2,
    "anchor": "MORN",
    "thaiSite": "รูจมูกขวา",
    "source": "Spray 2 puffs into the right nostril in the morning"
  },
  {
    "id": "english-left-control",
    "site": "left nostril",
    "code": "723608007",
    "amount": 1,
    "anchor": "HS",
    "thaiSite": "รูจมูกซ้าย",
    "source": "Spray 1 puff into the left nostril at bedtime"
  }
])("keeps the selected dose, naris and daypart: $id", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect.soft(member.amounts).toHaveLength(1);
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: fixture.amount, unit: "puff" });
      expect.soft(member.route?.coding?.[0].code).toBe(RouteCode["Nasal route"]);
      expect.soft(member.target?.coding?.[0]).toMatchObject({ system: snomed, code: fixture.code });
      expect.soft(member.target?.text).toBe(fixture.site);
      expect.soft(member.schedule?.recurrence?.anchors).toEqual([fixture.anchor]);
      expect.soft(course.instruction).toBe(fixture.source);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en).toContain("Spray " + fixture.amount + " puff");
      expect.soft(en).toContain(fixture.anchor === "MORN" ? "in the morning" : "at bedtime");
      expect.soft(th).toContain(fixture.thaiSite);
      expect.soft(th).toContain(fixture.anchor === "MORN" ? "ตอนเช้า" : "ก่อนนอน");
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

const administrations = (source: string) => parseSig(source).items.map(item =>
  [item.fhir.doseAndRate?.[0]?.doseQuantity?.value, item.fhir.site?.text]);

describe("a coordinated amount keeps its own side", () => {
  it.each([
    "Instill 1 drop in the left eye and 2 drops in the right daily",
    "Instill 1 drop in the left eye and in the right 2 drops daily",
    "1 drop left eye and 2 drops right daily",
    "1 drop in left eye and 2 drops in the right at bedtime"
  ])("targets the right eye in %s", source => {
    expect(administrations(source)).toEqual([[1, "left eye"], [2, "right eye"]]);
  });

  it("targets the left eye after a right eye", () => {
    expect(administrations("Instill 2 drops in the right eye and 1 drop in the left daily"))
      .toEqual([[2, "right eye"], [1, "left eye"]]);
  });

  it("targets the other nostril", () => {
    expect(administrations("1 spray in the left nostril and 2 sprays in the right daily"))
      .toEqual([[1, "left nostril"], [2, "right nostril"]]);
  });

  it("does not read a timing intensifier as the other side", () => {
    expect(administrations("1 drop left eye and 2 drops right after shower"))
      .toEqual([[1, "left eye"], [2, undefined]]);
  });
});

describe("unresolved timing with a named exception", () => {
  it("keeps the provisional daily cadence", () => {
    const clause = parseSig("Take 1 tablet every day 30 minutes before breakfast with milk except the morning dose", {
      instructionConceptMap: { "breakfast with milk": {
        code: "qualified-meal", display: "breakfast with milk", role: CoordinatedAdviceRole.MealState
      } }
    }).meta.canonical.clauses[0];
    expect(clause.schedule).toBeUndefined();
    expect(clause.provisionalSchedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });
});

describe("a negative finding with authored absence wording", () => {
  it.each(["absence of fever", "lack of fever", "without fever", "in the absence of fever"])(
    "negates %s only once", text => {
      const condition = conditionToR6({ kind: "state", name: "fever", expected: false, text,
        finding: { system: "http://snomed.info/sct", code: "386661006", display: "Fever" } });
      const result = importCoordinatedDosage({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
        condition: [condition] } as Parameters<typeof importCoordinatedDosage>[0]);
      expect(result.longText).toBe("Use 1 tablet only if not fever.");
    });
});

describe("a separately timed site shares the selected dose", () => {
  it.each([
    "Instill 1 drop to the left eye every morning and to the right eye at bedtime",
    "Instill 1 drop to the left eye every morning and to the right at bedtime",
    "Instill 1 drop left eye in the morning, right eye at bedtime",
    "Instill 1 drop left eye in the morning then right eye at bedtime"
  ])("keeps each time on its own side: %s", source => {
    expect(parseSig(source).items.map(item => [item.fhir.doseAndRate?.[0]?.doseQuantity?.value,
      item.fhir.site?.text, item.fhir.timing?.repeat?.when]))
      .toEqual([[1, "left eye", ["MORN"]], [1, "right eye", ["HS"]]]);
  });
});
