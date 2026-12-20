import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function readings(p: ReturnType<typeof parseSig>) {
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext].map(wire =>
    importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations));
}

it.each([
  ["Wash the face with water at bedtime.", "wash", "face", "water", "HS", false],
  ["Rinse the mouth with gel after breakfast.", "rinse", "mouth", "gel", "PCM", false],
  ["ล้างมือด้วยน้ำก่อนนอน", "wash", "hand", "water", "HS", true]
] as const)("keeps the located procedure, its selected material and its own Event: %s", (text, method, target, material, time, thai) => {
  for (const rows of readings(parseSig(text, { locale: thai ? "th" : "en" }))) {
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.method?.text?.toLowerCase()).toBe(method);
    expect(row.target?.text).toBe(target);
    expect(row.schedule?.recurrence?.anchors).toEqual([time]);
    expect(row.amounts?.length ?? 0).toBe(0);
    const frame = row.syntax?.instructionGraph?.actions[0];
    expect(frame?.predicate.lemma).toBe(method);
    expect(frame?.args.map(arg => arg.conceptId)).toEqual([target, material, time === "HS" ? "bedtime" : undefined]);
  }
});

it.each([". ", "; then ", " then "])("separates the tablet's frequency from the procedure's named Event across %s", boundary => {
  const p = parseSig("Take 1 tablet twice daily" + boundary + "rinse the mouth with water at bedtime.");
  for (const rows of readings(p)) {
    expect(rows).toHaveLength(2);
    const [tablet, procedure] = rows;
    expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1 });
    expect(tablet.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(tablet.schedule?.recurrence?.anchors).toBeUndefined();
    expect(procedure.method?.text).toBe("Rinse");
    expect(procedure.target?.text).toBe("mouth");
    expect(procedure.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(procedure.schedule?.recurrence?.frequency).toBeUndefined();
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.syntax?.instructionGraph?.actions[0].args[1].conceptId).toBe("water");
  }
});

it.each(["restbell", "handoff"])("retains the actual registered material and Time and not merely their normalized categories: %s", nominal => {
  const p = parseSig("Take 1 tablet at 07:00, then rinse the mouth with quorin at " + nominal + ".", {
    instructionConceptMap: {
      quorin: { role: AdviceArgumentRole.Material, code: "Q77", system: "urn:local:materials", display: "Quorin" },
      restbell: { role: AdviceArgumentRole.Time, code: "B27", system: "urn:local:events", display: "Rest bell", eventTiming: EventTiming["Before Sleep"] },
      handoff: { role: AdviceArgumentRole.Time, code: "B28", system: "urn:local:events", display: "Handoff", eventTiming: EventTiming["Before Sleep"] }
    }
  });
  for (const rows of readings(p)) {
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
    expect(rows[0].amounts?.[0].quantity.value).toBe(1);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(rows[1].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { conceptId: "mouth" }, { coding: { code: "Q77" } }, { coding: { code: nominal === "restbell" ? "B27" : "B28" } }
    ]);
  }
});

it("keeps an unregistered material verbatim without manufacturing a code or a dose", () => {
  for (const rows of readings(parseSig("Wash the face with xyzpond at bedtime."))) {
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.method?.text).toBe("Wash");
    expect(row.target?.text).toBe("face");
    expect(row.schedule?.recurrence?.anchors).toEqual(["HS"]);
    const material = row.syntax?.instructionGraph?.actions[0].args[1];
    expect(material?.text).toBe("xyzpond");
    expect(material?.coding).toBeUndefined();
    expect(row.amounts?.length ?? 0).toBe(0);
  }
});

it("does not require an extra Time to receive a complete located procedure and its material", () => {
  for (const rows of readings(parseSig("Wash the face with water."))) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.text).toBe("Wash");
    expect(rows[0].target?.text).toBe("face");
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions[0].args.map(arg => arg.conceptId)).toEqual(["face", "water"]);
  }
});

it.each(["after dinner", "at 08:00"])("keeps a located timed procedure and an alternative tablet as real alternatives: %s", when => {
  const p = parseSig("Wash the hands with water " + when + ", or take 2 tablets at noon.");
  for (const rows of readings(p)) {
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(rows[0].target?.text).toBe("hands");
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[1].amounts?.[0].quantity.value).toBe(2);
    expect(rows[1].target).toBeUndefined();
  }
});

it.each([" then ", "; then "])("retains all independently timed recipients in repeated source groups with %s", connector => {
  const text = ["1 tablet", "2 tablets", "3 tablets", "4 tablets"]
    .map(amount => "Take " + amount + " twice daily" + connector + "wash the face with water at bedtime.").join(" ");
  for (const rows of readings(parseSig(text))) {
    expect(rows).toHaveLength(8);
    for (let i = 0; i < 4; i++) {
      const drug = rows[2 * i], care = rows[2 * i + 1];
      expect(drug.amounts?.[0].quantity.value).toBe(i + 1);
      expect(drug.schedule?.recurrence?.frequency).toBe(2);
      expect(drug.schedule?.recurrence?.anchors).toBeUndefined();
      expect(care.amounts?.length ?? 0).toBe(0);
      expect(care.target?.text).toBe("face");
      expect(care.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(care.schedule?.recurrence?.frequency).toBeUndefined();
      expect(care.syntax?.instructionGraph?.actions[0].args[1].conceptId).toBe("water");
    }
  }
});
