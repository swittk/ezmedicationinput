import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("independent closed Site and Time dependencies", () => {
  const body = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00 " +
    "and instill 3 drops in both eyes at 10:00 or instill 4 drops in both eyes at 12:00";
  const right = "if eye pain, omit the right eye at 08:00";
  const left = "if irritation, omit the left eye at 12:00";
  it("retains the exact authored times, amounts and nested alternatives in a long measured coordination", () => {
    const times = Array.from({ length: 12 }, (_, i) => String(i + 6).padStart(2, "0") + ":00");
    const commands = times.map((clock, index) => {
      const amount = index % 4 + 1;
      return (index ? index % 2 ? " or " : " and " : "") +
        "instill " + amount + (amount === 1 ? " drop" : " drops") + " in both eyes at " + clock;
    });
    const parsed = parseSig(commands.join("") + ".", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const canonical = parsed.meta.canonical.course!;
    const rows = canonical.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(times.map((_, i) => i % 4 + 1));
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual(times.map(clock => [clock + ":00"]));
    expect(rows.some(row => row.choice?.nested)).toBe(true);
    const membership = (plan: typeof canonical) => plan.stages.flatMap(stage => stage.administrations.map(row => {
      const path = [];
      for (let choice = row.choice; choice; choice = choice.nested)
        path.push([choice.groupId, choice.branchId]);
      return [row.schedule?.recurrence?.clocks, row.amounts?.[0]?.quantity?.value, path];
    }));
    for (const roundTrip of [importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      expect(membership(roundTrip)).toEqual(membership(canonical));
    }
  });
  it("retains each signed hold view and each native choice in a long guarded coordination", () => {
    const clock = ["06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00"];
    const commands: string[] = [];
    for (let i = 0; i < clock.length; i++) {
      const amount = i % 4 + 1;
      commands.push((i ? i % 2 ? " or " : " and " : "") +
        "instill " + amount + (amount === 1 ? " drop" : " drops") + " in both eyes at " + clock[i]);
    }
    const parsed = parseSig(commands.join("") + "; if eye pain, omit the right eye.", { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.warnings).toEqual([]);
    const course = parsed.meta.canonical.course!;
    for (const roundTrip of [course, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = roundTrip.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(clock.length * 2);
      expect(rows.some(row => row.choice?.nested)).toBe(true);
      for (let i = 0; i < clock.length; i++) {
        const views = rows.filter(row => row.schedule?.recurrence?.clocks?.[0] === clock[i] + ":00");
        expect(views).toHaveLength(2);
        expect(views.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([i % 4 + 1, i % 4 + 1]);
        expect(views[0].choice).toEqual(views[1].choice);
        const held = views.find(row => row.target?.coding?.[0].code === "1290032005");
        const other = views.find(row => row.target?.coding?.[0].code === "1290031003");
        expect(held?.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
        expect(other?.predicate).toBeUndefined();
      }
    }
  });
  it.each([
    { boundary: ";", named: "10:00", executes: true },
    { boundary: ";", named: "23:59", executes: false },
    { boundary: "", named: "10:00", executes: true },
    { boundary: "", named: "23:59", executes: false }
  ])("resolves signed clock $named after optional boundary $boundary", ({ boundary, named, executes }) => {
    const clocks = ["06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00"];
    const body = clocks.map((clock, i) => (i ? i % 2 ? " or " : " and " : "") +
      "instill " + (i % 4 + 1) + (i % 4 ? " drops" : " drop") + " in both eyes at " + clock).join("");
    const parsed = parseSig(body + boundary + " if eye pain, omit the right eye at " + named + ".", { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.warnings.some(warning => warning.includes("Unresolved medication-condition target"))).toBe(!executes);
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(clocks.length * 2);
      const restricted = rows.filter(row => row.predicate);
      expect(restricted).toHaveLength(executes ? 1 : 0);
      if (executes) {
        expect(restricted[0].target?.coding?.[0].code).toBe("1290032005");
        expect(restricted[0].schedule?.recurrence?.clocks).toEqual([named + ":00"]);
        expect(restricted[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
      }
    }
  });
  it("keeps both predicates on one actual timed withholding action", () => {
    const text = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 and " +
      "instill 3 drops in both eyes at 08:00 or instill 4 drops in both eyes at 09:00; " +
      "if eye pain, omit the right eye at 08:00 if needed.";
    const sig = parseSig(text, { locale: "en" });
    expect(sig.warnings).toEqual([]);
    const course = sig.meta.canonical.course!;
    for (const candidate of [course, importCanonicalCourse(toFhirR5Dosages(sig.fhir, sig.course)), importCanonicalCourse(sig.fhirNext)]) {
      const rows = candidate.stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(8);
      const held = rows.filter(a => a.predicate);
      expect(held).toHaveLength(1);
      expect(held[0].target?.coding?.[0].code).toBe("1290032005");
      expect(held[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(held[0].predicate).toMatchObject({
        kind: "not",
        condition: { kind: "all", conditions: [{ kind: "state", name: "eye pain" }, { kind: "state", name: "needed" }] }
      });
    }
  });
  it("retains a guarded choice of clocks as advice without regrouping the doses", () => {
    const input = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 and " +
      "instill 3 drops in both eyes at 08:00 or instill 4 drops in both eyes at 09:00; " +
      "if eye pain, omit the right eye at 10:00 or 11:00.";
    const sig = parseSig(input, { locale: "en" });
    expect(sig.longText).toContain("10:00 or 11:00");
    for (const course of [sig.meta.canonical.course!,
      importCanonicalCourse(toFhirR5Dosages(sig.fhir, sig.course)), importCanonicalCourse(sig.fhirNext)]) {
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows.map(a => a.schedule?.recurrence?.clocks)).toEqual([["06:00:00"], ["07:00:00"], ["08:00:00"], ["09:00:00"]]);
      expect(rows.every(a => !a.predicate && a.choice && !a.choice.nested)).toBe(true);
      expect(rows[0].choice?.groupId).toEqual(rows[1].choice?.groupId);
      expect(rows[2].choice?.groupId).toEqual(rows[3].choice?.groupId);
      expect(rows[0].choice?.groupId).not.toEqual(rows[2].choice?.groupId);
    }
  });
  it("keeps a signed negative instruction executable only for the matching recipient", () => {
    const input = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 and " +
      "instill 3 drops in both eyes at 08:00 or instill 4 drops in both eyes at 09:00; " +
      "if eye pain, do not use in the right eye at 08:00.";
    const sig = parseSig(input, { locale: "en" });
    for (const course of [sig.meta.canonical.course!,
      importCanonicalCourse(toFhirR5Dosages(sig.fhir, sig.course)), importCanonicalCourse(sig.fhirNext)]) {
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(8);
      const held = rows.filter(a => a.predicate);
      expect(held).toHaveLength(1);
      expect(held[0].target?.coding?.[0].code).toBe("1290032005");
      expect(held[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(held[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
    }
  });
  it.each(["before", "after"])("keeps %s an authored relative clock, not an executable recipient", (relation) => {
    const body = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 and " +
      "instill 3 drops in both eyes at 08:00 or instill 4 drops in both eyes at 09:00";
    const sig = parseSig(body + "; if eye pain, omit the right eye " + relation + " 10:00.", { locale: "en" });
    expect(sig.longText).toContain(relation + " 10:00");
    for (const course of [sig.meta.canonical.course!,
      importCanonicalCourse(toFhirR5Dosages(sig.fhir, sig.course)), importCanonicalCourse(sig.fhirNext)]) {
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows.map(a => a.schedule?.recurrence?.clocks)).toEqual([["06:00:00"], ["07:00:00"], ["08:00:00"], ["09:00:00"]]);
      expect(rows.every(a => !a.predicate && a.choice)).toBe(true);
      expect(rows[0].choice?.nested?.groupId).toEqual(rows[1].choice?.nested?.groupId);
      expect(rows[0].choice?.nested?.branchId).not.toEqual(rows[1].choice?.nested?.branchId);
      expect(rows[2].choice?.branchId).not.toEqual(rows[3].choice?.branchId);
    }
  });
  it.each([[right, left], [left, right]])("keeps both actual restrictions without redistributing them", (first, second) => {
    const parsed = parseSig(body + "; " + first + "; " + second + ".", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(8);
      expect(rows.some(row => row.choice?.nested)).toBe(true);
      for (let i = 0; i < rows.length; i += 2) expect(rows[i].choice).toEqual(rows[i + 1].choice);
      const restricted = rows.filter(row => row.predicate);
      expect(restricted.map(row => row.target?.coding?.[0].code)).toEqual(["1290032005", "1290031003"]);
      expect(restricted.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["12:00:00"]]);
      expect(restricted.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 4]);
      expect(restricted.map(row => row.predicate)).toEqual([
        expect.objectContaining({ kind: "not", condition: expect.objectContaining({ kind: "state", name: "eye pain" }) }),
        expect.objectContaining({ kind: "not", condition: expect.objectContaining({ kind: "state", name: "irritation" }) })
      ]);
    }
  });
  it("preserves the choices of the measured program when two conditions select earlier doses", () => {
    const doses = body + " and instill 5 drops in both eyes at 14:00";
    const original = parseSig(doses + ".", { locale: "en" }).meta.canonical.course!;
    const parsed = parseSig([doses, right, left].join("; ") + ".", { locale: "en" });
    const choices = original.stages.flatMap(stage => stage.administrations.map(row => row.choice));
    expect(choices).toHaveLength(5);
    expect(choices[4]).toBeUndefined();
    const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.choice)).toEqual(choices.flatMap(choice => [choice, choice]));
    expect(rows.filter(row => row.predicate).map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 4]);
  });
  it("binds each nested condition to its own withheld dose without making other doses optional", () => {
    const parsed = parseSig([body, right + " if needed", left + " if needed"].join("; ") + ".", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(8);
      const held = rows.filter(row => row.predicate);
      expect(held.map(row => row.target?.coding?.[0].code)).toEqual(["1290032005", "1290031003"]);
      expect(held.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["12:00:00"]]);
      expect(held.map(row => row.predicate)).toMatchObject(["eye pain", "irritation"].map(name => ({
        kind: "not", condition: { kind: "all", conditions: [{ name }, { name: "needed" }] }
      })));
    }
  });

  it("keeps each signed recipient distinct through successive closed scopes", () => {
    const clocks = ["06:00", "08:00", "10:00", "12:00"];
    const holds = clocks.map(clock => "if eye pain, omit the right eye at " + clock);
    const source = [body, ...holds].join("; ") + ".";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.warnings).toEqual([]);
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(8);
      for (let i = 0; i < clocks.length; i++) {
        const pair = rows.filter(row => row.schedule?.recurrence?.clocks?.[0] === clocks[i] + ":00");
        const held = pair.find(row => row.target?.coding?.[0].code === "1290032005");
        const other = pair.find(row => row.target?.coding?.[0].code === "1290031003");
        expect(pair).toHaveLength(2);
        expect(held?.amounts?.[0]?.quantity?.value).toBe(i + 1);
        expect(held?.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
        expect(other?.predicate).toBeUndefined();
        expect(other?.choice).toEqual(held?.choice);
      }
      expect(rows.some(row => row.choice?.nested)).toBe(true);
    }
  });

  it.each([false, true])("requires both conditions when two holds select one position (%s)", reverse => {
    const holds = [right, "if irritation, omit the right eye at 08:00"];
    if (reverse) holds.reverse();
    const parsed = parseSig([body, ...holds].join("; ") + ".", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      const guarded = rows.filter(row => row.predicate);
      expect(rows).toHaveLength(8);
      expect(guarded).toHaveLength(1);
      const selected = guarded[0];
      expect(selected.target?.coding?.[0].code).toBe("1290032005");
      expect(selected.amounts?.[0]?.quantity?.value).toBe(2);
      expect(selected.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(selected.predicate).toMatchObject({
        kind: "all",
        conditions: expect.arrayContaining(["eye pain", "irritation"].map(name =>
          expect.objectContaining({ kind: "not", condition: expect.objectContaining({ kind: "state", name }) })))
      });
      expect(selected.predicate?.kind === "all" && selected.predicate.conditions.length).toBe(2);
    }
  });

  it("keeps the remaining independent hold when an authored clock cannot match", () => {
    const parsed = parseSig(body + "; " + right.replace("at 08:00", "at 15:00") + "; " + left + ".", { locale: "en" });
    expect(parsed.warnings.some(warning => warning.includes("Unresolved"))).toBe(true);
    const members = parsed.meta.canonical.course!.stages.reduce<
      NonNullable<typeof parsed.meta.canonical.course>["stages"][number]["administrations"]
    >((all, stage) => all.concat(stage.administrations), []);
    expect(members.filter(row => row.predicate).map(row => row.schedule?.recurrence?.clocks)).toEqual([["12:00:00"]]);
  });
  it("retains a conditioned ancillary action without sharing the medication hold", () => {
    const parsed = parseSig(body + "; " + right + " and contact the doctor.", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(8);
      const held = rows.filter(row => row.predicate);
      expect(held).toHaveLength(1);
      expect(held[0].target?.coding?.[0].code).toBe("1290032005");
      expect(held[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      const advice = rows.find(row => !row.predicate && row.text?.includes("If eye pain, contact the doctor"));
      expect(advice?.syntax?.instructionGraph?.actions.some(action =>
        action.predicate.semanticClass === "communicate" && action.sourceText === "contact the doctor")).toBe(true);
      expect(advice?.syntax?.instructionGraph?.relations?.map(edge => edge.kind)).toContain("if");
    }
  });

  it("recognizes a fronted predicate and its actual measured recipient incidences", () => {
    const parsed = parseSig("If eye pain, omit the right eye; " + body + ".", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(8);
      expect(rows.some(row => row.choice?.nested)).toBe(true);
      const restricted = rows.filter(row => row.predicate);
      expect(restricted.map(row => row.schedule?.recurrence?.clocks)).toEqual([
        ["06:00:00"], ["08:00:00"], ["10:00:00"], ["12:00:00"]
      ]);
      for (const row of restricted) {
        expect(row.target?.coding?.[0].code).toBe("1290032005");
        expect(row.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
      }
    }
  });

  it("verifies a continued program without splitting later targets that do not match the condition", () => {
    const source = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00; " +
      "if eye pain, omit the right eye at 08:00; and instill 3 drops in both eyes at 10:00 or " +
      "instill 4 drops in both eyes at 12:00.";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.warnings).toEqual([]);
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(6);
      const guarded = rows.filter(row => row.predicate);
      expect(guarded).toHaveLength(1);
      expect(guarded[0].target?.coding?.[0].code).toBe("1290032005");
      expect(guarded[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(guarded[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
      expect(rows.slice(-2).map(row => row.schedule?.recurrence?.clocks)).toEqual([["10:00:00"], ["12:00:00"]]);
      expect(rows.slice(-2).map(row => row.amounts?.[0]?.quantity?.value)).toEqual([3, 4]);
      expect(rows.slice(-2).every(row => !!row.choice)).toBe(true);
    }
  });

});
