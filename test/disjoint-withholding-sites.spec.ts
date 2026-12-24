import { disjointBodySiteSelections } from "../src/body-site-selection";
import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { site: "both eyes", target: "both nostrils", targetCode:"244506005", total: 4 },
  { site: "both ear canals", target: "the left eye", targetCode:"1290031003", total: 4 },
  { site: "the right nostril", target: "the left ear", targetCode:"89644007", total: 2 },
  { site: "both ears", target: "the left nostril", targetCode:"723608007", total: 4, thai: true }
])("keeps the warning for $target independent of drops in $site", ({ site, target, targetCode, total, thai }) => {
  const source = thai ? "หยอด 1 หยด หูทั้งสองข้าง ทุกวัน เวลา 08:00 นาน 2 วัน. ถ้าคัน ห้ามหยอด รูจมูกซ้าย." :
    "Instill 1 drop in " + site + " daily at 08:00 for 2 days. If itchy, do not instill in " + target + ".";
  for (const input of views(source, thai ? { locale: "th" } : undefined)) {
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const m = course.stages[0].administrations[0];
    expect(m.predicate).toBeUndefined();
    expect(m.conditionAllocationUnresolved).not.toBe(true);
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(english).toContain("do not instill");
    // A normalized article isn't a clinical target. Reopen the actual
    // label and require the original coded Site on the negative Action.
    for(const locale of ["en","th"]as const){
      const label=locale==="en"?english:formatSig(input,"long",{locale,realizationMode:"normalized"});
      const reopened=parseSig(label,{locale}).meta.canonical.course!;
      const actions=reopened.stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
      expect(actions.some(f=>f.polarity==="negate"&&f.args.some(a=>a.role==="site"&&a.coding?.system==="http://snomed.info/sct"&&a.coding.code===targetCode)),label).toBe(true);
      for(const enabled of [false,true])expect(calculateTotalUnits({...query,dosage:reopened,evaluateCondition:()=>enabled}).totalUnits).toBe(total);
    }
    if (thai) expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("รูจมูกซ้าย");
    for (const enabled of [false, true]) {
      const q = { ...query, evaluateCondition: () => enabled };
      expect(nextDueDoses(input, q)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...q })).toMatchObject({ unit: "drop", totalUnits: total });
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each(["http://snomed.info/sct", "urn:clinic"])("checks the site coding system for a provider label in %s", system => {
  const source = "Instill 1 drop in both ears daily at 08:00 for 2 days. If itchy, do not instill in Zalor.";
  const options = { siteCodeMap: { zalor: { coding: { code: "723608007", display: "Zalor", system }, text: "Zalor" } } };
  for (const input of views(source, options)) {
    const calculate = () => calculateTotalUnits({ dosage: input, ...query, evaluateCondition: () => false });
    if (system === "urn:clinic") {
      expect(calculate).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    } else expect(calculate()).toMatchObject({ totalUnits: 4, unit: "drop" });
  }
});

it("requires the same region for ellipsis and keeps unproved anatomical comparisons open", () => {
  const site = (code: string) => ({ coding: { code } });
  const ear = site("89644007"), naris = site("1797002:272741003=7771000");
  expect(disjointBodySiteSelections(ear, naris, "ellipsis")).toBe(false);
  expect(disjointBodySiteSelections(ear, site("368566007"), "ellipsis")).toBe(true);
  expect(disjointBodySiteSelections(ear, naris, "withholding")).toBe(true);
  expect(disjointBodySiteSelections(ear, site("368588007"), "withholding")).toBe(false);
  expect(disjointBodySiteSelections(ear, site("1777777:272741003=7771000"), "withholding")).toBe(false);
});
