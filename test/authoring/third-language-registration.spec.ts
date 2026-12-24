import {it,expect} from "vitest";
import {registerMedicationLanguagePack} from "../../src";
import {spanish} from "../../examples/language-packs/spanish";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {medicationGrammarFamilies} from "../../src/composition/language-families";
import {checkLexicalWork} from "../../src/composition/lexical-equations";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const es={locale:"es"};
it("proves admission of the real article-hour relation from native vocabulary rows, including repeated inputs",()=>{
 registerMedicationLanguagePack(spanish);const fs=medicationGrammarFamilies("es");const report=checkLexicalWork({lexicalPorts:fs.flatMap(f=>f.lexicalPorts),phraseRules:fs.flatMap(f=>f.phraseRules)});
 expect(report.ports).toHaveLength(3);for(const p of report.ports){expect(p.issues).toEqual([]);expect(p.activeProjectionSteps).toBeGreaterThan(0);}
 for(const n of [1,2,4,8]){const raw=Array.from({length:n},()=>"Tome dos comprimidos por vía oral a las ocho.").join(" "),tokens=tokenize(raw,es);
  const r=recognize.withSourceCertificate({state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[],options:es}),row=r.sourceCertificate?.rows.find(x=>x.id==="es.clock.article-agreement");
  expect(r.best(completedUtterance)).toBeDefined();expect(r.sourceCertificate?.supported).toBe(true);expect(Number(row?.pairFactor)).toBeGreaterThan(0);}
});
