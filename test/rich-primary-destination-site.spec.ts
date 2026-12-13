import { describe, expect, it, vi } from "vitest";
import { formatSig, parseSig, parseInstructionActions, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";
import { richGraphAdministrationTail } from "../src/format";
import { realizeSelectedInstructionAction } from "../src/instruction-graph";

describe("current primary Destination wording", () => {
  it.each([
    "pour product into the palm 2 mL",
    "เทผลิตภัณฑ์ลงฝ่ามือ 2 มิลลิลิตร"
  ])("renders the shared anatomical destination once across native and wire views: %s", source => {
    const parsed = parseSig(source);
    for (const input of [
      structuredClone(parsed.meta.canonical.course!),
      JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))
    ]) {
      const before = structuredClone(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale });
        const label = locale === "en" ? "palm" : "ฝ่ามือ";
        expect(text.split(label).length - 1, text).toBe(1);
      }
      expect(input).toEqual(before);
    }
  });

  it("keeps an edited canonical Site even when its retained code still matches", () => {
    const parsed = parseSig("pour product into the palm 2 mL");
    const clause = structuredClone(parsed.meta.canonical.clauses[0]);
    clause.site!.text = "clinic target";
    const action = clause.instructionGraph!.actions.find(value => value.predicate.lemma === "pour")!;
    expect(richGraphAdministrationTail(clause, action, { activities: [] }, {
      site: "to clinic target", coversSingleEvent: false
    })).toEqual(["to clinic target"]);
  });

  it("keeps a counted canonical target beyond the single Destination label", () => {
    const parsed = parseSig("pour product into the palm 2 mL");
    const clause = structuredClone(parsed.meta.canonical.clauses[0]);
    clause.site!.administrationTargetCount = 2;
    const action = clause.instructionGraph!.actions.find(value => value.predicate.lemma === "pour")!;
    expect(richGraphAdministrationTail(clause, action, { activities: [] }, {
      site: "to both palms", coversSingleEvent: false
    })).toEqual(["to both palms"]);
  });

  it("keeps a canonical Site whose current label is absent", () => {
    const parsed = parseSig("pour product into the palm 2 mL");
    const clause = structuredClone(parsed.meta.canonical.clauses[0]);
    delete clause.site!.text;
    const action = clause.instructionGraph!.actions.find(value => value.predicate.lemma === "pour")!;
    expect(richGraphAdministrationTail(clause, action, { activities: [] }, {
      site: "to the palm", coversSingleEvent: false
    })).toEqual(["to the palm"]);
  });
});

describe("anatomical Destination locale provider", () => {
  it("retains the complete source when the anatomical wording provider declines", () => {
    const locale = "th-x-destination-decline";
    const previous = getInstructionActionLocaleAdapter(locale);
    const provider = vi.fn(() => undefined);
    registerInstructionActionLocaleAdapter({ ...getInstructionActionLocaleAdapter("th"), locale, bodySiteTranslation: provider });
    try {
      const [action] = parseInstructionActions("pour product into the palm 2 mL");
      const before = structuredClone(action);
      expect(realizeSelectedInstructionAction(action, locale)).toContain("palm");
      expect(provider).toHaveBeenCalledWith("the palm", "731973001");
      expect(action).toEqual(before);
    } finally {
      registerInstructionActionLocaleAdapter(previous);
    }
  });

  it("keeps a non-anatomical Destination outside the body-site wording provider", () => {
    const locale = "th-x-destination-opaque";
    const previous = getInstructionActionLocaleAdapter(locale);
    const provider = () => "unrelated site";
    registerInstructionActionLocaleAdapter({ ...getInstructionActionLocaleAdapter("th"), locale, bodySiteTranslation: provider });
    try {
      const [action] = parseInstructionActions("pour product into the clinic vessel 2 mL");
      const before = structuredClone(action);
      const rendered = realizeSelectedInstructionAction(action, locale);
      expect(rendered).toContain("clinic vessel");
      expect(rendered).not.toContain("unrelated site");
      expect(action).toEqual(before);
    } finally {
      registerInstructionActionLocaleAdapter(previous);
    }
  });
});
