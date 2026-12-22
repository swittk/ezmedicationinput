import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(source: string, locale: "en" | "th" = "en") {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(input => importCanonicalCourse(JSON.parse(JSON.stringify(input))));
}

it.each([
  ["en", "Take Mentora at 07:30; take Nevira at 19:45; take Mentora at 21:00; take Praxen at 22:15"],
  ["th", "กิน Mentora เวลา 07:30; กิน Nevira เวลา 19:45; กิน Mentora เวลา 21:00; กิน Praxen เวลา 22:15"]
] as const)("keeps repeated names and their authored clock links in %s", (locale, source) => {
  for (const course of views(source, locale)) {
    const rows = course.stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule).toBeUndefined();
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.args.map(arg => [arg.role, arg.normalized]))).toEqual([
      [["object", "mentora"], ["time", "07:30:00"]],
      [["object", "nevira"], ["time", "19:45:00"]],
      [["object", "mentora"], ["time", "21:00:00"]],
      [["object", "praxen"], ["time", "22:15:00"]]
    ]);
    expect(graph.relations).toMatchObject([0, 1, 2].map(i => ({
      kind: "then", text: ";", implicit: true, fromActionIndex: i, toActionIndex: i + 1
    })));
    for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  }
});

it("keeps the measured bedtime dose separate from the named morning object", () => {
  for (const course of views("Take Mentora at 08:00; Take 2 capsules at bedtime")) {
    const rows = course.stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { args: [{ role: "object", text: "Mentora" }, { role: "time", normalized: "08:00:00" }] }
    ]);
    expect(rows[1].amounts).toMatchObject([{ quantity: { value: 2, unit: "cap" } }]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(rows[1].schedule?.recurrence?.clocks).toBeUndefined();
  }
});

it("keeps the alternatives separate when the two named actions are disjoined", () => {
  for (const course of views("Take Mentora at 08:00 or Take Nevira at 19:45")) {
    const rows = course.stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    expect(rows.map(r => r.syntax?.instructionGraph?.actions[0].args[1].normalized)).toEqual(["08:00:00", "19:45:00"]);
  }
});
