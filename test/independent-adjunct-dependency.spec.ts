import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function read(source: string, locale: "en" | "th") {
  const result = parseSig(source, { locale });
  return [result.meta.canonical.course!, result.fhir, result.fhirNext].map(wire =>
    importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations));
}

it("keeps the local schedule and opaque authored wording with each separate recipient", () => {
  const names = ["Fablephen", "Koryl", "Nivox", "Qwidge", "Frooble", "Veloma", "Rynthol", "Tesava"];
  const source = names.map((name, i) =>
    "Take " + (i % 2 + 1) + (i % 2 ? " tablets " : " tablet ") + name + (i % 2 ? " each evening." : " each morning.")
  ).join(" ");
  for (const members of read(source, "en")) {
    expect(members).toHaveLength(names.length);
    for (let i = 0; i < names.length; i++) {
      expect(members[i].amounts?.[0]?.quantity?.value).toBe(i % 2 + 1);
      expect(members[i].schedule?.recurrence?.anchors).toEqual([i % 2 ? "EVE" : "MORN"]);
      expect(members[i].additionalInstructions?.map(row => row.text)).toContain(names[i]);
    }
  }
});

it("does not discard a real shared cadence or its different selected times", () => {
  for (const members of read("Take 1 tablet at 7 am and 2 tablets at 8 pm every day.", "en")) {
    expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.schedule?.recurrence?.clocks,
      member.schedule?.recurrence?.period, member.schedule?.recurrence?.periodUnit])).toEqual([
      [1, ["07:00:00"], 1, "d"], [2, ["20:00:00"], 1, "d"]
    ]);
  }
});

it.each([
  ["Take 1 tablet at 7 am and 2 tablets at 8 pm every day.", [1, ["20:00:00"], 1, "d"], 1],
  ["Take 1 tablet at 7 am and 2 tablets twice daily.", [2, undefined, 1, "d"], undefined],
  ["Take 1 tablet at 7 am. Take 2 tablets at 8 pm every day.", [1, ["20:00:00"], 1, "d"], undefined]
] as const)("distributes only the selected trailing cadence across coordinated times: %s",
  (source, later, earlier) => {
    const result = parseSig(source, { locale: "en" });
    expect(result.meta.leftoverText).toBeFalsy();
    const forms = [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)];
    for (const form of forms) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form)))
        .stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      const [first, second] = rows.map(row => row.schedule?.recurrence);
      expect([first?.frequency, first?.clocks, first?.period, first?.periodUnit]).toEqual([
        earlier, ["07:00:00"], earlier, earlier ? "d" : undefined
      ]);
      expect([second?.frequency, second?.clocks, second?.period, second?.periodUnit]).toEqual(later);
    }
  });

it("does not share an independently authored evening with the earlier Thai morning dose", () => {
  for (const members of read("กินยา 1 เม็ด เช้าทุกวัน. กินยา 2 เม็ด เย็นทุกวัน.", "th"))
    expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.schedule?.recurrence?.anchors]))
      .toEqual([[1, ["MORN"]], [2, ["EVE"]]]);
});
