import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src/index";

const at = "2027-01-01T00:00:00Z";
const query = { from: at, orderedAt: at, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const clinic = (definesDose: boolean, realizer: "relation-duration" | "default" = "relation-duration"): ParseOptions => ({
  instructionActionMap: { reinstill: { code: "reapply", display: "Reinstill", semanticClass: "repeat",
    procedural: true, realizer, acceptsAmount: true, definesDose } },
  siteCodeMap: { "left eye": { coding: { system: "urn:clinic:eye", code: "LE", display: "Left eye" } } }
});
function views(phrase: string, definesDose = true, realizer?: "relation-duration" | "default") {
  const parsed = parseSig("Instill 1 drop in the right eye now, then reinstill " + phrase, clinic(definesDose, realizer));
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each(["in the left eye every 6 hours", "every 6 hours in the left eye"])(
  "gives one reapplication direction per selected dose for %s", head => {
  for (const dosage of views(head + " or instill 2 drops at bedtime.")) {
    const course = importCanonicalCourse(dosage);
    const [repeated, bedtime] = course.stages[1].administrations;
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    const graph = repeated.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["reapply"]);
    expect(en).toMatch(/right eye.*choose one.*instill 1 drop every 6 hours in the left eye or instill 2 drops at bedtime/iu);
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(0);
    expect(th).toMatch(/ตาขวา.*เลือก.*หยอด.*1 หยด.*ทุก 6 ชั่วโมง.*หรือ.*2 หยด.*ก่อนนอน/u);
    expect(th.split("หรือ")[0].match(/ตาซ้าย/gu)).toHaveLength(1);
    const shortEn = formatSig(dosage, "short", { locale: "en", realizationMode: "normalized" });
    const shortTh = formatSig(dosage, "short", { locale: "th", realizationMode: "normalized" });
    expect(shortEn).toMatch(/left eye Q6H or 2 drop HS/iu);
    expect(shortTh).toMatch(/ตาซ้าย.*ทุก 6 ชั่วโมง.*หรือ.*2 หยด ก่อนนอน/u);
    expect(en + th + shortEn + shortTh).not.toMatch(/reinstill/iu);
    expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const choose = (member: typeof repeated) =>
      ({ ...query, alternativeChoices: { [member.choice!.groupId]: member.choice!.branchId } });
    expect(nextDueDosesDetailed(dosage, choose(repeated)).map(d => [d.time.slice(11, 16), d.administration.target?.coding?.[0]?.code]))
      .toEqual([["00:00", "1290032005"], ["06:00", "LE"], ["12:00", "LE"]]);
    expect(nextDueDosesDetailed(dosage, choose(bedtime)).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity?.value]))
      .toEqual([["00:00", 1], ["22:00", 2], ["22:00", 2]]);
    expect(calculateTotalUnits({ dosage, ...choose(repeated) }).totalUnits).toBe(8);
    expect(calculateTotalUnits({ dosage, ...choose(bedtime) }).totalUnits).toBe(5);

    // An earlier export has the same site and method but no retained Action reference.
    const unlinked = { ...repeated, syntax: { ...repeated.syntax!, instructionGraph: { ...graph, primaryOwnership: {} } } };
    const previous = { ...course, stages: [course.stages[0], { ...course.stages[1], administrations: [unlinked, bedtime] }] };
    expect(formatSig(previous, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/reinstill/iu);
  }
});

it.each([true, false])("keeps an independent call after reapplication with definesDose=%s", definesDose => {
  for (const dosage of views("in the left eye every 6 hours. Call if dizzy.", definesDose)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(definesDose ? 2 : 1);
    const owner = stages[stages.length - 1].administrations[0].syntax!.instructionGraph!;
    expect(owner.actions.map(a => a.predicate.lemma)).toEqual(["reapply", "call"]);
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.match(/reinstill/giu) ?? []).toHaveLength(definesDose ? 0 : 1);
      expect(label).toMatch(locale === "en" ? /call if dizzy/iu : /โทร.*ถ้า.*เวียนศีรษะ/u);
    }
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(definesDose ? 8 : 1);
  }
});

it.each(["relation-duration", "default"] as const)("binds the repeated dose independently of %s wording", realizer => {
  for (const dosage of views("every 8 hours in the left eye or instill 2 drops at bedtime.", true, realizer)) {
    const [repeated] = importCanonicalCourse(dosage).stages[1].administrations;
    const selected = repeated.choice!;
    const options = { ...query, alternativeChoices: { [selected.groupId]: selected.branchId } };
    const graph = repeated.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(0);
    expect(graph.actions[0].predicate).toMatchObject({ lemma: "reapply", realizer });
    for (const locale of ["en", "th"]) {
      const long = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(long).not.toMatch(/reinstill/iu);
      expect(long.match(locale === "en" ? /left eye/giu : /ตาซ้าย/gu)).toHaveLength(1);
    }
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].choice).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, options).map(e => [e.time.slice(11, 16), e.administration.target?.coding?.[0]?.code]))
      .toEqual([["00:00", "1290032005"], ["08:00", "LE"], ["16:00", "LE"]]);
    expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(6);
  }
});
