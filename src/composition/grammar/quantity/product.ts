import {selectedProduct} from "../action/nominal-theme";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,slot} from "../../bounded";
import {is} from "../../kernel";
import {markedMeasure,quantifiedNominal} from "../action/certified-ports";
import type {LocalNominal,Source} from "../action/terms";
import {partitive} from "./measurement";
/** A medication form is the material of the measured noun. It contributes no amount
 * or route; the existing head must still license the original measured argument. */
export const measuredProductForm=boundedPort<{},LocalNominal>("material.pharmaceutical-form",{});
const complement=boundedPort<{},LocalNominal>("material.measured-form-complement",{});
function extent(first:Source,last:Source){const range={start:first.range.start,end:last.range.end};return {...first,last:last.last,range,text:first.input.slice(range.start,range.end)};}
const forward=(f:typeof fromLeft)=>({formUnit:f("formUnit"),ocularPermit:f("ocularPermit"),basis:f("basis"),quantity:f("quantity"),runtime:f("runtime")});
const ordinary=is(slot(markedMeasure,"basis"),"ordinary");
export const quantifiedProductRules=[
 deriveUnary({id:"quantity.complete-unqualified",input:markedMeasure,out:quantifiedNominal,assign:forward(fromLeft),selectedInputs:"left",realize:(_f,q)=>q.value}),
 deriveUnary({id:"material.appositive-form",input:measuredProductForm,out:complement,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 ...[measuredProductForm,selectedProduct].map(form=>deriveBinary({id:form===measuredProductForm?"material.partitive-form":"material.partitive-medication-product",left:partitive,right:form,out:complement,assign:{},selectedInputs:"both",
  realize:(_f,p,n)=>({...n.value,source:extent(p.value,n.value.source)})})),
 deriveBinary({id:"quantity.measures-form",left:markedMeasure,right:complement,out:quantifiedNominal,leftRequires:[ordinary],assign:forward(fromLeft),selectedInputs:"both",
  realize:(_f,q,n)=>({...q.value,productForm:n.value,source:extent(q.value.source,n.value.source)})}),
 deriveBinary({id:"quantity.form-with-measure",left:measuredProductForm,right:markedMeasure,out:quantifiedNominal,rightRequires:[ordinary],assign:forward(fromRight),selectedInputs:"both",
  realize:(_f,n,q)=>({...q.value,productForm:n.value,source:extent(n.value.source,q.value.source)})})];
