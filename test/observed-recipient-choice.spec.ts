import { expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

it("keeps an earlier meal phrase available when the rinse selects a material before alternative sites", () => {
  const source = "Pour 2 mL into the palm, rinse after meals with water, apply to the wound or apply to the scalp";
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    applyPositiveModality(text, frame, modality) {
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const result = parseSig(source, { locale: "en" });
    const [prep, wound, scalp] = result.meta.canonical.course!.stages[0].administrations;
    expect(prep.choice).toBeUndefined();
    expect(wound.choice?.groupId).toBeTruthy();
    expect(wound.choice?.groupId).toBe(scalp.choice?.groupId);
    expect(wound.choice?.branchId).not.toBe(scalp.choice?.branchId);
    expect(prep.syntax?.rawText).toBe("Pour 2 mL into the palm, rinse after meals with water");
    expect(wound.syntax?.rawText).toBe("apply to the wound");
    expect(scalp.syntax?.rawText).toBe("apply to the scalp");
    for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
      const input = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.target?.text)).toEqual([undefined, "wound", "scalp"]);
      expect(rows.map(row => row.amounts?.length ?? 0)).toEqual([1, 0, 0]);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(rows[0].choice).toBeUndefined();
      expect(rows[1].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[2].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[2].choice?.branchId);
      const actions = rows[0].syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["pour", "rinse"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: "destination", relation: "into", text: "the palm"
      }));
      expect(actions[1].args).toMatchObject([
        { role: "time", relation: "after", text: "meals" },
        { role: "substance", relation: "with", text: "water", conceptId: "water" }
      ]);
      for (const branch of rows.slice(1)) {
        const selected = rows.filter(row => !row.choice || row.choice.branchId === branch.choice!.branchId);
        expect(selected).toEqual([rows[0], branch]);
        expect(selected.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
          .filter(action => action.predicate.lemma === "rinse")).toHaveLength(1);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/rinse after meals with water/gi)).toHaveLength(1);
      expect(en).toMatch(/rinse after meals with water.*choose one.*wound or .*scalp/i);
      expect(th.match(/ล้างด้วยน้ำหลังอาหาร/g)).toHaveLength(1);
      expect(th).toMatch(/ล้างด้วยน้ำหลังอาหาร.*เลือกอย่างใดอย่างหนึ่ง.*แผล หรือ .*หนังศีรษะ/);
    }
    const amount = { doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] };
    expect(toFhirR5Dosages(result.fhir, result.course)).toMatchObject([
      amount, { site: { text: "wound" } }, { site: { text: "scalp" } }
    ]);
    expect(result.fhirNext.step?.[0].component).toMatchObject([
      amount, { site: { concept: { text: "wound" } } }, { site: { concept: { text: "scalp" } } }
    ]);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps the course bound and the two local activity windows on alternative applications", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...original });
  try {
    const result = parseSig("Pour 2 mL into the palm; rinse with water and apply to the wound after use " +
      "or apply to the scalp before use for 3 days", { locale: "en" });
    const dosages = toFhirR5Dosages(result.fhir, result.course);
    for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext, dosages]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(rows.map(row => row.target?.text)).toEqual([undefined, "wound", "scalp"]);
      expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
        .toEqual([undefined, ["after"], ["before"]]);
      expect(rows[0].choice).toBeUndefined();
      expect(rows[1].choice?.groupId).toBeTruthy();
      expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    }
    for (const rows of [dosages, result.fhirNext.step![0].component!]) {
      expect(rows[2].timing?.repeat?.boundsDuration).toMatchObject({ value: 3, code: "d" });
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("places a coordinated bedtime on the same alternative as its selected activity", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    applyPositiveModality(text, frame, modality) {
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const p = parseSig("Pour 2 mL into the palm; rinse with water and apply to the wound after use " +
      "or apply to the scalp before use and before bed", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext,
      toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
      expect(rows.map(m => [m.target?.text, m.schedule?.recurrence?.activityTiming?.[0]?.relation,
        m.schedule?.recurrence?.anchors])).toEqual([
        [undefined, undefined, undefined], ["wound", "after", undefined],
        ["scalp", "before", undefined], ["scalp", undefined, ["HS"]]
      ]);
      expect(rows[0].choice).toBeUndefined();
      expect(rows[1].choice?.groupId).toBeTruthy();
      expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
      expect(rows[3].choice).toEqual(rows[2].choice);
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps an earlier prohibition over both sites when a second timing follows", () => {
  for (const source of ["Do not apply to the scalp before use and before bed",
    "Do not apply to the wound or apply to the scalp before use and before bed"]) {
    const p = parseSig(source, { locale: "en" });
    const rows = p.meta.canonical.course!.stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].target).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(p.longText.toLowerCase()).toContain("do not apply");
  }
});

