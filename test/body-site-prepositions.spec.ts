import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDoses, parseSig as parseClinical, formatSig, toDosageDetails, toFhirR5Dosages } from "../src";
import { parseSig } from "./helpers/r5-parser";

const SNOMED = "http://snomed.info/sct";
const EXTERNAL_GENITALIA = "362207005";
const VULVA = "45292006";
const SPATIAL_CODE = {
  around: "355648006", outside: "261074009", inside: "260521003", under: "351726001", near: "C48927"
} as const;

/** A cleansing instruction owns its own anatomy; it isn't a drug dose.
 * Test it after serialization as well as in the in-memory course. */
function proceduralSites(text: string, parsed = parseClinical(text)) {
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2026-12-21T00:00:00Z";
  const sites = [];
  const r6 = structuredClone(parsed.fhirNext);
  for (const fresh of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
    const rows = importCanonicalCourse(fresh).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    for (const row of rows) {
      expect(row.route).toBeUndefined();
      expect(row.target).toBeUndefined();
    }
    expect(nextDueDoses(fresh, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("wash");
    expect(actions[0].args).toHaveLength(1);
    const [site] = actions[0].args;
    expect(site.role).toBe(AdviceArgumentRole.Site);
    sites.push(site);
  }
  return sites;
}

describe("body-site preposition grammar", () => {
  it.each([
    "Apply where it hurts BID",
    "Apply to where it hurts BID"
  ])("resolves an exact registered relative site alias without inventing anatomy: %s", source => {
    const result = parseSig(source);
    const clause = result.meta.canonical.clauses[0];
    expect(clause.site?.text).toBe("affected area");
    expect(clause.site?.coding).toBeUndefined();
    expect(result.items[0]?.fhir.site?.text).toBe("affected area");
    expect(result.items[0]?.fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d"
    });
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it("does not treat unregistered relative phrases as anatomical sites", () => {
    expect(parseSig("Apply where you live BID").meta.canonical.clauses[0]?.site).toBeUndefined();
    const qualified = parseSig("Apply to skin where it hurts BID").meta.canonical.clauses[0]?.site;
    expect(qualified?.coding?.code).toBe("181469002");
    expect(qualified?.restrictions?.[0]?.sourceText).toBe("where it hurts");
  });

  it("keeps untranslated site restrictions visible in Thai after FHIR round trips", () => {
    const source = "apply 1 mL to skin where tender";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0]?.site?.restrictions?.[0])
      .toMatchObject({ sourceText: "where tender", predicate: { form: "raw", text: "tender" } });
    for (const dosage of [
      parsed.fhir,
      toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0]
    ]) {
      const thai = formatSig(dosage, "long", { locale: "th" });
      expect(thai).toContain("where tender");
      expect(thai).toContain("ผิวหนัง");
      expect(thai).toContain("1");
    }
    expect(formatSig(parsed.fhir, "long")).toContain("where tender");
  });

  it.each([
    [
      "apply 1 mL at 08:00 to arm where irritated",
      "53120007",
      "irritated",
      "state",
      undefined,
      "08:00:00"
    ],
    [
      "apply 1 mL to skin where there is redness at 20:00",
      "181469002",
      "there is redness",
      "existential",
      "redness",
      "20:00:00"
    ]
  ] as const)(
    "keeps leading or trailing timing outside a site restriction in %s",
    (source, siteCode, predicateText, form, focusText, timeOfDay) => {
      const parsed = parseSig(source);
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause?.site?.coding?.code).toBe(siteCode);
      expect(clause?.site?.restrictions).toMatchObject([{
        relation: "where",
        predicate: {
          text: predicateText,
          form,
          focusText
        }
      }]);
      expect(clause?.schedule?.timeOfDay).toEqual([timeOfDay]);
      expect(clause?.schedule?.frequency).toBeUndefined();
      expect(clause?.prn).toBeUndefined();
      expect(clause?.clinicalAdjuncts).toBeUndefined();
      expect(parsed.fhir.timing?.repeat?.timeOfDay).toEqual([timeOfDay]);
      expect(parsed.fhir.timing?.repeat?.frequency).toBeUndefined();
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.longText).not.toMatch(/\bat\s*\.$/iu);
    }
  );

  it.each([
    ["apply 1 mL at 08:00 to treatment zone where tender", "en", "treatment zone", "zone-1", "mL"],
    ["หยอด 1 หยด เวลา 08:00 ที่ตาซ้าย", "th", "left eye", "1290031003", "drop"]
  ] as const)("retains the measured clock recipient before the locally governed site in %s", (source, locale, site, code, unit) => {
    const parsed = parseClinical(source, { locale, siteCodeMap: {
      "treatment zone": {
        text: "treatment zone",
        coding: { system: "urn:test:body-site", code: "zone-1", display: "Treatment zone" }
      }
    } });
    expect(parsed.meta.leftoverText).toBeUndefined();
    const r5 = JSON.parse(JSON.stringify(parsed.fhir));
    const r6 = JSON.parse(JSON.stringify(parsed.fhirNext));
    const regenerated = JSON.parse(JSON.stringify(toFhirR5Dosages(r5, parsed.course)));
    for (const input of [JSON.parse(JSON.stringify(parsed.meta.canonical.course)), r5, r6, regenerated]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit });
      expect(member.target).toMatchObject({ text: site, coding: [{ code }] });
      expect(member.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
      const start = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(input, { orderedAt: start, from: start, timeZone: "UTC", limit: 1 }))
        .toEqual(["2027-01-04T08:00:00+00:00"]);
    }
    if (locale === "en") {
      for (const wire of [r5, regenerated[0]]) expect(formatSig(wire, "long")).toContain("where tender");
    }
  });

  it("keeps two independently measured and timed restricted sites on their own sentences", () => {
    const source = "Apply 1 mL at 08:00 to left arm where irritated. Apply 2 mL at 20:00 to right thigh where tender.";
    const parsed = parseClinical(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const r5 = JSON.parse(JSON.stringify(parsed.fhir)), r6 = JSON.parse(JSON.stringify(parsed.fhirNext));
    const regenerated = JSON.parse(JSON.stringify(toFhirR5Dosages(r5, parsed.course)));
    for (const input of [JSON.parse(JSON.stringify(parsed.meta.canonical.course)), r5, r6, regenerated]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.target?.text,
        member.schedule?.recurrence?.clocks])).toStrictEqual([
        [1, "left arm", ["08:00:00"]], [2, "right thigh", ["20:00:00"]]
      ]);
      const start = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(input, { orderedAt: start, from: start, timeZone: "UTC", limit: 2 }))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    }
    for (const [first, second] of [r5, regenerated]) {
      expect(formatSig(first, "long")).toContain("where irritated");
      expect(formatSig(second, "long")).toContain("where tender");
    }
  });

  it("retains an unknown predicate as typed raw content on a custom coded site", () => {
    const parsed = parseSig("apply 1 mL to treatment zone where tender", {
      siteCodeMap: {
        "treatment zone": {
          text: "treatment zone",
          coding: {
            system: "urn:test:body-site",
            code: "zone-1",
            display: "Treatment zone"
          }
        }
      }
    });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause?.site).toMatchObject({
      text: "treatment zone",
      coding: { system: "urn:test:body-site", code: "zone-1" },
      restrictions: [{
        relation: "where",
        sourceText: "where tender",
        predicate: { text: "tender", form: "raw" }
      }]
    });
    expect(clause?.schedule).toBeUndefined();
    expect(clause?.prn).toBeUndefined();
    expect(clause?.clinicalAdjuncts).toBeUndefined();
    expect(parsed.fhir.site?.coding?.[0]).toMatchObject({
      system: "urn:test:body-site",
      code: "zone-1"
    });
    expect(parsed.longText.toLowerCase()).toContain("where tender");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    "wash at external genital area",
    "wash at the external genital area",
    "wash on external genitals",
    "wash over genital area",
    "wash in genital region",
    "wash external genitalia",
    "wash genitals"
  ])("treats neutral target marker in %s as the coded site itself", (source) => {
    for (const target of proceduralSites(source)) {
      expect(target.coding).toMatchObject({ system: SNOMED, code: EXTERNAL_GENITALIA,
        display: "Entire external genitalia" });
      expect(target.components).toBeUndefined();
    }
  });

  it.each([
    ["wash around external genital area", "around"],
    ["wash outside external genitalia", "outside"],
    ["wash inside external genitalia", "inside"],
    ["wash within external genitalia", "inside"],
    ["wash underneath external genitalia", "under"],
    ["wash next to external genital area", "near"],
    ["wash adjacent to external genital area", "near"],
    ["wash surrounding external genital area", "around"]
  ] as const)("preserves spatial relation in %s", (source, relation) => {
    expect(parseSig(source).longText.split(/\.\s*/u).filter(Boolean)).toHaveLength(1);
    for (const target of proceduralSites(source)) {
      const head = target.components?.find(part => part.role === "head");
      const area = target.components?.find(part => part.role === "qualifier");
      expect(head?.coding).toMatchObject({ system: SNOMED, code: EXTERNAL_GENITALIA });
      expect(area?.text).toBe(relation);
      expect(area?.coding).toMatchObject({ code: SPATIAL_CODE[relation],
        system: relation === "near" ? "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl" : SNOMED });
    }
  });

  it("codes vulva specifically rather than broadening it to all external genitalia", () => {
    for (const source of ["wash vulva", "wash vulvar area", "wash vulval region"]) {
      for (const target of proceduralSites(source))
        expect(target.coding).toMatchObject({ system: SNOMED, code: VULVA, display: "Vulval structure" });
    }
  });

  it("supports multiword and adjectival spatial variants generically", () => {
    const next = parseSig("apply next to lesion");
    expect(next.meta.canonical.clauses[0]?.site?.spatialRelation).toMatchObject({
      relationText: "near",
      targetCoding: { system: SNOMED, code: "95324001" }
    });

    const surrounding = parseSig("apply to area surrounding lesion");
    expect(surrounding.meta.canonical.clauses[0]?.site?.spatialRelation).toMatchObject({
      relationText: "around",
      targetCoding: { system: SNOMED, code: "95324001" }
    });

    const along = parseSig("apply along lesion");
    expect(along.meta.canonical.clauses[0]?.site?.spatialRelation).toMatchObject({
      relationText: "along",
      targetCoding: { system: SNOMED, code: "95324001" }
    });
    expect(next.meta.leftoverText).toBeUndefined();
    expect(surrounding.meta.leftoverText).toBeUndefined();
    expect(along.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["wash at external genital area", "ล้างบริเวณอวัยวะเพศภายนอก.", "ล้างบนบริเวณอวัยวะเพศภายนอก."],
    ["wash at the external genital area", "ล้างบริเวณอวัยวะเพศภายนอก.", "ล้างบนบริเวณอวัยวะเพศภายนอก."],
    ["wash on external genitals", "ล้างบริเวณอวัยวะเพศภายนอก.", "ล้างบนบริเวณอวัยวะเพศภายนอก."],
    ["wash over genital area", "ล้างบริเวณอวัยวะเพศภายนอก.", "ล้างบนบริเวณอวัยวะเพศภายนอก."],
    ["wash in genital region", "ล้างบริเวณอวัยวะเพศภายนอก.", "ล้างในบริเวณอวัยวะเพศภายนอก."],
    ["wash external genitalia", "ล้างบริเวณอวัยวะเพศภายนอก."],
    ["wash genitals", "ล้างบริเวณอวัยวะเพศภายนอก."],
    ["wash around external genital area", "ล้างรอบบริเวณอวัยวะเพศภายนอก."],
    ["wash outside external genitalia", "ล้างด้านนอกบริเวณอวัยวะเพศภายนอก."],
    ["wash inside external genitalia", "ล้างในบริเวณอวัยวะเพศภายนอก."],
    ["wash within external genitalia", "ล้างในบริเวณอวัยวะเพศภายนอก."],
    ["wash underneath external genitalia", "ล้างใต้บริเวณอวัยวะเพศภายนอก."],
    ["wash next to external genital area", "ล้างใกล้บริเวณอวัยวะเพศภายนอก."],
    ["wash adjacent to external genital area", "ล้างใกล้บริเวณอวัยวะเพศภายนอก."],
    ["wash surrounding external genital area", "ล้างรอบบริเวณอวัยวะเพศภายนอก."],
    ["wash adjacent to vulva", "ล้างใกล้อวัยวะเพศหญิงภายนอก."],
    ["wash vulva", "ล้างบริเวณอวัยวะเพศหญิงภายนอก.", "ล้างอวัยวะเพศหญิงภายนอก."],
    ["wash vulvar area", "ล้างบริเวณอวัยวะเพศหญิงภายนอก.", "ล้างอวัยวะเพศหญิงภายนอก."],
    ["apply next to lesion", "ทาใกล้รอยโรค."],
    ["apply adjacent to lesion", "ทาใกล้รอยโรค."],
    ["apply surrounding lesion", "ทาบริเวณรอบรอยโรค."],
    ["apply to area adjacent to lesion", "ทาใกล้รอยโรค."],
    ["apply to area surrounding lesion", "ทาบริเวณรอบรอยโรค."],
    ["apply along lesion", "ทาตามแนวรอยโรค."],
    ["do not wash into vagina", "ห้ามล้างเข้าไปในช่องคลอด."]
  ] as const)("preserves pure Thai realization for %s", (source, expectedThai, equivalentThai?: string) => {
    const parsed = parseClinical(source);
    const r6 = structuredClone(parsed.fhirNext);
    if (equivalentThai) {
      // These are neutral surface variants, not license to broaden Vulva
      // or to turn the external site into a spatially qualified region.
      const code = source.startsWith("wash vulv") ? VULVA : EXTERNAL_GENITALIA;
      for (const site of proceduralSites(source, parsed)) {
        expect(site.coding).toMatchObject({ system: SNOMED, code });
        expect(site.components).toBeUndefined();
      }
    }
    for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
      const thai = formatSig(wire, "long", { locale: "th" });
      expect([expectedThai, equivalentThai ?? expectedThai]).toContain(thai);
      expect(thai).not.toMatch(/[A-Za-z]/u);
    }
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("does not collapse directional into into a generic inside site relation", () => {
    const parsed = parseSig("do not wash into vagina");
    const action = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions[0];
    expect(action).toMatchObject({
      predicate: { lemma: "wash" },
      polarity: "negate",
      relation: "into"
    });
    expect(action?.args).toContainEqual(expect.objectContaining({
      role: "site",
      coding: expect.objectContaining({ system: SNOMED, code: "76784001" })
    }));
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("known anatomy before separately governed unknown temporal content", () => {
  it.each(["before", "after"])("retains the known target and complete %s tail without inventing timing", relation => {
    const source = "Apply 1 mL around anus " + relation + " the clinic procedure BID";
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.site?.spatialRelation).toMatchObject({
      relationText: "around", targetText: "anus",
      targetCoding: { system: SNOMED, code: "181262009" }
    });
    expect(clause.site?.text).not.toContain("procedure");
    // The registered relation scopes the opaque Activity directly. Its
    // original noun phrase must survive on the selected administration.
    const activity = clause.instructionGraph!.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity);
    expect(activity).toMatchObject({ relation, text: "the clinic procedure",
      span: { start: source.indexOf("the clinic"), end: source.indexOf(" BID") } });
    expect(activity?.coding).toBeUndefined();
    expect(clause.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(clause.schedule?.when).toBeUndefined();
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "mL" });
    const freshR6 = toDosageDetails(JSON.parse(JSON.stringify([parsed.fhir])));
    for (const dosage of [parsed.fhir, toFhirR5Dosages(JSON.parse(JSON.stringify(freshR6)))[0]]) {
      expect(formatSig(dosage, "long", { locale: "en" }).toLowerCase()).toContain(relation + " the clinic procedure");
      const thai = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain(relation === "before" ? "ก่อน" : "หลัง");
      expect(thai.match(/the clinic procedure/gu)).toHaveLength(1);
      expect(thai.match(/anus|ทวารหนัก/giu)).toHaveLength(1);
    }
  });

  it("keeps an exact configured whole target before splitting a temporal-looking nominal", () => {
    const parsed = parseSig("Apply 1 mL around anus after clinic procedure BID", {
      siteCodeMap: {
        "anus after clinic procedure": {
          text: "anus after clinic procedure",
          coding: { system: "urn:test:site", code: "complete-selected-target" }
        }
      }
    });
    const site = parsed.meta.canonical.clauses[0].site;
    expect(site?.spatialRelation?.targetCoding).toMatchObject({
      system: "urn:test:site", code: "complete-selected-target"
    });
    expect(site?.spatialRelation?.targetText).toBe("anus after clinic procedure");
    expect(parsed.meta.canonical.clauses[0].additionalInstructions).toBeUndefined();
  });

  it("does not trim an opaque target merely because it contains a temporal-looking word", () => {
    const parsed = parseSig("Apply 1 mL around marked zone after clinic procedure BID");
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation?.targetText)
      .toBe("marked zone after clinic procedure");
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation?.targetCoding).toBeUndefined();
  });
});
