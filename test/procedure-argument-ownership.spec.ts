import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src/index";

describe("procedural arguments and their source", () => {
  it.each([
    ["เขย่าขวดก่อนใช้, ตวงยา 5 มล. ด้วยไซริงค์, รับประทานวันละ 3 ครั้ง หลังอาหาร", 5, 5, 3],
    ["ตวงยา 10 มล. ด้วยไซริงค์ รับประทานครั้งละ 5 มล. วันละ 2 ครั้ง", 10, 5, 2]
  ] as const)("keeps the measured syringe amount and the administered dose in %s", (source, volume, dose, frequency) => {
    const parsed = parseSig(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const [row] = projectCanonicalCourse(course).fhir;
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: dose, unit: "mL" });
      expect(row.route?.text).toBe("by mouth");
      expect(row.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      if (frequency === 3) expect(row.timing?.repeat?.when).toEqual(["PC"]);
      const actions = course.stages[0].administrations[0].syntax!.instructionGraph!.actions;
      const measure = actions.find(action => action.predicate.lemma === "measure")!;
      expect(measure.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: volume, unit: "mL" } }),
        expect.objectContaining({ role: "material", relation: "with", text: "ไซริงค์" })
      ]));
      for (const arg of measure.args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    }
  });

  it("round-trips the tool for the preparation and the separate smaller dose after an unmarked boundary", () => {
    const source = "Measure 10 mL with a dosing syringe take 5 mL twice daily.";
    const parsed = parseSig(source);
    const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    for (const input of [parsed.meta.canonical.course!, wire(parsed.fhir), wire(parsed.fhirNext),
      wire(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1 });
      const preparation = row.syntax?.instructionGraph?.actions?.find(action => action.predicate.lemma === "measure");
      expect(preparation?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: 10, unit: "mL" } }),
        expect.objectContaining({ role: "material", relation: "with", text: "a dosing syringe" })
      ]));
      expect(preparation?.args.some(arg => arg.role === "time")).toBe(false);
    }
  });

  it("keeps before-use on shaking and the syringe on measuring when the oral dose is smaller", () => {
    const source = "Shake bottle before use, measure 10 mL with an oral syringe, take 5 mL twice daily";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mL" });
      expect(rows[0].method?.text).toBe("Take");
      expect(rows[0].route?.text).toBe("by mouth");
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = course.stages[0].administrations[0].syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["shake", "measure"]);
      expect(actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "activity", relation: "before", text: "use" })
      ]));
      expect(actions[1].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: { value: 10, unit: "mL" } }),
        expect.objectContaining({ role: "material", relation: "with", text: "an oral syringe" })
      ]));
    }
  });

  it.each([
    ["Measure 10 mL with an oral syringe, take 5 mL after 10 minutes", false],
    ["Shake bottle before use measure 10 mL with water, take 5 mL once daily as needed for pain", true]
  ] as const)("keeps the consuming dose and its authored qualification in %s", (source, asNeeded) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mL" });
      const [member] = course.stages[0].administrations;
      const measure = member.syntax!.instructionGraph!.actions.find(action => action.predicate.lemma === "measure")!;
      expect(measure.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 10, unit: "mL" } }));
      if (asNeeded) {
        expect(rows[0].asNeeded).toBe(true);
        expect(rows[0].asNeededFor?.[0].text).toBe("pain");
        expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      } else {
        const now = "2026-12-01T00:00:00Z";
        expect(nextDueDoses(course, { orderedAt: now, from: now, timeZone: "UTC", limit: 2 }))
          .toEqual(["2026-12-01T00:10:00+00:00"]);
      }
    }
  });

  it("keeps independently authored PRN reasons on their own actions", () => {
    const parsed = parseSig("Measure 10 mL as needed for pain, then take 5 mL as needed for fever");
    expect(parsed.fhir.map(row => row.asNeededFor?.[0].text)).toEqual(["pain", "fever"]);
  });

  it("keeps the old and new patches on their own procedures and the cadence on the application", () => {
    const source = "Remove old patch, apply new patch to clean dry hairless skin twice weekly; rotate sites";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["remove", "apply", "rotate"]);
      expect(graph.actions[0].args).toMatchObject([{ role: "object", text: "old patch" }]);
      expect(graph.actions[1].args).toMatchObject([{ role: "object", text: "new patch" },
        { role: "site", text: "clean dry hairless skin" }]);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.route?.text).toBe("transdermal");
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "wk" });
    }
  });

  it("keeps the needle dwell on the procedure and executes the authored injection time", () => {
    const now = "2026-12-01T00:00:00Z";
    const query = { orderedAt: now, from: now, timeZone: "UTC", limit: 1 };
    const parsed = parseSig("Inject 2 units subcutaneously at 08:00, keep needle in 10 seconds");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const member = course.stages[0].administrations[0];
      const keep = member.syntax!.instructionGraph!.actions.find(action => action.predicate.lemma === "keep")!;
      expect(keep.args).toMatchObject([{ role: "object", text: "needle" },
        { role: "duration", text: "10 seconds", quantity: { value: 10, unit: "s" } }]);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "U" });
      expect(nextDueDoses(course, query)).toEqual(["2026-12-01T08:00:00+00:00"]);
    }
    const timed = parseSig("Inject 2 units subcutaneously in 10 minutes");
    for (const input of [timed.meta.canonical.course!, timed.fhir, timed.fhirNext])
      expect(nextDueDoses(JSON.parse(JSON.stringify(input)), query)).toEqual(["2026-12-01T00:10:00+00:00"]);
  });

  it("keeps coordinated skin preparation and the post-application hand wash on their own actions", () => {
    const source = "Clean the skin and let dry. Apply 1 g to the affected area once daily. Wash hands after applying.";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["clean", "dry", "wash"]);
      const [clean, , wash] = graph.actions;
      expect(clean.args).toMatchObject([{ role: "site", text: "the skin" }]);
      expect(wash.args).toMatchObject([{ role: "site", text: "hands" },
        { role: "activity", relation: "after", text: "applying" }]);
      for (const arg of wash.args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.site?.text).toBe("affected area");
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it("keeps Thai hand preparation as advice for the single measured wound application", () => {
    const source = "ล้างมือแล้วเช็ดมือให้แห้ง. ทายา 1 กรัม บริเวณแผล วันละ 2 ครั้ง. ล้างมือหลังจากทายา.";
    const parsed = parseSig(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["wash", "wipe", "dry", "wash"]);
      expect(graph.actions[3].args).toMatchObject([{ role: "site", text: "มือ" },
        { role: "activity", relation: "after", text: "ทายา" }]);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.text).toBe("wound");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    }
  });

  it("keeps the nested activity on the procedure and the dose on the following administration", () => {
    const source = "Clean external intimate area before rinse with clean water before shake bottle then take 1 tablet daily";
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      const [clean] = graph.actions;
      expect(clean.predicate.lemma).toBe("clean");
      expect(clean.args).toMatchObject([
        { role: "site", text: "external intimate area" },
        { role: "activity", relation: "before", text: "rinse with clean water before shake bottle" }
      ]);
      for (const arg of clean.args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      expect(graph.relations).toMatchObject([{ kind: "then", text: "then", administrationTarget: true }]);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.site).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it("keeps the container and governed time on the preparation before dosing", () => {
    const source = "Shake bottle well before each use, measure 2.5 mL with oral syringe, take by mouth twice daily, rinse oral syringe after each use";
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["shake", "measure", "take", "rinse"]);
    const [shake, measure, , rinse] = graph.actions;
    expect(shake.args).toMatchObject([
      { role: "container", text: "bottle" }, { role: "manner", text: "well" },
      { role: "time", relation: "before", text: "each use" }
    ]);
    expect(measure.args).toMatchObject([{ role: "amount", quantity: { value: 2.5, unit: "mL" } },
      { role: "material", text: "oral syringe" }]);
    expect(rinse.args).toMatchObject([{ role: "object", text: "oral syringe" },
      { role: "time", relation: "after", text: "each use" }]);
    for (const arg of [...shake.args, ...measure.args, ...rinse.args])
      expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
      expect(dosage.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2.5, unit: "mL" });
      expect(dosage.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(dosage.route?.text).toBe("by mouth");
    }
  });

  it("retains the preparation, twice-daily use and terminal prohibition in an unpunctuated course", () => {
    const source = "เขย่าขวดก่อนใช้ เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร ผสมน้ำเล็กน้อยถูให้เกิดฟอง ทำความสะอาดบริเวณภายนอกจุดซ่อนเร้น จากนั้นล้างด้วยน้ำสะอาด ใช้วันละ 2 ครั้ง เช้าเย็น (ห้ามสวนล้างช่องคลอด).";
    const parsed = parseSig(source, { locale: "th" });
    const actions = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "mix", "rub", "clean", "rinse", "douche"]);
    expect(actions[1].args).toMatchObject([{ role: "theme" }, { role: "destination", text: "ฝ่ามือ" },
      { role: "amount", quantity: { range: { low: 1, high: 2 }, unit: "mL" } }]);
    expect(actions[4].args[0]).toMatchObject({ role: "site", text: "บริเวณภายนอกจุดซ่อนเร้น" });
    expect(actions[6]).toMatchObject({ polarity: "negate", args: [{ role: "site", text: "ช่องคลอด" }] });
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
      expect(dosage.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
      expect(dosage.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", when: ["MORN", "EVE"] });
    }
  });

  it("retains unfamiliar wording within an activity", () => {
    const source = "Clean wound before shake mystery bottle";
    const parsed = parseSig(source);
    const [action] = parsed.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!.actions;
    expect(action.args).toMatchObject([
      { role: "site", text: "wound" },
      { role: "activity", relation: "before", text: "shake mystery bottle" }
    ]);
  });

  it("keeps the treatment site when it is authored again on the application", () => {
    const parsed = parseSig("Clean wound, then apply cream to wound");
    const graph = parsed.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    const first = graph.actions[0].args[0], second = graph.actions[1].args[1];
    expect(first).toMatchObject({ role: "site", text: "wound" });
    expect(second).toMatchObject({ role: "site", text: "wound", relation: "to" });
    expect(first.span!.end).toBeLessThan(second.span!.start);
    expect(parsed.fhir[0].site?.text).toBe("wound");
  });
});