it.each([
  ["Instill 1 drop in the left eye before use and at bedtime", 1],
  ["หยอดตาซ้าย 1 หยดก่อนนอนและก่อนใช้", 0]
] as const)("keeps the selected eye and drop on both time positions in %s", (source, bedtime) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(rows.map(row => [row.target?.text, row.amounts?.[0]?.quantity?.value]))
      .toEqual([["left eye", 1], ["left eye", 1]]);
    const fixed = rows[bedtime].schedule?.recurrence, relative = rows[1 - bedtime].schedule?.recurrence;
    expect(fixed?.anchors).toEqual(["HS"]);
    expect(fixed?.activityTiming).toBeUndefined();
    expect(relative?.activityTiming).toMatchObject([{ relation: "before", activity: { text: "use" } }]);
    expect(relative?.anchors).toBeUndefined();
  }
});

it("does not duplicate a shared cadence or carry a site across an explicit change of eye", () => {
  for (const source of ["Twice daily apply to the scalp before use and at bedtime",
    "Apply to the scalp before use and at bedtime twice daily",
    "Instill 1 drop in the left eye before use and at bedtime in the right eye"]) {
    const p = parseSig(source, { locale: "en" });
    const rows = p.meta.canonical.course!.stages[0].administrations;
    expect(rows.filter(m => m.schedule?.recurrence?.frequency === 2).length).toBeLessThanOrEqual(1);
    expect(rows.filter(m => m.target?.text === "left eye" && m.schedule?.recurrence?.anchors?.some(a => a === "HS")))
      .toHaveLength(0);
    expect(p.longText.toLowerCase()).toContain(source.includes("eye") ? "right eye" : "twice daily");
  }
});

