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

const samePosition = {
  quorin: {role: AdviceArgumentRole.Material, code: "Q1", display: "Quorin"},
  restbell: {role: AdviceArgumentRole.Time, code: "BR", display: "Rest bell", eventTiming: EventTiming["Before Sleep"],
    coding: {system: "urn:test:clinic-position", code: "R"}, i18n: {th: "ระฆังพัก"}},
  "handoff bell": {role: AdviceArgumentRole.Time, code: "BH", display: "Handoff bell", eventTiming: EventTiming["Before Sleep"],
    coding: {system: "urn:test:clinic-position", code: "H"}, i18n: {th: "ระฆังส่งเวร"}}
};

it.each([
  ["every restbell", "BR", "Rest bell", "ระฆังพัก"],
  ["each handoff bell", "BH", "Handoff bell", "ระฆังส่งเวร"]
])("selects and names the registered recurring position, not just its shared clock: %s", (suffix, code, name, thai) => {
  const p = parseSig("Rinse the mouth with quorin " + suffix + ".", {instructionConceptMap: samePosition});
  for (const rows of readings(p)) {
    expect(rows).toHaveLength(1);
    const [r] = rows;
    expect(r.target?.text).toBe("mouth");
    expect(r.schedule?.recurrence).toMatchObject({period:1,periodUnit:"d",anchors:["HS"]});
    expect(r.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({conceptId:"Q1", text:"quorin"});
    expect(r.syntax?.instructionGraph?.actions[0].args[2]).toMatchObject({
      conceptId:code, text:suffix, normalized:"HS", i18n:{en:"every " + name,th:"ทุก" + thai}
    });
  }
});

it("a configured position can override even an existing daypart; an unanchored nominal cannot fabricate that schedule", () => {
  for (const typed of [true, false]) {
    const entry = typed ? samePosition.restbell : {role:AdviceArgumentRole.Object, code:"OBJ", display:"Device"};
    const p = parseSig("Rinse the mouth with quorin every morning.", {instructionConceptMap:{...samePosition,morning:entry}});
    for (const [r] of readings(p)) {
      if (typed) {
        expect(r.schedule?.recurrence?.anchors).toEqual(["HS"]);
        expect(r.syntax?.instructionGraph?.actions[0].args[2].conceptId).toBe("BR");
      } else expect(r.schedule?.recurrence).toBeUndefined();
    }
  }
});

it("two separately measured peers keep separate nominal identities, including repeated custom positions", () => {
  const p = parseSig("Take 1 tablet twice daily then rinse the mouth with quorin every restbell. " +
    "Take 2 tablets twice daily then rinse the mouth with quorin each handoff bell.", {instructionConceptMap:samePosition});
  for (const rows of readings(p)) {
    expect(rows).toHaveLength(4);
    for (const [pair, code] of [[0,"BR"],[1,"BH"]] as const) {
      const dose = rows[2*pair], care = rows[2*pair+1];
      expect(dose.amounts?.[0].quantity.value).toBe(pair+1);
      expect(dose.schedule?.recurrence?.anchors).toBeUndefined();
      expect(care.target?.text).toBe("mouth");
      expect(care.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(care.syntax?.instructionGraph?.actions[0].args[2].conceptId).toBe(code);
    }
  }
});
