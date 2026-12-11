import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig } from "../src";

const daily = "รับประทาน 1 เม็ดวันละ 2 ครั้ง ";
const warning = "ถ้ามีไข้ห้ามกินยานี้และติดต่อแพทย์ทันที";
const english = "If dizzy, do not take it and call your doctor immediately.";

function readings(source: string, locale: "en" | "th", alias?: string) {
  const parsed = parseSig(source, { locale, instructionConceptMap: alias
    ? { [alias]: { role: AdviceArgumentRole.Object, code: "clinic-alias", display: alias } } : undefined });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(value => {
    const copy = JSON.parse(JSON.stringify(value));
    const member = importCanonicalCourse(copy).stages[0].administrations[0];
    return { graph: member.syntax!.instructionGraph!,
      en: formatSig(copy, "long", { locale: "en", realizationMode: "normalized" }),
      th: formatSig(copy, "long", { locale: "th", realizationMode: "normalized" }) };
  });
}

it.each([
  [warning, "th", "contact"],
  [daily + warning, "th", "contact"],
  ["ถ้าเวียนหัวห้ามหยอดยานี้และติดต่อแพทย์ทันที", "th", "contact"],
  [english, "en", "call"],
  ["Take 1 tablet twice daily. " + english, "en", "call"]
] as const)("keeps the negative administration and affirmative urgent contact in %s", (source, locale, lemma) => {
  for (const { graph, en, th } of readings(source, locale)) {
    expect(graph.actions).toHaveLength(2);
    const [take, contact] = graph.actions;
    expect(take.polarity).toBe("negate");
    expect(take.args.map(arg => arg.role)).toEqual(["object"]);
    expect(contact).toMatchObject({ force: "sequence", predicate: { lemma } });
    expect(contact.polarity).toBeUndefined();
    expect(contact.args.map(arg => arg.conceptId)).toEqual(["doctor", "immediacy"]);
    expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
    if (locale === "th") {
      expect(take.args[0].text).toBe("ยานี้");
      expect(en).toContain("this medication");
      expect(th).toContain("ติดต่อแพทย์ทันที");
      expect(th).not.toContain("ห้ามติดต่อ");
    }
    expect(en.match(/immediately/gi)).toHaveLength(1);
    expect(th.match(/ทันที/g)).toHaveLength(1);
  }
});

it("retains the earlier medication Time independently of the recipient's urgency", () => {
  for (const { graph } of readings("ถ้ามีไข้ห้ามกินยานี้ก่อนนอนและโทรติดต่อคลินิกทันที", "th")) {
    expect(graph.actions[0].args[1]).toMatchObject({ role: "time", relation: "before" });
    expect(graph.actions[1].force).toBe("sequence");
    expect(graph.actions[1].args.map(arg => arg.conceptId)).toEqual(["clinic", "immediacy"]);
  }
});

it("keeps the predicate local when the condition follows the prohibition", () => {
  for (const { graph } of readings("ห้ามกินยานี้ถ้ามีไข้และติดต่อแพทย์", "th")) {
    expect(graph.actions.map(a => a.force)).toEqual(["warning", "sequence"]);
    expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0]);
  }
});

it.each(["และห้ามติดต่อแพทย์ทันที", "หรือโทรติดต่อแพทย์", "และห้ามขับรถ"])(
  "preserves the second prohibition or disjunction in %s", tail => {
    for (const { graph } of readings(daily + "ถ้ามีไข้ห้ามกินยานี้" + tail, "th"))
      expect(graph.actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
  });

it("requires the medication noun on the selected head", () => {
  for (const { graph } of readings(daily + "ถ้ามีไข้ห้ามกินนี้และติดต่อแพทย์", "th"))
    expect(graph.actions[0].args[0].text).toBe("นี้");
});

it.each([[warning, "th", "ทันที"], [english, "en", "immediately"]] as const)(
  "respects a registered object in the Time position in %s", (source, locale, alias) => {
    for (const { graph } of readings(source, locale, alias))
      expect(graph.actions[1].args.map(a => a.role)).toEqual(["object"]);
  });

it("keeps a registered demonstrative on its own source", () => {
  for (const { graph } of readings(daily + warning, "th", "นี้"))
    expect(graph.actions[0].args[0]).toMatchObject({ text: "นี้", conceptId: "clinic-alias" });
});

it("retains an explicit following activity", () => {
  for (const { graph } of readings("Call your doctor immediately after taking your dose.", "en"))
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
});
