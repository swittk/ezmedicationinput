import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, formatSig, hasUntranslatedText,
  importCanonicalCourse, parseSig, toFhirR5Dosages
} from "../src";

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

const base = "Rinse 10 mL twice daily for 30 seconds when pain starts, then do not swallow ";

it.each(["the rinse", "this rinse", "your rinse", "the spray", "a spray"])(
  "keeps the complete object of the warning for %s", text => {
    const source = base + text + ".";
    for (const v of views(parseSig(source))) {
      const before = JSON.stringify(v);
      const members = [];
      for (const stage of importCanonicalCourse(v).stages) members.push(...stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "rinse" } },
        { predicate: { lemma: "swallow" }, polarity: AdvicePolarity.Negate,
          args: [{ role: AdviceArgumentRole.Object, text, span: { start: base.length, end: source.length - 1 } }] }
      ]);
      expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("do not swallow " + text);
      expect(JSON.stringify(v)).toBe(before);
    }
  });

it("keeps an opaque object until a clinic supplies the corresponding noun", () => {
  const source = base + "the rinse.";
  for (const v of views(parseSig(source))) {
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("the rinse");
    expect(hasUntranslatedText(v, "th")).toBe(true);
  }
  const p = parseSig(source, { instructionConceptMap: {
    rinse: { code: "clinic-oral-rinse", role: AdviceArgumentRole.Object, display: "oral rinse", i18n: { th: "น้ำยาบ้วนปาก" } }
  } });
  for (const v of views(p)) {
    const graph = importCanonicalCourse(v).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions[1].args).toMatchObject([{ role: AdviceArgumentRole.Object, conceptId: "clinic-oral-rinse" }]);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามกลืนน้ำยาบ้วนปาก");
  }
});

it("retains the warning's condition and a later measured directive in their respective scopes", () => {
  for (const v of views(parseSig(base + "the rinse if bleeding continues."))) {
    const graph = importCanonicalCourse(v).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 1 }));
    expect(graph?.actions).toHaveLength(2);
  }
  for (const v of views(parseSig(base + "the rinse then take 1 tablet."))) {
    const members = [];
    for (const stage of importCanonicalCourse(v).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[1].asNeeded).toBeFalsy();
  }
});

it("keeps an article quantifying a dosage form under an affirmative administration", () => {
  for (const v of views(parseSig("Use a spray in each nostril twice daily."))) {
    const member = importCanonicalCourse(v).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "spray" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 2 });
  }
});
