import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

describe("selected Action owns the whole paired Duration", () => {
  it.each([
  {
    "id": "wait-between-before",
    "source": "Wait between 10 and 15 minutes before use.",
    "head": "wait",
    "duration": "between 10 and 15 minutes",
    "quantity": {
      "range": {
        "low": 10,
        "high": 15
      },
      "unit": "min"
    },
    "relation": "before"
  },
  {
    "id": "wait-mixed-between-before",
    "source": "Wait between 30 seconds and 1 minute before use.",
    "head": "wait",
    "duration": "between 30 seconds and 1 minute",
    "quantity": null,
    "relation": "before"
  },
  {
    "id": "wait-between-after",
    "source": "Wait between 10 and 15 minutes after use.",
    "head": "wait",
    "duration": "between 10 and 15 minutes",
    "quantity": {
      "range": {
        "low": 10,
        "high": 15
      },
      "unit": "min"
    },
    "relation": "after"
  },
  {
    "id": "wait-mixed-between-after",
    "source": "Wait between 30 seconds and 1 minute after use.",
    "head": "wait",
    "duration": "between 30 seconds and 1 minute",
    "quantity": null,
    "relation": "after"
  },
  {
    "id": "wait-repeated-units-before",
    "source": "Wait 30 seconds to 60 seconds before use.",
    "head": "wait",
    "duration": "30 seconds to 60 seconds",
    "quantity": {
      "range": {
        "low": 30,
        "high": 60
      },
      "unit": "s"
    },
    "relation": "before"
  },
  {
    "id": "wait-mixed-units-before",
    "source": "Wait 30 seconds to 1 minute before use.",
    "head": "wait",
    "duration": "30 seconds to 1 minute",
    "quantity": null,
    "relation": "before"
  },
  {
    "id": "lie-mixed-range-before",
    "source": "Lie down between 30 seconds and 1 minute before use.",
    "head": "lie-down",
    "duration": "between 30 seconds and 1 minute",
    "quantity": null,
    "relation": "before"
  }
])("retains both authored endpoints and the independent use relation: $id", row => {
    const parsed = parseSig(row.source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const owned = actions.filter(action => action.predicate.lemma === row.head);
      expect(owned).toHaveLength(1);
      expect(actions).toHaveLength(1);
      const duration = owned[0].args.filter(argument => argument.role === "duration");
      const activity = owned[0].args.filter(argument => argument.role === "activity");
      expect(duration).toHaveLength(1);
      expect(activity).toHaveLength(1);
      expect(owned[0].args).toHaveLength(2);
      expect(duration[0].text).toBe(row.duration);
      expect(duration[0].quantity).toEqual(row.quantity ?? undefined);
      expect(duration[0].span).toEqual({
        start: row.source.indexOf(row.duration),
        end: row.source.indexOf(row.duration) + row.duration.length
      });
      expect(activity[0]).toMatchObject({ text: "use", relation: row.relation, conceptId: "use" });
      expect(activity[0].span).toEqual({
        start: row.source.lastIndexOf("use"), end: row.source.lastIndexOf("use") + 3
      });
      expect(course.instruction).toBe(row.source);
      const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(rendered.split(row.relation + " use")).toHaveLength(2);
      if (!row.quantity) expect(rendered).toContain(row.duration);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});

it.each([
  ["between 10 and 15 minutes", { range: { low: 10, high: 15 }, unit: "min" }],
  ["between 30 seconds and 1 minute", undefined]
] as const)("keeps the provider's %s intact and coordinates the following Action", (text, quantity) => {
  const source = `settlex ${text} before use and drink water.`;
  const parsed = parseSig(source, { instructionActionMap: { settlex: {
    code: "settlex", display: "Settle", procedural: true, semanticClass: "position",
    argumentParser: "duration-activity", realizer: "duration-activity"
  } } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["settlex", "drink"]);
    expect(actions[0].args).toMatchObject([
      { role: "duration", text, span: { start: 8, end: 8 + text.length } },
      { role: "activity", text: "use", relation: "before" }
    ]);
    expect(actions[0].args[0].quantity).toEqual(quantity);
    expect(actions[1].args).toMatchObject([{ role: "substance", text: "water" }]);
    expect(members.flatMap(member => member.amounts ?? [])).toHaveLength(0);
  }
});
