import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function readings(parsed: ReturnType<typeof parseSig>) {
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]
    .map(wire => importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations));
}

it.each([
  ["Rinse the mouth with water every morning.", "Rinse", "mouth", "water", "MORN", "en"],
  ["Wash the face with gel each evening.", "Wash", "face", "gel", "EVE", "en"],
  ["ล้างมือด้วยน้ำทุกเช้า", "Wash", "hand", "water", "MORN", "th"]
] as const)("keeps the original Site, material and daily position: %s", (text, method, site, material, anchor, locale) => {
  for (const rows of readings(parseSig(text, { locale }))) {
    expect(rows).toHaveLength(1);
    const [r] = rows;
    expect(r.method?.text).toBe(method);
    expect(r.target?.text).toBe(site);
    expect(r.amounts?.length ?? 0).toBe(0);
    expect(r.schedule?.recurrence).toMatchObject({period: 1, periodUnit: "d", anchors: [anchor]});
    const args = r.syntax?.instructionGraph?.actions[0].args;
    expect(args?.[1].conceptId).toBe(material);
    expect(args?.[2]).toMatchObject({role: AdviceArgumentRole.Time, normalized: anchor});
  }
});

it("keeps a custom medium and leaves an unknown medium uncoded in the same recurring construction", () => {
  for (const name of ["quorin", "xyzpond"]) {
    const p = parseSig("Wash the face with " + name + " every morning.", {
      instructionConceptMap: {quorin: {role: AdviceArgumentRole.Material, code: "Q1", display: "Quorin"}}
    });
    for (const [r] of readings(p)) {
      expect(r.schedule?.recurrence?.anchors).toEqual(["MORN"]);
      const a = r.syntax?.instructionGraph?.actions[0].args[1];
      expect(a?.text).toBe(name);
      expect(a?.conceptId).toBe(name === "quorin" ? "Q1" : undefined);
    }
  }
});

it("does not truncate a registered compound containing what looks like a daily Event", () => {
  const p = parseSig("Wash the face with quorin every morning.", {instructionConceptMap: {
    quorin: {role: AdviceArgumentRole.Substance, code: "Q1", display: "Quorin"},
    "quorin every morning": {role: AdviceArgumentRole.Material, code: "Q2", display: "Morning preparation"}
  }});
  for (const [r] of readings(p)) {
    expect(r.target?.text).toBe("face");
    expect(r.schedule?.recurrence).toBeUndefined();
    const args = r.syntax?.instructionGraph?.actions[0].args ?? [];
    expect(args[1]).toMatchObject({conceptId:"Q2", text:"quorin every morning"});
    expect(args).toHaveLength(2);
  }
});

it("keeps both positive alternatives rather than giving the procedure's daily time to the tablet", () => {
  for (const rows of readings(parseSig("Wash the face with water every morning, or take 1 tablet at noon."))) {
    expect(rows).toHaveLength(2);
    const [wash,take] = rows;
    expect(wash.choice?.groupId).toBeTruthy();
    expect(take.choice?.groupId).toBe(wash.choice?.groupId);
    expect(take.choice?.branchId).not.toBe(wash.choice?.branchId);
    expect(wash.target?.text).toBe("face");
    expect(wash.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(take.amounts?.[0].quantity.value).toBe(1);
    expect(take.schedule?.recurrence?.anchors).toEqual(["NOON"]);
  }
});

it("each independent pair retains its own dose, cadence, Site and distinct native Event", () => {
  const text = [1,2,3,4].map((n,i) => "Take " + n + " tablet" + (n === 1 ? "" : "s") +
    " twice daily then " + (i % 2 ? "rinse the mouth with gel each evening." : "wash the face with water every morning.")).join(" ");
  for (const rows of readings(parseSig(text))) {
    expect(rows).toHaveLength(8);
    for(let i=0;i<4;i++) {
      expect(rows[2*i].amounts?.[0].quantity.value).toBe(i+1);
      expect(rows[2*i].schedule?.recurrence).toMatchObject({frequency:2,period:1,periodUnit:"d"});
      expect(rows[2*i].schedule?.recurrence?.anchors).toBeUndefined();
      const proc = rows[2*i+1];
      expect(proc.amounts?.length ?? 0).toBe(0);
      expect(proc.schedule?.recurrence?.anchors).toEqual([i % 2 ? EventTiming.Evening : EventTiming.Morning]);
      expect(proc.target?.text).toBe(i%2 ? "mouth" : "face");
      expect(proc.syntax?.instructionGraph?.actions[0].args[1].conceptId).toBe(i%2 ? "gel" : "water");
    }
  }
});
