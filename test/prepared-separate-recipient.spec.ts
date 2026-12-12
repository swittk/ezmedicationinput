import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Pour 2 mL into the palm. Rub into the scalp, then rinse the wound once daily as needed.", "wound"],
  ["Pour 2 mL into the palm and rub into the scalp, then rinse the arm twice daily as needed.", "arm"]
])("closes the measured application before a separately targeted rinse in %s", (source, target) => {
  const parsed = parseSig(source);
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = [];
    for (const stage of stages) for (const row of stage.administrations) rows.push(row);
    expect(rows).toHaveLength(2);
    const [application, rinse] = rows;
    expect(application.target?.text).toBe("scalp");
    expect(application.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(application.asNeeded).toBeFalsy();
    const graph = application.syntax!.instructionGraph!, owner = graph.primaryOwnership!;
    expect(graph.actions[owner.administrationActionIndex!].predicate.lemma).toBe("rub");
    const transfer = graph.actions[owner.dose!.actionIndex];
    expect(transfer.predicate.lemma).toBe("pour");
    expect(transfer.args.find(a => a.role === "destination")?.text).toBe("the palm");
    expect(rinse.syntax?.site?.text).toBe(target);
    expect(rinse.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("rinse");
    expect(rinse.asNeeded).toBe(true);
    expect(rinse.amounts?.length ?? 0).toBe(0);
  }
});
