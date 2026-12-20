import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("repeated administration with a selected Manner and Site", () => {
  it.each([
    ["Apply 1 g cream BID. Apply thinly to the left knee", "thinly", "บาง", "left knee"],
    ["Apply 1 g gel BID, apply gently to the wound", "gently", "เบา", "wound"],
    ["ทา 1 กรัม วันละ 2 ครั้ง; ทาเบาๆ บริเวณที่มีอาการ", "gently", "เบา", "affected area"]
  ])("retains both signed occurrences under one dose in %s", (source, en, th, target) => {
    const selected = parseClauseSign(source).synsem;
    const owner = selected.cont.utterance?.members[0].synsem ?? selected;
    const [first, second] = owner.valence.instructionActions!;
    const manner = owner.valence.instructionManners![0];
    expect(owner.head.dose?.actionBinding?.frame).toBe(first);
    expect(owner.valence.site?.actionOwner).toBe(second);
    expect(manner.frame).toBe(second);
    expect(second.args).toContain(manner.argument);
    expect(owner.valence.instructions).toContain(manner.instruction);
    expect(first.span.end).toBeLessThan(second.span.start);
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target?.text).toBe(target);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).split(en)).toHaveLength(2);
      const thai = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.split(th)).toHaveLength(2);
      expect(thai).toContain("ทา" + th);
    }
  });

  it.each([
    "Apply 1 g cream BID; apply 2 g gently to affected area",
    "Apply 1 g cream BID; apply thinly to affected area at night",
    "Apply 1 g cream BID; apply thinly to affected area as needed",
    "Apply 1 g cream BID; then apply thinly to affected area",
    "Apply 1 g cream BID or apply thinly to affected area",
    "Apply 1 g cream BID; reapply gently to affected area",
    "Apply 1 g to right knee BID; apply thinly to affected area",
    "Apply 1 g cream BID; apply thinly to the right eye"
  ])("keeps the distinct instruction separate in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
    expect(parsed.fhir[1].doseAndRate?.[0]?.doseQuantity?.value).not.toBe(1);
  });

  it.each([
    ["; then apply thinly", "sequence"],
    [" or apply thinly", "alternative"],
    ["; reapply gently", "independent"]
  ])("keeps the authored link in %s", (link, kind) => {
    const source = "Apply 1 g cream BID" + link + " to affected area";
    expect(parseClauseSign(source).synsem.cont.utterance?.links).toMatchObject([{ kind, from: 0, to: 1 }]);
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const course = importCanonicalCourse(wire);
      if (kind === "sequence") expect(course.stages).toHaveLength(2);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
      expect(rows[1].target?.text).toBe("affected area");
      expect(rows[1].amounts?.length ?? 0).toBe(0);
    }
  });

  it.each(["as needed", "at night"])("keeps %s local to the second site", qualifier => {
    const p = parseSig("Apply 1 g cream BID; apply thinly to affected area " + qualifier);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[1].target?.text).toBe("affected area");
      expect(rows[0].schedule?.recurrence?.anchors ?? []).toHaveLength(0);
      if (qualifier === "as needed") expect(rows[1].asNeeded).toBe(true);
      else expect(rows[1].schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
      expect(rows[1].amounts?.length ?? 0).toBe(0);
    }
  });

  it("never treats a negative instruction as the dose's Site", () => {
    const parsed = parseSig("Apply 1 g cream BID; do not apply thinly to affected area");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].site?.text).not.toBe("affected area");
    expect(formatSig(parsed.fhir, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามทา");
  });
});
