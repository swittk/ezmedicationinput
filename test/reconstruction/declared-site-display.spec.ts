import {expect,it} from "vitest";
import {lookupBodySiteDefinition,registeredBodySiteSurfaces} from "../../src/body-site-grammar";
it("does not choose between co-named private targets, override stock anatomy, or displace a written alias",()=>{
 const a={text:"clinic port",coding:{system:"urn:first",code:"P"}},b={text:"clinic port",coding:{system:"urn:second",code:"P"}};
 const collision={aa:a,bb:b};expect(lookupBodySiteDefinition(collision,"clinic port")).toBeUndefined();
 expect([...registeredBodySiteSurfaces(collision)]).not.toContain("clinic port");
 expect(lookupBodySiteDefinition({aa:a,bb:b,"clinic port":b},"clinic port")).toBe(b);
 expect(lookupBodySiteDefinition({aa:{...a,text:"left eye"}},"left eye")).toBeUndefined();
 expect(lookupBodySiteDefinition({aa:a,bb:a},"clinic port")).toBe(a);
});
