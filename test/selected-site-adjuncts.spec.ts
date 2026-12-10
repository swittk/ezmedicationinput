import { describe, expect, it } from "vitest";
import { AdviceArgumentRole as Role, AdvicePolarity, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";
import { parseClauseSign } from "../src/parser";

describe("selected site adjunct daughters", () => {
  it.each(["Reapply 1 g to the skin gently", "Reapply 1 g gently to the skin"])(
    "keeps one measured Reapply with its known site and manner: %s", source => {
    const program = parseInstructionActionProgram(source);
    const action = program.frames.find(frame => frame.predicate.lemma === "reapply");
    expect(action?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: Role.Amount, quantity: { value: 1, unit: "g" } }),
      expect.objectContaining({ role: Role.Site, coding: expect.objectContaining({ code: "181469002" }) }),
      expect.objectContaining({ role: Role.Manner, conceptId: "gently" })
    ]));
    expect(action?.args.filter(arg => arg.role === Role.Object)).toEqual([]);
    expect(program.opaque).toBeUndefined();
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
    expect(parsed.fhir[0]?.method?.text).toContain("Reapply");
    expect(parsed.fhir[0]?.site?.coding).toContainEqual(expect.objectContaining({ code: "181469002" }));
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/1 g/g)).toHaveLength(1);
      expect(en.match(/reapply/gi)).toHaveLength(1);
      expect(en.match(/gently/gi)).toHaveLength(1);
      expect(en).toMatch(/skin/i);
      expect(th).toContain("ทาซ้ำ");
      expect(th).toContain("เบาๆ");
      expect(th).toContain("ผิวหนัง");
    }
  });

  it("does not duplicate the amount when the known site has no adjunct", () => {
    const source = "Reapply 1 g to the skin";
    const action = parseInstructionActionProgram(source).frames[0];
    expect(action?.args.filter(arg => arg.role === Role.Amount)).toHaveLength(1);
    expect(action?.args.some(arg => arg.role === Role.Manner)).toBe(false);
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/1 g/g)).toHaveLength(1);
    }
  });

  it("keeps a bare measured Reapply as one administration", () => {
    const parsed = parseSig("Reapply 1 g");
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe("Reapply 1 g topically.");
      expect(th).toBe("ทาซ้ำครั้งละ 1 g บริเวณผิวหนัง.");
    }
  });

  it("composes both event daughters after a bilateral site without a numerical dose", () => {
    const source = "Spread cream thinly over both elbows morning and evening; avoid broken skin";
    const action = parseInstructionActionProgram(source).frames.find(frame => frame.predicate.lemma === "spread");
    expect(action?.args).toContainEqual(expect.objectContaining({
      role: Role.Site, text: "both elbows", relation: "on"
    }));
    expect(action?.args.filter(arg => arg.role === Role.Time)).toHaveLength(2);
    expect(action?.args.some(arg => arg.role === Role.Manner)).toBe(true);
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(parsed.longText).toMatch(/cream.*elbows/i);
    expect(parsed.longText.match(/morning/gi)).toHaveLength(1);
    expect(parsed.longText.match(/evening/gi)).toHaveLength(1);
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    expect(parsed.fhir[0]?.additionalInstruction?.some(item => item.coding?.some(coding => coding.code === "420162004"))).toBe(true);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/elbow/i);
      expect(en.match(/spread/gi)).toHaveLength(1);
      expect(en.match(/cream/gi)).toHaveLength(1);
      expect(en.match(/morning/gi)).toHaveLength(1);
      expect(en.match(/evening/gi)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.match(/เกลี่ย/gu)).toHaveLength(1);
      expect(th.match(/ครีม/gu)).toHaveLength(1);
      expect(th.match(/ตอนเช้า/gu)).toHaveLength(1);
      expect(th.match(/ตอนเย็น/gu)).toHaveLength(1);
      expect(en).toMatch(/avoid broken skin/i);
      expect(en).not.toMatch(/on the morning/i);
    }
  });

  it("keeps a negative measured Reapply as advice with its complete arguments", () => {
    const source = "Do not reapply 1 g to the skin gently";
    const action = parseInstructionActionProgram(source).frames.find(frame => frame.predicate.lemma === "reapply");
    expect(action?.polarity).toBe(AdvicePolarity.Negate);
    expect(action?.args.map(arg => arg.role)).toEqual(expect.arrayContaining([Role.Amount, Role.Site, Role.Manner]));
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    expect(parsed.fhir[0]?.method).toBeUndefined();
    expect(parsed.fhir[0]?.route).toBeUndefined();
    expect(parsed.longText).toMatch(/do not reapply/i);
  });

  it("keeps an uncoded qualifier on the registered area noun, separate from its manner", () => {
    const source = "Reapply 1 g to the marked area gently";
    const action = parseInstructionActionProgram(source).frames.find(frame => frame.predicate.lemma === "reapply");
    const site = action?.args.find(arg => arg.role === Role.Site);
    expect(site).toMatchObject({ text: "the marked area", relation: "to" });
    expect(site?.coding).toBeUndefined();
    expect(site?.conceptId).toBeUndefined();
    expect(action?.args.some(arg => arg.role === Role.Object)).toBe(false);
    expect(action?.args.find(arg => arg.role === Role.Manner)).toMatchObject({ text: "gently", conceptId: "gently" });
  });

  it("does not split an unresolved site without a recognized nominal head", () => {
    const source = "Reapply 1 g to the Zorbix gently";
    const action = parseInstructionActionProgram(source).frames.find(frame => frame.predicate.lemma === "reapply");
    const site = action?.args.find(arg => arg.role === Role.Site);
    expect(site).toMatchObject({ text: "the Zorbix gently", relation: "to" });
    expect(site?.coding).toBeUndefined();
    expect(site?.conceptId).toBeUndefined();
    expect(action?.args.some(arg => arg.role === Role.Object || arg.role === Role.Manner)).toBe(false);
  });
});

