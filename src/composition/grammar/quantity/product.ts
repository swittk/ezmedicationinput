import {presentationStrength} from "./strength";
import {compatibleForms} from "./product-compatibility";
import {numericPrescriptionFactors} from "../action/nominal-regimen";
import {bareDoseUnit,dottedUnit} from "./unit";
import {magnitude} from "./number-ports";
import {contextualLengthWord} from "./product-length";
import type {ParseOptions} from "../../../types";
import {productFormKinds,pharmaceuticalForm,type ProductFormKind} from "../material/operand";
import {medicationNominal,selectedProduct} from "../action/nominal-theme";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {markedMeasure,measureComplementLayout,quantifiedNominal,type MeasureComplement} from "../action/certified-ports";
import type {LocalNominal,Source} from "../action/terms";
import {partitive,physical} from "./measurement";
/** A medication form is the material of the measured noun. It contributes no amount
 * or route; the existing head must still license the original measured argument. */

const stated=boundedPort<{form:ProductFormKind},LocalNominal>("material.stated-measure-noun",{form:productFormKinds});
const complement=boundedPort<{form:ProductFormKind},LocalNominal>("material.measured-form-complement",{form:productFormKinds});
const measure=boundedPort<MeasureComplement,LocalNominal>("quantity.product-measure",measureComplementLayout);
function extent(first:Source,last:Source){const range={start:first.range.start,end:last.range.end};return {...first,last:last.last,range,text:first.input.slice(range.start,range.end)};}
const forward=(f:typeof fromLeft)=>({physical:f("physical"),formUnit:f("formUnit"),ocularPermit:f("ocularPermit"),basis:f("basis"),quantity:f("quantity"),runtime:f("runtime")});
const ordinary=is(slot(markedMeasure,"basis"),"ordinary");
export function measuredProducts(options?:ParseOptions):import("../../family").GrammarFamily{
 const length=contextualLengthWord(options?.unitMap);
 return {lexicalPorts:[length,...presentationStrength.lexicalPorts],phraseRules:[...presentationStrength.phraseRules,numericPrescriptionFactors([bareDoseUnit,dottedUnit,length]),
 // Unlike a real dosage unit, a bare length word cannot make a dose.
 // The original product nominal must complete its unit sense; a length of
 // skin, a vessel or a measured wound cannot become an administration.
 deriveBinary({id:"quantity.length-requires-product",left:magnitude,right:length,out:measure,
  leftRequires:[is(slot(magnitude,"upperPositive"),true)],assign:{physical:literal("length"),formUnit:literal(null),basis:literal("ordinary"),ocularPermit:literal(true),quantity:literal(true),runtime:literal(false)},selectedInputs:"both",
  realize:(_f,n,u)=>physical(n.value,u.value)}),
 deriveUnary({id:"quantity.ordinary-product-measure",input:markedMeasure,out:measure,requires:[ordinary],assign:forward(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"quantity.complete-unqualified",input:markedMeasure,out:quantifiedNominal,assign:forward(fromLeft),selectedInputs:"left",realize:(_f,q)=>q.value}),
 deriveUnary({id:"material.stated-pharmaceutical-form",input:pharmaceuticalForm,out:stated,assign:{form:fromLeft("form")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // A registered drug noun can be counted; an ellipsis, dose reference or
 // unknown text cannot on its own introduce a physical product.
 deriveUnary({id:"material.stated-medication-noun",input:medicationNominal,out:stated,requires:[isOneOf(slot(medicationNominal,"concept"),"product","named-product")],assign:{form:literal("named")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"material.appositive-form",input:pharmaceuticalForm,out:complement,assign:{form:fromLeft("form")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 ...[pharmaceuticalForm,selectedProduct].map(form=>deriveBinary({id:form===pharmaceuticalForm?"material.partitive-form":"material.partitive-medication-product",left:partitive,right:form,out:complement,assign:{form:fromRight("form")},selectedInputs:"both",
  realize:(_f,p,n)=>({...n.value,source:extent(p.value,n.value.source)})})),
 deriveBinary({id:"quantity.measures-form",left:measure,right:complement,out:quantifiedNominal,categorical:{left:"physical",right:"form",rows:compatibleForms.map(([form,measure])=>[measure,form] as const)},assign:forward(fromLeft),selectedInputs:"both",
  realize:(_f,q,n)=>({...q.value,productForm:n.value,source:extent(q.value.source,n.value.source)})}),
 deriveBinary({id:"quantity.form-with-measure",left:stated,right:measure,out:quantifiedNominal,categorical:{left:"form",right:"physical",rows:compatibleForms},assign:forward(fromRight),selectedInputs:"both",
  realize:(_f,n,q)=>({...q.value,productForm:n.value,source:extent(n.value.source,q.value.source)})})]};
}
