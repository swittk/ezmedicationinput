import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

const prnOf = (source: string) => parseSig(source).meta.canonical.clauses[0].prn;

describe("feel/get select the same finite finding as have/are", () => {
  it.each([
    ["you feel dizzy", "404640003", "เวียนศีรษะ"],
    ["you feel pain", "22253000", "ปวด"],
    ["you get a headache", "25064002", "ปวดศีรษะ"],
    ["the patient feels dizzy", "404640003", "เวียนศีรษะ"]
  ])("reads %s as a condition", (clause, code, thai) => {
    for (const lead of ["when", "if"]) {
      const source = `Take 1 tablet ${lead} ${clause}`;
      const result = parseSig(source);
      expect(result.longText).toBe(`Take 1 tablet orally as needed if ${clause}.`);
      expect(parseSig(source, { locale: "th" }).longText).toContain(`ใช้เมื่อ${thai}`);
      expect(prnOf(source)?.reasons?.[0]).toMatchObject({
        text: clause, predicate: { role: "condition", coding: { code } }
      });
    }
  });

  it("treats prn without when/if the same for feel as for have", () => {
    expect(parseSig("Take 1 tablet prn you feel dizzy").longText)
      .toBe("Take 1 tablet orally as needed for you feel dizzy.");
    expect(parseSig("Take 1 tablet prn you have pain").longText)
      .toBe("Take 1 tablet orally as needed for you have pain.");
  });

  it("keeps an unregistered state uncoded and verbatim", () => {
    const source = "Take 1 tablet if you feel anxious";
    expect(parseSig(source).longText).toBe("Take 1 tablet orally as needed if you feel anxious.");
    expect(prnOf(source)?.reasons?.[0].coding).toBeUndefined();
    expect(parseSig(source, { locale: "th" }).longText).toContain("you feel anxious");
  });

  it("keeps the subjectless gerund wording", () => {
    expect(parseSig("Take 1 tablet when feeling dizzy").longText)
      .toBe("Take 1 tablet orally as needed when feeling dizzy.");
  });

  it("keeps a negated finding negated", () => {
    expect(prnOf("Take 1 tablet if you feel no pain")?.reasons?.[0].predicate)
      .toMatchObject({ operator: "not" });
  });
});
