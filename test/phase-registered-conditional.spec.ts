import { expect, it } from "vitest";
import { parseSig } from "../src/index";

const options = { locale: "en" as const, prnReasonMap: {
  pain: { text: "pain", coding: { system: "urn:clinic", code: "clinic-pain", display: "Pain" } },
  "pain for 2 days": { text: "pain for 2 days", coding: {
    system: "urn:clinic", code: "persistent-pain", display: "Persistent pain"
  } }
} };
const point = "Take 1 tablet at 7 am or at noon and 2 tablets at 8 pm if pain for 2 days";

it.each(["; then ", ", then ", " then ", ". Then "])("keeps each clock position's condition across %j", separator => {
  const source = Array(4).fill(point).join(separator) + ".";
  const parsed = parseSig(source, options);
  expect(parsed.items).toHaveLength(12);
  expect(parsed.fhirNext.step).toHaveLength(4);
  for (const row of parsed.items) {
    expect(row.fhir.asNeeded).toBe(true);
    expect(row.fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("clinic-pain");
    expect(row.fhir.timing?.repeat?.boundsDuration?.value).toBe(2);
  }
  for (const step of parsed.fhirNext.step!) {
    expect(step.component).toHaveLength(3);
    for (const component of step.component) {
      expect(component.asNeeded).toBe(true);
      expect(component.asNeededFor?.[0]?.coding?.[0]?.code).toBe("clinic-pain");
    }
  }
});

it("retains the original condition scope when a daypart leaves the phase proof open", () => {
  const daypart = point.replace("7 am", "morning").replace("8 pm", "evening");
  const parsed = parseSig(daypart + "; then " + point + ".", options);
  expect(parsed.items).toHaveLength(6);
  expect(parsed.items.map(item => Boolean(item.fhir.asNeeded))).toEqual(
    [false, false, true, true, true, true]);
});

it("keeps a fronted consequent and distinguishes it from a postfix condition", () => {
  const fronted = parseSig("If pain, then take 1 tablet at 7 am or at noon and 2 tablets at 8 pm for 3 days.", options);
  expect(fronted.items).toHaveLength(3);
  for (const row of fronted.items)
    expect(row.fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("clinic-pain");

  const postfix = parseSig("Take 1 tablet at 7 am if pain for 2 days, then take 2 tablets at 8 pm for 3 days.", options);
  expect(postfix.items.map(item => item.fhir.asNeededFor?.[0]?.coding?.[0]?.code)).toEqual(["clinic-pain", undefined]);
  expect(postfix.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value)).toEqual([2, 3]);
});

it("keeps a terminal indication local after a fully conditional clock phase", () => {
  const next = "Take 2 tablets at morning or at noon and 3 tablets at evening if pain for 2 days";
  const parsed = parseSig(point + "; then " + next + ".", options);
  const codes = ["clinic-pain", "clinic-pain", "clinic-pain", undefined, undefined, "clinic-pain"];
  expect(parsed.items.map(row => row.fhir.asNeededFor?.[0]?.coding?.[0]?.code)).toEqual(codes);
  expect(parsed.fhirNext.step).toHaveLength(2);
  const actual: Array<string | undefined> = [];
  for (const step of parsed.fhirNext.step!) {
    expect(step.component).toHaveLength(3);
    for (const dose of step.component) {
      expect(dose.timing?.repeat?.boundsDuration?.value).toBe(2);
      actual.push(dose.asNeededFor?.[0]?.coding?.[0]?.code);
    }
  }
  expect(actual).toEqual(codes);
});

it.each(["; then ", ", then ", " then ", ". Then "])("keeps the registered WHEN on each measured position across %j", separator => {
  const first = point.replace("if pain", "when pain");
  const second = first.replace("7 am", "8 am").replace("2 tablets at 8 pm", "3 tablets at 9 pm");
  const parsed = parseSig(first + separator + second + ".", options);
  expect(parsed.items).toHaveLength(6);
  expect(parsed.fhirNext.step).toHaveLength(2);
  for (const row of parsed.items) {
    expect(row.fhir.asNeeded).toBe(true);
    expect(row.fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("clinic-pain");
    expect(row.fhir.timing?.repeat?.boundsDuration?.value).toBe(2);
  }
});

it.each(["; then ", ", then ", " then ", ". Then "])(
  "retains a full signed exception on the actual final dose across %j", separator => {
    const phase = point.replace("if pain", "unless pain");
    const parsed = parseSig(Array(4).fill(phase).join(separator) + ".", options);
    expect(parsed.items).toHaveLength(12);
    expect(parsed.fhirNext.step).toHaveLength(4);
    const stages = parsed.meta.canonical.course!.stages;
    expect(stages).toHaveLength(4);
    for (let i = 0; i < stages.length; i++) {
      const administrations = stages[i].administrations;
      expect(administrations).toHaveLength(3);
      for (let j = 0; j < administrations.length; j++) {
        const condition = administrations[j].syntax!.clinicalAdjuncts?.condition;
        if (j < 2) expect(condition).toBeUndefined();
        else expect(condition).toMatchObject({ kind: "not", condition: {
          kind: "state", finding: { code: "persistent-pain" }
        } });
      }
      expect(parsed.fhirNext.step![i].component[2].condition?.length).toBeGreaterThan(0);
      for (const component of parsed.fhirNext.step![i].component) expect(component.asNeeded).toBeUndefined();
    }
  });