it("binds the activity to the prohibited action preceding two alternative Sites", () => {
  for (const separator of ["; ", ", ", ". ", " "]) {
    const source = "Pour 2 mL into the palm" + separator +
      "do not wash the face before use and apply to the wound after use or apply to the scalp before use for 3 days";
    const p = parseSig(source, { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext,
      toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(rows[0].amounts?.[0]?.quantity?.value).toBe(2);
      const actions = rows[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["pour", "wash"]);
      expect(actions[0].args.some(arg => arg.role === "activity")).toBe(false);
      expect(actions[1].polarity).toBe("negate");
      expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
      expect(rows.slice(1).map(row => row.target?.text)).toEqual(["wound", "scalp"]);
      expect(rows[1].choice?.groupId).toBeTruthy();
      expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    }
  }
});

it.each([false, true])("keeps conjunct timings with their application (registered site wording %s)", registered => {
  const original = getInstructionActionLocaleAdapter("en");
  if (registered) registerInstructionActionLocaleAdapter({
    ...original,
    bodySiteObject(features) {
      return original.bodySiteObject!(features);
    }
  });
  try {
    const result = parseSig("Pour 2 mL into the palm; wash the face after use and clean the arm before use " +
      "and apply to the wound after use or apply to the scalp before use", { locale: "en" });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
      const [prep, actions, wound, scalp] = importCanonicalCourse(JSON.parse(JSON.stringify(view)))
        .stages[0].administrations;
      expect(prep.amounts?.[0]?.quantity?.value).toBe(2);
      expect(prep.choice).toBeUndefined();
      expect(prep.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect([actions, wound, scalp].map(row => [row.target?.text,
        row.schedule?.recurrence?.activityTiming?.[0]?.relation])).toEqual([
        ["face", "after"], ["wound", "after"], ["scalp", "before"]
      ]);
      const graph = actions.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["wash", "clean"]);
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
      expect(wound.choice?.branchId).toBeTruthy();
      expect(actions.choice?.branchId).toBe(wound.choice?.branchId);
      expect(wound.choice?.groupId).toBe(scalp.choice?.groupId);
      expect(scalp.choice?.branchId).not.toBe(wound.choice?.branchId);
    }
    const adjacent = parseSig("Pour 2 mL into the palm rub the hands and wash the face before use " +
      "and apply to the wound after use or apply to the scalp before use for 3 days", { locale: "en" });
    expect(adjacent.meta.leftoverText).toBeFalsy();
    const rows = adjacent.meta.canonical.course!.stages[0].administrations;
    expect(rows[0].syntax?.rawText).toBe("Pour 2 mL into the palm");
    expect(rows[1].syntax?.rawText).toMatch(/^rub the hands/);
    for (const view of [adjacent.fhir, adjacent.fhirNext]) {
      const [transfer, next] = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(transfer.syntax?.instructionGraph?.actions[0].args)
        .toContainEqual(expect.objectContaining({ role: "destination", relation: "into" }));
      expect(transfer.syntax?.rawText).toMatch(/^Pour 2 mL into the palm\b/);
      expect(next.syntax?.rawText).toMatch(/^rub the hands/i);
    }
  } finally {
    if (registered) registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps a local material and activity when the following application selects a different activity", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    applyPositiveModality(text, frame, modality) {
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const p = parseSig("Pour 2 mL into the palm; wash the face before use with water " +
      "and apply to the wound after use or apply to the scalp before use for 3 days", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext,
      toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
      const [prep, wash, wound, scalp] = importCanonicalCourse(JSON.parse(JSON.stringify(view)))
        .stages[0].administrations;
      expect(prep.choice).toBeUndefined();
      expect(wash.syntax?.instructionGraph?.actions[0].args)
        .toContainEqual(expect.objectContaining({ role: "substance", relation: "with" }));
      expect([wash, wound, scalp].map(row => [row.target?.text,
        row.schedule?.recurrence?.activityTiming?.map(x => x.relation)])).toEqual([
        ["face", ["before"]], ["wound", ["after"]], ["scalp", ["before"]]
      ]);
      expect([wound, scalp].map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([3, 3]);
      expect(wash.choice?.branchId).toBe(wound.choice?.branchId);
      expect(wound.choice?.branchId).not.toBe(scalp.choice?.branchId);
    }
    for (const rows of [toFhirR5Dosages(p.fhir, p.course), p.fhirNext.step![0].component!]) {
      for (const row of rows.slice(-2)) {
        expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 3, code: "d" });
      }
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("retains both site procedures in the first alternative after a measured preparation", () => {
  const p = parseSig("Pour 2 mL into the palm clean the arm before use and wash the face before use " +
    "and apply to the wound after use or apply to the scalp before use for 3 days", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const [prep, wound, scalp] = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(prep.choice).toBeUndefined();
    expect(prep.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["pour"]);
    expect(wound.syntax?.instructionGraph?.actions.map(a => [a.predicate.lemma,
      a.args.find(x => x.role === "site")?.text, a.args.find(x => x.role === "activity")?.relation]))
      .toEqual([["clean", "the arm", "before"], ["wash", "the face", "before"]]);
    expect([wound, scalp].map(row => [row.target?.text, row.schedule?.recurrence?.activityTiming?.[0]?.relation,
      row.schedule?.recurrence?.courseLength?.value])).toEqual([["wound", "after", 3], ["scalp", "before", 3]]);
    expect(wound.choice?.groupId).toBeTruthy();
    expect(wound.choice?.groupId).toBe(scalp.choice?.groupId);
    expect(wound.choice?.branchId).not.toBe(scalp.choice?.branchId);
  }
});

it.each(["", " for 3 days"])("keeps each activity local before a final alternative%s", tail => {
  const p = parseSig("Pour 2 mL into the palm; wash the arm after use and wash the face before use " +
    "and wash the hands after use and apply to the wound after use or clean the scalp before use" + tail, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    const instructions = [];
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    for (const row of rows) {
      const repeat = row.schedule?.recurrence;
      if (row !== rows[0]) expect(repeat?.courseLength?.value).toBe(tail ? 3 : undefined);
      const graph = row.syntax?.instructionGraph;
      if (repeat?.activityTiming) expect(repeat.activityTiming).toHaveLength(1);
      for (const [index, action] of (graph?.actions ?? []).entries()) {
        const activity = action.args.find(a => a.role === "activity");
        const scheduled = graph?.primaryOwnership?.administrationActionIndex === index
          ? row.schedule?.recurrence?.activityTiming?.[0] : undefined;
        instructions.push([action.predicate.lemma, action.args.find(a => a.role === "site")?.text,
          activity?.relation ?? scheduled?.relation]);
      }
    }
    expect(instructions).toEqual([
      ["pour", undefined, undefined], ["wash", "the arm", "after"], ["wash", "the face", "before"],
      ["wash", "the hands", "after"], ["clean", "the scalp", "before"]
    ]);
    const local = rows[rows.length - 1];
    expect([local.method?.text, local.target?.text, local.schedule?.recurrence?.activityTiming?.[0]?.relation])
      .toEqual(["Apply", "wound", "after"]);
    expect(local.syntax?.instructionGraph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", text: "or"
    }));
  }
});
