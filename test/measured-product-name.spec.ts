import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const q = { orderedAt: from, from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1 };
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each(["PRN nausea", "as needed for nausea"])("retains an unknown measured product before %s", tail => {
  const source = "Measure 5 mL of Fablephen with a syringe and take by mouth " + tail + ".";
  for (const v of views(source)) {
    const { stages } = importCanonicalCourse(v);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], measure = row.syntax?.instructionGraph?.actions[0];
    expect(measure?.args).toMatchObject([
      { role: "amount", quantity: { value: 5, unit: "mL" } },
      { role: "object", text: "Fablephen", span: { start: 16, end: 25 } },
      { role: "material", text: "a syringe", relation: "with" }
    ]);
    expect(measure?.args[1].coding).toBeUndefined();
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual(["nausea"]);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Measure 5 mL of Fablephen with a syringe and take orally as needed for nausea");
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตวง Fablephen 5 มิลลิลิตร");
    expect(hasUntranslatedText(v, "th")).toBe(true);
    expect(nextDueDoses(v, q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...q, dosage: v })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([AdviceArgumentRole.Object, AdviceArgumentRole.Theme, AdviceArgumentRole.Substance, AdviceArgumentRole.Material])(
  "retains the clinic's %s and its separate measuring instrument", role => {
    const options = { instructionConceptMap: {
      Fablephen: { role, code: "clinic", display: "Blue", i18n: { th: "สีฟ้า" } },
      syringe: { role: AdviceArgumentRole.Material, code: "tool", display: "syringe", i18n: { th: "ไซริงค์" } }
    } };
    for (const v of views("Measure 5 mL of Fablephen with syringe and take by mouth PRN nausea.", options)) {
      const row = importCanonicalCourse(v).stages[0].administrations[0];
      const args = row.syntax?.instructionGraph?.actions[0].args;
      expect(args?.[1]).toMatchObject({ role, text: "Fablephen", coding: { code: "clinic" } });
      expect(args?.[2]).toMatchObject({ relation: "with", coding: { code: "tool" } });
      expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("5 mL of Blue with syringe");
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตวงสีฟ้า 5 มิลลิลิตรด้วยไซริงค์");
      expect(hasUntranslatedText(v, "th")).toBe(false);
    }
  });

it.each([
  ["every morning with a syringe", 5, 5],
  ["twice daily", 5, 10],
  ["with oral syringe then take 2 mL every day", 2, 2]
] as const)("keeps the product distinct from the schedule and dose in %s", (tail, dose, total) => {
  for (const v of views("Measure 5 mL of Fablephen " + tail)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[1].text).toBe("Fablephen");
    expect(row.amounts?.[0].quantity?.value).toBe(dose);
    expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(total);
  }
});

it("preserves the calendar course after a measured product", () => {
  for (const v of views("Measure 5 mL of Fablephen for 7 days")) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[1].text).toBe("Fablephen");
    expect(row.schedule?.recurrence?.courseLength?.value).toBe(7);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("of Fablephen for 7 days");
  }
});

it.each([
  ["with", "ด้วย"],
  ["without", "โดยไม่ใช้"]
])("renders the measuring instrument once under %s", (relation, thRelation) => {
  const source = "Measure 5 mL " + relation + " syringe and take by mouth PRN nausea";
  for (const v of views(source)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 5, unit: "mL" } },
      { role: "object", relation, coding: { code: "61968008" } }
    ]);
    const en = formatSig(v, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(v, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain("Measure 5 mL " + relation + " syringe and take orally as needed for nausea");
    expect(en.match(/syringe/gu)).toHaveLength(1);
    expect(th).toContain("ตวง 5 มิลลิลิตร" + thRelation + "กระบอกฉีดยา");
    expect(th.match(/กระบอกฉีดยา/gu)).toHaveLength(1);
  }
});

it.each([AdviceArgumentRole.Theme, AdviceArgumentRole.Object])(
  "separates a clinic %s used as an instrument from one used as the product", role => {
    const options = { instructionConceptMap: {
      prax: { role, code: "ZX", display: "Prax", i18n: { th: "แพรกซ์" } }
    } };
    for (const relation of ["with", "of"]) {
      const source = "Measure 5 mL " + relation + " prax and take by mouth PRN nausea";
      for (const v of views(source, options)) {
        const en = formatSig(v, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(v, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("Measure 5 mL " + relation + " Prax");
        expect(th).toContain(relation === "with" ? "ตวง 5 มิลลิลิตรด้วยแพรกซ์" : "ตวงแพรกซ์ 5 มิลลิลิตร");
        expect(th.match(/แพรกซ์/gu)).toHaveLength(1);
        expect(hasUntranslatedText(v, "th")).toBe(false);
      }
    }
  });

it("keeps a clinic's label for a measured medication even when it uses the generic code", () => {
  const options = { instructionConceptMap: {
    medication: { role: AdviceArgumentRole.Theme, code: "product", display: "Blue", i18n: { th: "สีฟ้า" } }
  } };
  for (const v of views("Measure 3 tablets of medication; swallow", options)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
      role: "theme", text: "medication", coding: { code: "product" }
    });
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Measure 3 tablets of Blue. Then swallow.");
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ตวงสีฟ้า 3 เม็ด. จากนั้นกลืน.");
  }
});

it("keeps an original configured instrument's translated spelling without taking another stock noun", () => {
 const term={role:AdviceArgumentRole.Material,code:"tool",display:"syringe",i18n:{th:"ไซริงค์"}};
 const options={instructionConceptMap:{syringe:term,Fablephen:{role:AdviceArgumentRole.Theme,code:"drug",display:"Blue",i18n:{th:"สีฟ้า"}}}};
 const all=(source:string,opts:ParseOptions)=>{const p=parseSig(source,opts);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>structuredClone(v))};
 for(const v of all("Measure 5 mL of Fablephen with syringe and take by mouth PRN nausea.",options)){
  for(const locale of ["en","th"]){
   const label=formatSig(v,"long",{locale,realizationMode:"normalized"});
   if(locale==="th")expect(label).toContain("ด้วยไซริงค์");
   for(const cold of all(label,{...options,locale})){
    const row=importCanonicalCourse(cold).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length)!;
    expect(row.amounts?.[0].quantity).toMatchObject({value:5,unit:"mL"});
    const measure=row.syntax?.instructionGraph?.actions.find(a=>a.predicate.lemma==="measure");
    expect(measure?.args.map(a=>[a.role,a.coding?.code,a.relation])).toContainEqual(["theme","drug",undefined]);
    expect(measure?.args.map(a=>[a.role,a.coding?.code,a.relation])).toContainEqual(["material","tool","with"]);
    expect(nextDueDoses(cold,q)).toEqual([]);
   }
  }
 }
 const unrelated={instructionConceptMap:{newtool:term}},v=parseSig("ตวง 5 มิลลิลิตรด้วยไซริงค์",unrelated);
 const args=v.meta.canonical.course!.stages.flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.actions??[]).flatMap(a=>a.args);
 expect(args.some(a=>a.coding?.code==="61968008")).toBe(true);
 expect(args.some(a=>a.coding?.code==="tool")).toBe(false);
});