describe("selected warning target ownership", () => {
  it.each([
    { source: "Apply 1 g daily; avoid eyes", predicate: "avoid", negative: false },
    { source: "Apply 1 g daily; หลีกเลี่ยงตา", predicate: "avoid", negative: false },
    { source: "Apply 1 g daily; you should avoid eyes", predicate: "avoid", negative: false },
    { source: "Apply 1 g daily; do not apply to the eyes", predicate: "apply", negative: true }
  ])("keeps the warning site outside the administration: $source", ({ source, predicate, negative }) => {
    const selected = parseClauseSign(source);
    if (source === "Apply 1 g daily; avoid eyes") {
      expect(selected?.synsem.valence.site).toMatchObject({
        attachmentClass: "procedure",
        coding: { code: "81745001" },
        actionOwner: { force: "warning", predicate: { lemma: "avoid" } }
      });
    }
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site).toBeUndefined();
      expect(rows[0].route?.coding).toContainEqual(expect.objectContaining({ code: "6064005" }));
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const frame = course.stages[0].administrations[0].syntax.instructionGraph?.actions.find(action =>
        action.predicate.lemma === predicate && (negative ? action.polarity === AdvicePolarity.Negate : true));
      expect(frame?.args).toContainEqual(expect.objectContaining({
        role: Role.Site, coding: expect.objectContaining({ code: "81745001" })
      }));
      expect(frame?.sourceText).toBe(source.slice(frame!.span.start, frame!.span.end));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/apply 1 g topically once daily/i);
      expect(en.match(/eyes?/gi)).toHaveLength(1);
      expect(th.match(/ตา/gu)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    { source: "Apply 1 g to the eye daily", code: "81745001" },
    { source: "Wash hands daily", code: "85562004" },
    { source: "Apply 1 g to the arm daily; avoid eyes", code: "53120007" }
  ])("retains the selected affirmative administration site: $source", ({ source, code }) => {
    expect(parseClauseSign(source)?.synsem.valence.site).toMatchObject({
      attachmentClass: "administration", coding: { code }
    });
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows[0].site?.coding).toContainEqual(expect.objectContaining({ code }));
    }
  });

  it("keeps an independent warning free of an invented administration", () => {
    const parsed = parseSig("Avoid eyes");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows[0].site).toBeUndefined();
      expect(rows[0].route).toBeUndefined();
      expect(rows[0].method).toBeUndefined();
      expect(rows[0].doseAndRate).toBeUndefined();
      expect(rows[0].timing).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Avoid the eye.");
    }
  });
});

describe("reviewc88 selected PRN extent order", () => {
  it.each(["head-first", "full-first"])("preserves a full selected indication with %s coding precedence", order => {
    const phrase = "pain to the left knee", source = "Apply 1 patch as needed for " + phrase + " daily";
    const head = { text: "pain", resolution: { text: "pain",
      coding: { system: "http://snomed.info/sct", code: "22253000" } } };
    const full = { text: phrase, resolution: { text: phrase,
      coding: { system: "http://snomed.info/sct", code: "22253000:363698007=82169009" } } };
    const selections = order === "head-first" ? [head, full] : [full, head];
    const options = { prnReasonSelections: selections }, saved = JSON.stringify(options);
    const parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site).toBeUndefined();
      expect(rows[0].asNeededFor?.[0]).toMatchObject({ text: phrase, coding: [selections[0].resolution.coding] });
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "patch" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(saved);
  });
});
