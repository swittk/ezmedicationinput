import {deriveBinary,fromLeft,fromRight,literal} from "../../bounded";
import type {GrammarFamily} from "../../family";
import {AdviceArgumentRole} from "../../../types";
import {bareMeasure} from "../action/certified-ports";
import {magnitude,quantityExtent,magnitudeGrammar} from "./magnitude";
import {doseUnitTerm} from "./unit";
/** Reusable measurement, not yet an administration, maximum, carrier, rate or product. */
export const measurementGrammar:GrammarFamily={lexicalPorts:magnitudeGrammar.lexicalPorts,phraseRules:[
 ...magnitudeGrammar.phraseRules,
 deriveBinary({id:"quantity.number-and-unit",left:magnitude,right:doseUnitTerm,out:bareMeasure,
  assign:{quantity:literal(true),dimension:fromRight("dimension"),precision:fromLeft("precision")},selectedInputs:"both",
  realize:(_f,n,u)=>{
   const unit=u.value.unit,source=quantityExtent(n.value.source,u.value.last,"measured-nominal"),
    dose={value:n.value.value,range:n.value.range,unit};
   return {source,dose,argument:{role:AdviceArgumentRole.Amount,normalized:unit,span:source.range,text:source.text,quantity:dose}};
  }})
]};
