
import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, formatSig,
  getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses,
  parseSig, registerInstructionActionLocaleAdapter, toDosageDetails, toFhirR5Dosages,
  type AdviceFrame, type FhirDosage
} from "../src/index";

const detached = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!,
  detached(toFhirR5Dosages(parsed.fhir, parsed.course)),
  detached(parsed.fhirNext)
];
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day
};

it("retains the direct procedure Site with an effective registered action renderer in each language", () => {
  const parsed = parseSig("Wash the face at 09:00.");
  for (const locale of ["en", "th"] as const) {
    const base = getInstructionActionLocaleAdapter(locale);
    registerInstructionActionLocaleAdapter({
      ...base,
      render(kind, input) {
        if (kind === "site-relation" && input.frame.predicate.lemma === "wash" && input.site)
          return locale === "en" ? "Cleanse " + input.site : "ชะล้าง" + input.site;
        return base.render(kind, input);
      }
    });
    try {
      for (const input of views(parsed)) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /^Cleanse (?:the )?face at 9:00 am\.$/u
          : /^ชะล้างใบหน้า เวลา 09:00\.$/u);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(
          expect.objectContaining({ role: AdviceArgumentRole.Site, conceptId: "face" }));
        expect(member.schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
      }
    } finally {
      registerInstructionActionLocaleAdapter(base);
    }
  }
});

it("keeps a measured rinse and both clock occurrences while displaying the direct mouth", () => {
  const parsed = parseSig("Rinse the mouth with 10 mL water at 08:00 and at 20:00.");
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: 10, unit: "mL" } }]);
    expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/^Rinse (?:the )?mouth with 10 mL water/u);
    expect(en).toContain("8:00 am"); expect(en).toContain("8:00 pm");
    expect(th).toContain("ล้างปาก"); expect(th).toContain("10 มิลลิลิตร");
    expect(th).toContain("08:00"); expect(th).toContain("20:00");
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 20, unit: "mL" });
  }
});

it("keeps an explicit negative procedure target beside its own clock", () => {
  const parsed = parseSig("Do not wash the face at 09:00.");
  for (const input of views(parsed)) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Site, conceptId: "face"
    }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/Do not wash (?:the )?face at 09:00/u);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(/ห้ามล้างใบหน้า.*09:00/u);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("uses a selected temporal nominal translation before the broader Event fallback on fresh inputs", () => {
  for (const supplied of [true, false]) {
    const source = "Reinsert the ring before bedtime";
    const action: AdviceFrame = {
      force: AdviceForce.Sequence,
      predicate: { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate", realizer: "object-time",
        i18n: { en: "Reinsert", th: "ใส่กลับ" } },
      span: { start: 0, end: source.length }, sourceText: source,
      args: [
        { role: AdviceArgumentRole.Object, text: "the ring", i18n: { en: "the ring", th: "วงแหวน" },
          span: { start: 9, end: 17 } },
        { role: AdviceArgumentRole.Time, text: "bedtime", normalized: EventTiming["Before Sleep"],
          relation: AdviceRelation.Before, conceptId: "bedtime",
          coding: { system: "http://snomed.info/sct", code: "21029003", display: "Bedtime" },
          i18n: supplied ? { en: "the agreed bedtime", th: "เวลานอนที่กำหนด" } : undefined,
          span: { start: 25, end: 32 } }
      ]
    };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: source, sourceLocale: "en", actions: [action], primaryOwnership: {}
    })!] };
    for (const input of [importCanonicalCourse(row), detached(row), detached(toDosageDetails([row]))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe(supplied ? "Reinsert the ring before the agreed bedtime." : "Reinsert the ring before sleep.");
      expect(th).toBe(supplied ? "ใส่กลับวงแหวนก่อนเวลานอนที่กำหนด." : "ใส่กลับวงแหวนก่อนนอน.");
    }
  }
});
