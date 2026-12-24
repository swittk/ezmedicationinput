import {it,expect} from "vitest";
import {registerMedicationLanguagePack} from "../../src";
import {recognize} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import {bare,installed,locale,negative} from "../reconstruction/scope-language-fixture";
it("bounds the explicitly installed third-language scope operator on its actual original tape",()=>{
 registerMedicationLanguagePack(bare);registerMedicationLanguagePack(installed);
 const t=tokenize(negative,{locale}),proof=recognize.withSourceCertificate({state:new ParserState(negative,t),tokens:t,limit:t.length,dateSpans:[],options:{locale}});
 expect(proof.sourceCertificate?.supported).toBe(true);expect(proof.sourceCertificate?.rows.find(r=>r.id==="directive-scope.explicit-negative-head")?.pairFactor).toBe("1");
});
