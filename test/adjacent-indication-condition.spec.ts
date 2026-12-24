import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("adjacent indication and action condition", () => {
  it.each([
    ["อมใต้ลิ้นครั้งละ 1 เม็ด เมื่อเจ็บหน้าอก ถ้ายังเจ็บให้อมซ้ำ", "29857009", "persists", "repeat-suck"],
    ["รับประทาน 1 เม็ด เมื่อปวด ถ้ายังปวดให้รับประทานซ้ำ", "22253000", "persists", "repeat"],
    ["Take 1 tablet as needed for chest pain if pain persists repeat", "29857009", "persists", "repeat"],
    ["Take 1 tablet PRN nausea if nausea persists consult your doctor", "422587007", "persists", "consult"],
    ["Apply 1 g when itching if itching persists stop use", "418363000", "persists", "stop"],
    ["Take 1 tablet as needed for fever if fever worsens seek medical attention", "386661006", "worsens", "consult"]
  ])("retains both selected predicates in %s", (source, code, aspect, lemma) => {
    const sign = parseClauseSign(source);
    expect(sign.evidence.some(entry => entry.rule === "hpsg.lex.prn")).toBe(true);
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].prn?.reason?.coding?.code).toBe(code);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).toBe(true);
      const graph = members[0].syntax?.instructionGraph!;
      const guard = graph.relations!.find(relation => relation.kind === "if")!;
      expect(guard.condition).toMatchObject({ aspect });
      expect(graph.actions[guard.toActionIndex].predicate.lemma).toBe(lemma);
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.split("as needed")).toHaveLength(2);
      expect(en.toLowerCase()).toContain("if ");
      expect(en).toContain(aspect);
    }
  });

  it.each(["pain when walking", "pain if severe"])("keeps %s from becoming alternative symptoms", reason => {
    const parsed = parseSig("Take 1 tablet as needed for " + reason);
    const en = formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain(reason);
    expect(en).not.toContain("pain or ");
  });

  it.each([["fever","386661006","."],["pain","22253000",". Repeat"]])("keeps an independently qualified persistent %s out of the PRN reason list",(finding,code,tail)=>{
    const p=parseSig("Take 1 tablet as needed for pain if "+finding+" persists"+tail);
    for(const v of [p.meta.canonical.course!,structuredClone(p.fhir),structuredClone(p.fhirNext)]){
      for(const locale of ["en","th"]){
        const norm=formatSig(v,"long",{locale,realizationMode:"normalized"}),cold=parseSig(norm,{locale});
        const c=importCanonicalCourse(cold.meta.canonical.course!),dose=c.stages.flatMap(s=>s.administrations).find(m=>m.amounts?.length)!;
        expect(dose.amounts![0].quantity.value).toBe(1);expect(dose.asNeeded).toBe(true);
        expect(cold.meta.canonical.clauses[0].prn?.reasons?.map(x=>x.coding?.code)).toEqual(["22253000"]);
        expect(dose.predicate).toMatchObject({kind:"state",name:"persists:"+finding,finding:{code},wording:{aspect:"persists"}});
      }
    }
  });

  it("prefers the registered whole indication over separate symptom words", () => {
    const text = "pain if pain persists";
    const parsed = parseSig("Take 1 tablet as needed for " + text + " repeat", {
      prnReasonMap: { [text]: { text, coding: { system: "urn:clinic", code: "E02", display: "Selected" } } }
    });
    expect(parsed.meta.canonical.clauses[0].prn?.reason?.coding?.code).toBe("E02");
  });
});
