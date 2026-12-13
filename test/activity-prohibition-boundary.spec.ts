import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

const first = "Clean skin before rinse with warm water";
const second = "clean face after rinse with clean water";

it.each(["", " every day", " twice daily", " every 8 hours"])(
  "keeps the material of each Activity separate from a terminal prohibition%s", cadence => {
    const source = first + " and " + second + " then do not take 2 tablets" + cadence;
    const parsed = parseSig(source);
    for (const p of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)))]) {
      const graph = p.meta.canonical.clauses[0].instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["clean", "clean", "take"]);
      expect(graph.actions[0].args).toMatchObject([
        { role: "site", text: "skin" },
        { role: "activity", relation: "before", text: "rinse with warm water" }
      ]);
      expect(graph.actions[1].args).toMatchObject([
        { role: "site", text: "face" },
        { role: "activity", relation: "after", text: "rinse with clean water" }
      ]);
      expect(graph.relations).toMatchObject([{ kind: "then", fromActionIndex: 1, toActionIndex: 2 }]);
      expect(graph.actions[2].polarity).toBe("negate");
      expect(graph.actions[2].args.map(a => a.text)).toEqual(cadence ? ["2 tablets", cadence.trim()] : ["2 tablets"]);
      expect(p.fhir[0].doseAndRate).toBeUndefined();
      expect(p.fhir[0].timing?.repeat).toBeUndefined();
    }
  }
);

it("uses the actual local Actions under repeated Site and Activity choices", () => {
  const source = first + " and " + second + " and " + first + " then do not take 1 tablet daily";
  const sign = parseClauseSign(source)!;
  const actions = sign.synsem.valence.instructionActions!;
  const events = sign.synsem.cont.eventSelections!;
  expect(events).toHaveLength(3);
  expect(actions).toHaveLength(4);
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    expect(event.owner).toBe(actions[i]);
    const embedded = event.daughters[0].nominal.actionSynsem!.valence.instructionActions![0];
    expect(embedded.predicate.lemma).toBe("rinse");
    expect(embedded.args[0].text).toBe(i === 1 ? "clean water" : "warm water");
    expect(source.slice(embedded.span.start, embedded.span.end)).toBe(actions[i].args[1].text);
  }
  expect(actions[3].polarity).toBe("negate");
});
