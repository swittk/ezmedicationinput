import { expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, parseSig, importCanonicalCourse, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import {resolveBodySitePhrase} from "../src/body-site-grammar";
it("renders the selected nested anatomical target without making its display a grammar decision",()=>{
  const source="Apply 1 g to below back of head", stock=getInstructionActionLocaleAdapter("en");
  let calls=0;
  try {
    registerInstructionActionLocaleAdapter({...stock, bodySiteDisplay(features) {
      calls++;
      return features.kind==="partitive" ? "posterior region of the "+features.whole.text : stock.bodySiteDisplay!(features);
    }});
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const parsed=parseSig(source), expected={targetText:"posterior region of the head",targetCoding:{code:"182322006"},sourceText:"below back of head"};
    expect(parsed.meta.canonical.clauses[0].site?.spatialRelation).toMatchObject(expected);
    for(const input of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir,parsed.course), parsed.fhirNext]) {
      const saved=JSON.parse(JSON.stringify(input));
      expect(JSON.stringify(saved)).not.toContain('"targetFeatures"');
      const row = projectCanonicalCourse(importCanonicalCourse(saved)).fhir[0];
      const ext=row.site?.extension?.find(value=>value.url.endsWith("body-site-spatial-relation"));
      expect(JSON.stringify(ext)).toContain("posterior region of the head");
      expect(JSON.stringify(ext)).toContain("182322006");
    }
    expect(calls).toBeGreaterThan(0);
    const options={siteCodeMap:{"back of knee":{text:"back of knee",i18n:{en:"back of knee"}}}};
    const bare=resolveBodySitePhrase("below back of knee",options.siteCodeMap);
    expect(bare?.spatialRelation).toMatchObject({targetText:"posterior region of the knee"});
    expect(bare?.spatialRelation?.targetCoding).toBeUndefined();
    const supplied = { relationText: "below", targetText: "authored clinic target", sourceText: "clinic field" };
    expect(resolveBodySitePhrase("clinic field",{ "clinic field": { spatialRelation: supplied } })?.spatialRelation)
      .toBe(supplied);
  } finally {registerInstructionActionLocaleAdapter(stock);}
});
