import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src/index";

describe("selected HPSG administration techniques", () => {
  it.each([
    ["Swish 10 mL then wait 30 seconds then spit out", "swish-spit", "swish", "spit", "SWISHSPIT"],
    ["Swish 10 mL and hold for 30 seconds then spit out", "swish-spit", "swish", "spit", "SWISHSPIT"],
    ["Swish 10 mL and hold for 30 seconds then swallow", "swish-swallow", "swish", "swallow", "SWISHSWAL"],
    ["Apply ointment to the upper left eyelid then cover the upper left eyelid with an occlusive dressing",
      "occlusive-dressing", "apply", "cover", "OCDRESTA"],
    ["Apply ointment to both hands then cover the area with an occlusive dressing",
      "occlusive-dressing", "apply", "cover", "OCDRESTA"],
    ["Apply ointment then must cover with an occlusive dressing", "occlusive-dressing", "apply", "cover", "OCDRESTA"]
  ] as const)("closes the actual selected source daughters: %s", (source, kind, head, complement, route) => {
    const selected = parseClauseSign(source)!.synsem.cont.administrationTechnique;
    expect(selected).toMatchObject({ kind, head: { predicate: { lemma: head } },
      complement: { predicate: { lemma: complement } } });
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].administrationTechnique).toBe(kind);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      for (const row of [projection.fhir[0], projection.fhirNext.step[0].component[0]]) {
        expect(row.route?.coding?.some(coding => coding.code === route)).toBe(true);
        if (head === "swish") expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mL" });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(head);
      expect(en).toContain(complement);
      expect(th).toContain(head === "swish" ? "กลั้วปาก" : "ทา");
      expect(th).toContain(complement === "spit" ? "บ้วน" : complement === "swallow" ? "กลืน" : "ปิดคลุม");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "Swish 10 mL then swallow then spit out",
    "Swish 10 mL then swallow and spit out",
    "Swish 10 mL then swallow then wait 30 seconds then spit out",
    "Swish 10 mL then spit and swallow",
    "Swish 10 mL then may swallow",
    "Do not swish 10 mL then spit out",
    "Apply ointment then cover the left knee with an occlusive dressing",
    "Apply ointment to the upper left eyelid then cover the lower left eyelid with an occlusive dressing",
    "Apply ointment to the left knee then cover the affected area behind the left ear with an occlusive dressing"
  ])("preserves contradictory, qualified or different-recipient actions without a compound route: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].administrationTechnique).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      for (const row of [projection.fhir[0], projection.fhirNext.step[0].component[0]])
        expect(row.route?.coding?.some(coding => ["SWISHSPIT", "SWISHSWAL", "OCDRESTA"].includes(coding.code!)) ?? false)
          .toBe(false);
    }
  });

  it("does not replace the established clock on a measured swish with an unscheduled technique", () => {
    const parsed = parseSig("Swish 10 mL at 08:00 and hold for 30 seconds then swallow");
    const clone = <T,>(input: T): T => JSON.parse(JSON.stringify(input));
    const r6 = clone(parsed.fhirNext);
    const start = "2027-01-01T00:00:00Z";
    for (const input of [clone(parsed.meta.canonical.course!), clone(parsed.fhir), r6]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity)
        .toMatchObject({ value: 10, unit: "mL" });
      expect(nextDueDoses(input, { from: start, orderedAt: start, timeZone: "UTC", limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
    }
  });

  it.each([
    ["Swish 10 mL at 08:00 and hold for 30 seconds then swallow", "hold", "swallow", "SWISHSWAL", "2027-01-02T08:00:00+00:00"],
    ["Swish 10 mL BID then wait 30 seconds then spit out", "wait", "spit", "SWISHSPIT", "2027-01-01T20:00:00+00:00"]
  ])("keeps the complete technique and independent authored timing across fresh views: %s", (source, middle, terminal, route, secondDue) => {
    const parsed = parseSig(source);
    const clone = <T,>(input: T): T => JSON.parse(JSON.stringify(input));
    const r6 = clone(parsed.fhirNext);
    const start = "2027-01-01T00:00:00Z";
    for (const input of [clone(parsed.meta.canonical.course!), clone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      r6, clone(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const actual = members[0];
      expect(actual.amounts?.[0]?.quantity).toMatchObject({ value: 10, unit: "mL" });
      const graph = actual.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["swish", middle, terminal]);
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "s" } }));
      expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "then", fromActionIndex: 1, toActionIndex: 2 }));
      expect(projectCanonicalCourse(course).fhir[0].route?.coding?.some(c => c.code === route)).toBe(true);
      expect(nextDueDoses(input, { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } }))
        .toEqual(["2027-01-01T08:00:00+00:00", secondDue]);
    }
  });

  it("retains the quantified topical head, its dressing, cadence and supply", () => {
    const source = "Apply 1 FTU to the left knee twice daily then cover with an occlusive dressing";
    const parsed = parseSig(source);
    expect(parseClauseSign(source)?.synsem.cont.administrationTechnique?.kind).toBe("occlusive-dressing");
    const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), projection = projectCanonicalCourse(importCanonicalCourse(input));
      for (const row of [projection.fhir[0], projection.fhirNext.step[0].component[0]]) {
        expect(row.route?.coding?.some(coding => coding.code === "OCDRESTA")).toBe(true);
        expect(row.method?.coding?.some(coding => coding.code === "447056002")).toBe(true);
        expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "FTU" });
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "FTU" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("cover with an occlusive dressing");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ปิดคลุมด้วยแผ่นปิดแบบทึบ");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

});
