import "../src/index";
import {families,configuredFamily} from "../src/composition/runtime-registry";
export {spellings} from "./capture-spellings";
for(const locale of ["en","th"]) for(const family of families) configuredFamily(family,{locale});
export * as thai from "../src/lexer/locales/th-lexical-tables";
export {stockSymptoms} from "../src/stock-symptom-data";
export {unpackSpelling} from "../src/lexer/compiled-spelling";
