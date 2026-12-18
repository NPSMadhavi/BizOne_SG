// Run with node. All requests stay inside a disposable Chrome profile and mock API.
import { build } from "esbuild";
import puppeteer from "puppeteer";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

const src = resolve(import.meta.dirname, "../src");
const bundle = await build({
  bundle: true, write: false, jsx: "automatic",
  define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
  alias: { "@": src, "@shared/schema": resolve(src, "operations-8june/types/shared-schema-client.ts") },
  plugins: [{
    name: "offline",
    setup(b) {
      b.onResolve({filter: /^(?:@workspace\/api-client-react|@\/contexts\/auth-context|@\/components\/vendor-create-dialog|@\/operations-8june\/lib\/queryClient)$/},
        ({path}) => ({path, namespace: "fixture"}));
      b.onLoad({filter: /.*/, namespace: "fixture"}, () => ({ contents: `
        export const useAuth=()=>({selectedCompany:{id:1},isLoading:false});
        export const VendorCreateDialog = () => null;
        export const useGetSettings = () => ({ data: undefined });
        export const getGetSettingsQueryKey = () => ["settings"];
        export const queryClient = {invalidateQueries(){}};
        export const parseApiResponse = x => x;
        export async function apiRequest(method, url, data) {
          if (method !== "GET") window.writes.push({method,url,data});
          return Response.json({id:17, tag:"FA17", type:"Laptop", category:"Electronics",
            model:"Before", status:"available", serial:"TEST17", cost:"250"});
        }
      `}));
    }
  }],
  stdin: { resolveDir: src, loader: "tsx", contents: `
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import Asset from "./operations-8june/pages/asset-register-edit";
    import LicenseEdit from "./operations-8june/pages/license-edit";
    import Licenses from "./operations-8june/pages/licenses";
    import {speakText} from "./lib/veda-voice-runtime";
    window.speakText=speakText;
    import {clickControl} from "./lib/veda-ui";
    window.clickControl=clickControl;
    window.runPageAction=runPageAction;
    import {runPageAction} from "./lib/veda-page-action";
    import License from "./operations-8june/pages/license-new";
    import {queueVedaFormFill,waitForVedaFormFill,scanVisibleFormFields,recentFillProblems} from "./hooks/useVedaFormFill";
    import {queueVedaFormAction} from "./hooks/useVedaFormActions";
    const client = new QueryClient({defaultOptions:{queries:{queryFn:async({queryKey})=>queryKey[0]==="/api/licenses" ? [{id:21,name:"Fixture",status:"active",type:"software",renewalCycle:"monthly"}] : [],retry:false}}});
    window.writes = [];
    window.checkExport = async format => {
      const blobs=[];
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => {blobs.push(blob);return create(blob)};
      const result=await runPageAction("export",format);
      return {result, signatures:await Promise.all(blobs.map(blob=>blob.slice(0,4).text()))};
    };
    window.verify = async fields => {
      const start = Date.now();
      queueVedaFormFill(fields);
      await waitForVedaFormFill();
      const saved = await queueVedaFormAction("save");
      return {saved, problems:recentFillProblems(start), fields:scanVisibleFormFields().map(f=>[f.name,f.value])};
    };
    if (location.hostname === "veda.invalid") createRoot(document.querySelector("main")).render(<QueryClientProvider client={client}>
      {location.pathname.startsWith("/assets") ? <Asset/> : location.pathname==="/licenses" ? <Licenses/> : location.pathname.endsWith("/edit") ? <LicenseEdit/> : <License/>}
    </QueryClientProvider>);
  ` }
});
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined)});
try {
  for (const [path, fields, method, url, expected] of [
    ["/licenses",null,"view"],
    ["/licenses",null,"excel"],
    ["/licenses",null,"pdf"],
    ["/licenses/21/edit",{status:"Revoked",renewalCycle:"One-time"},"PUT","/api/licenses/21",{status:"revoked",renewalCycle:"none"}],
    ["/assets/register/17/edit",{model:"After"},"PUT","/api/assets/17",{model:"After",tag:"FA17"}],
    ["/licenses/new",{name:"Trial",type:"Software",status:"Assigned",renewalCycle:"Yearly"},"POST","/api/licenses",
      {name:"Trial",type:"software",status:"assigned",renewalCycle:"yearly"}],
  ]) {
    const page = await browser.newPage();
    try {
      page.on("pageerror", e=>console.error(e.message));
      await page.setRequestInterception(true);
      page.on("request", r=>r.isNavigationRequest()
        ? r.respond({contentType:"text/html",body:"<!doctype html><main></main>"}) : r.abort());
      await page.goto("http://veda.invalid"+path);
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      if (!fields) {
        const cdp = await page.createCDPSession();
        await cdp.send("Page.setDownloadBehavior",{behavior:"deny"});
        await page.waitForSelector("tbody tr",{timeout:5000});
        if (method==="view") {
          assert.equal(await page.evaluate(()=>window.clickControl("View license").ok),true);
          await page.waitForFunction(()=>document.querySelector('[role="dialog"]')?.innerText.includes("Fixture"),{timeout:3000});
          console.log("PASS",path,method);
          continue;
        }
        const {result,signatures} = await page.evaluate(format=>window.checkExport(format),method);
        assert.equal(result.ok,true,JSON.stringify(result));
        assert.ok(signatures.some(value=>value.startsWith(method==="excel"?"PK":"%PDF")),JSON.stringify(signatures));
        console.log("PASS",path,method);
        continue;
      }
      await page.waitForSelector("form button", {timeout:5000});
      await page.waitForFunction(()=>document.querySelector("button[form]")?.form);
      const result = await page.evaluate(fields=>window.verify(fields),fields);
      await page.waitForFunction(()=>window.writes.length,{timeout:1500}).catch(()=>{});
      const writes = await page.evaluate(()=>window.writes);
      if (!writes.length) console.error(result.saved,result.problems,await page.evaluate(()=>document.querySelector("[aria-invalid=true]")?.outerHTML.slice(0,180)));
      assert.equal(result.saved,true);
      assert.equal(writes.length,1);
      assert.equal(writes[0].method,method);
      assert.equal(writes[0].url,url);
      for(const [key,value] of Object.entries(expected)) assert.equal(writes[0].data[key],value,key);
      assert.deepEqual(result.problems,[]);
      console.log("PASS",path,method,url);
    } catch(e) {
      console.error("FAIL",path,e.message);
      process.exitCode=1;
    } finally {await page.close();}
  }
  // A separate fixture exercises the shared controls without opening a system printer or file picker.
  const fixture = await browser.newPage();
  await fixture.setRequestInterception(true);
  fixture.on("request",r=>r.abort());
  await fixture.setContent("<main></main>");
  await fixture.addScriptTag({content:bundle.outputFiles[0].text});
  const actions = await fixture.evaluate(async()=>{
    const section=document.createElement("section");
    document.body.append(section);
    const events=[];
    for(const label of ["Print","Bulk Print","Import"]) {
      const button=document.createElement("button");
      button.textContent=label;
      button.onclick=()=>{
        events.push(label);
        if(label==="Import") {
          const modal=document.createElement("div");
          modal.setAttribute("role","dialog");
          modal.textContent="Select file";
          section.append(modal);
        }
      };
      section.append(button);
    }
    await window.runPageAction("print",undefined,undefined,"Bulk Print");
    await window.runPageAction("print",undefined,undefined,"Print");
    const imported=await window.runPageAction("import");
    const controller=new AbortController();
    const pending=window.runPageAction("export","pdf",undefined,undefined,controller.signal);
    controller.abort();
    const cancelled=await pending.then(()=>false,e=>e.name==="AbortError");
    return {events,imported:imported.ok,cancelled};
  });
  assert.deepEqual(actions,{events:["Bulk Print","Print","Import"],imported:true,cancelled:true});
  console.log("PASS isolated controls: bulk print, print, import dialog, cancellation");
  const speech = await fixture.evaluate(async()=>{
    const spoken=[];
    let requests=0;
    window.fetch=(_,opts)=>new Promise((_,reject)=>{
      requests++;
      opts.signal.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")),{once:true});
    });
    Object.defineProperty(window,"speechSynthesis",{value:{
      getVoices:()=>[{name:"Test",lang:"en-US",localService:true}],
      cancel(){}, speak(u){spoken.push(u.text);u.onend();}
    }});
    window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
    const controller=new AbortController();
    const cancel=window.speakText("Cancelled reply.",{signal:controller.signal});
    setTimeout(()=>controller.abort(),100);
    await cancel;
    const start=performance.now();
    await window.speakText("Local reply.");
    return {spoken,requests,ms:Math.round(performance.now()-start)};
  });
  assert.equal(speech.spoken.length,1,JSON.stringify(speech));
  assert.match(speech.spoken[0],/local reply/i);
  assert.ok(speech.ms < 5000,JSON.stringify(speech));
  console.log("PASS cancelled speech and simulated device fallback",speech);
} finally {await browser.close();}
