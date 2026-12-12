import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

const query = { from: "2026-01-02T00:00:00Z", orderedAt: "2026-01-02T00:00:00Z", timeZone: "UTC", limit: 3 };

function views(source: string, locale: "en" | "th" = "th") {
  const parsed = parseSig(source, { locale });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(value => {
    const wire = JSON.parse(JSON.stringify(value));
    const course = importCanonicalCourse(wire);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.choice).toBeUndefined();
    const graph = member.syntax!.instructionGraph!;
    const en = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
    return { wire, member, graph, en, th };
  });
}

describe("direct anatomical actions under a prohibition", () => {
  it("shares the prohibition across the two selected alternatives", () => {
    for (const { graph, member, wire, en, th } of views("ห้ามขยี้ตาหรือล้างหน้า")) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["wash", "negate"]
      ]);
      expect(graph.actions[0].args[0]).toMatchObject({ role: "site", coding: { code: "81745001" } });
      expect(graph.actions[1].polaritySource).toBe("shared");
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      expect(member.route).toBeUndefined();
      expect(nextDueDoses(wire, query)).toEqual([]);
      expect(en).toContain("Do not rub the eye; do not wash");
      expect(th).toBe("ห้ามขยี้ตา; ห้ามล้างหน้า.");
    }
  });

  it("leaves a repeated nominalizer dependent on the selected directive", () => {
    for (const { graph, th } of views("หลีกเลี่ยงการขยี้ตาหรือการล้างหน้า")) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["wash", "negate"]
      ]);
      expect(th).toBe("หลีกเลี่ยงการขยี้ตา; ห้ามล้างหน้า.");
    }
  });

  it("keeps both guards and the water complement on Wash", () => {
    for (const { graph, en, th } of views("ถ้าคัน ห้ามขยี้ตาหรือล้างหน้าด้วยน้ำ")) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["wash", "negate"]
      ]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex).sort()).toEqual([0, 1]);
      expect(graph.actions[1].args.some(arg => arg.role === "substance")).toBe(true);
      expect(en).toContain("do not rub the eye and do not wash");
      expect(th).toBe("ถ้าคันห้ามขยี้ตา และห้ามล้างหน้าด้วยน้ำ.");
    }
  });

  it("keeps an affirmative command under the shared guard independent from the prohibition", () => {
    for (const { graph, th } of views("ถ้าคัน ห้ามขยี้ตาและให้ล้างมือ")) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["wash", undefined]
      ]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex).sort()).toEqual([0, 1]);
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "conjunction",
        actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1, explicitRight: true }
      }));
      expect(th).toContain("ห้ามขยี้ตา");
      expect(th).toContain("ล้างมือ");
      expect(th).not.toContain("ห้ามล้างมือ");
    }
  });

  it("keeps the explicit affirmative alternative after the English prohibition", () => {
    for (const { graph, en, th } of views("Do not rub the eye or do wash the hands.", "en")) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["wash", undefined]
      ]);
      expect(en).toBe("Do not rub the eye or do wash hands.");
      expect(th).toBe("ห้ามถูตา หรือ ให้ล้างมือ.");
    }
  });

  it("keeps a bare anatomical object local to Rub", () => {
    for (const { graph, member, wire, en } of views("ขยี้ตา")) {
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["rub"]);
      expect(graph.actions[0].args[0]).toMatchObject({ role: "site", coding: { code: "81745001" } });
      expect(member.route).toBeUndefined();
      expect(nextDueDoses(wire, query)).toEqual([]);
      expect(en).toBe("Rub the eye.");
    }
  });

  it("keeps a locative ophthalmic application distinct from the direct object", () => {
    for (const { graph, member, en } of views("Rub on the eye.", "en")) {
      expect(graph.actions[0].args[0]).toMatchObject({ role: "site", relation: "on" });
      expect(member.route?.coding?.[0]?.code).toBe("54485002");
      expect(en).toBe("Rub the medication on the eye.");
    }
  });

  it("keeps both prohibitions and their authored targets without extending the evening course", () => {
    for (const { graph, wire, en, th } of views("กิน 1 เม็ดตอนเย็น 3 วัน ห้ามขยี้ตาหรือจับปลายหลอด")) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rub", "negate"], ["touch", "negate"]
      ]);
      const [rub, touch] = graph.actions;
      expect([rub.sourceText, touch.sourceText]).toEqual(["ห้ามขยี้ตา", "จับปลายหลอด"]);
      expect(rub.args).toMatchObject([{ role: "site", text: "ตา", conceptId: "eye",
        coding: { system: "http://snomed.info/sct", code: "81745001" } }]);
      expect(touch.args).toMatchObject([{ role: "object", text: "ปลายหลอด", conceptId: "tube-tip" }]);
      expect(en).toContain("Do not rub the eye; do not touch tube tip.");
      expect(th).toContain("ห้ามถูตา; ห้ามสัมผัสปลายหลอด.");
      expect(nextDueDoses(wire, query)).toEqual([
        "2026-01-02T19:00:00+00:00", "2026-01-03T19:00:00+00:00", "2026-01-04T19:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: wire, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(1);
    }
  });
});
