import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

// Execute the shipped blocking theme script and real translation module in a
// fresh module directory. Only the DOM, storage and translation fault are
// synthetic; no browser service, network, or user preference is read.
const asset = (name) => new URL("../website/public/assets/" + name, import.meta.url);
const themeSource = await readFile(asset("theme.js"), "utf8");
const translationSource = await readFile(asset("i18n.js"), "utf8");
async function until(predicate) {
  for (let i=0; i<600; i++) {
    if (predicate()) return;
    await delay(5);
  }
  assert.fail("theme initialization did not settle");
}
async function withTheme({translation="normal", messages={}, dark=false}, check) {
  const directory = await mkdtemp(join(tmpdir(), "rea-theme-fixture-"));
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const logs=[], values=new Map();
  const root={dataset:{}}, meta={content:"#ffffff"};
  const button=Object.assign(new EventTarget(), {
    hidden:true, title:"", attributes:new Map(),
    setAttribute(name,value){this.attributes.set(name,value);},
    click(){this.dispatchEvent(new Event("click"));},
    label(){return this.attributes.get("aria-label");},
  });
  const system=Object.assign(new EventTarget(),{matches:dark});
  const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  const document=Object.assign(new EventTarget(), {
    documentElement:root,
    querySelector(selector){return selector==='meta[name="theme-color"]'?meta:selector==="[data-theme-toggle]"?button:null;},
    getElementById:id=>id==="website-messages"?{textContent:JSON.stringify(messages)}:null,
    querySelectorAll:()=>[],
  });
  const window=Object.assign(new EventTarget(), {matchMedia:()=>system,localStorage:storage,location:{hash:""}});
  const previous={document:globalThis.document,window:globalThis.window,translationGate:globalThis.translationGate,translationStarted:globalThis.translationStarted};
  const oldError=console.error;
  try {
    globalThis.document=document; globalThis.window=window;
    globalThis.translationGate=gate; globalThis.translationStarted=false;
    console.error=(...args)=>logs.push(args);
    const source=translation==="failure" ? 'throw new Error("synthetic translation import failure");\n' :
      translation==="delayed" ? 'globalThis.translationStarted=true; await globalThis.translationGate;\n'+translationSource :
      translationSource;
    await Promise.all([
      writeFile(join(directory,"package.json"),'{"type":"module"}\n'),
      writeFile(join(directory,"theme.js"),themeSource),
      writeFile(join(directory,"i18n.js"),source)
    ]);
    await import(pathToFileURL(join(directory,"theme.js")).href);
    document.dispatchEvent(new Event("DOMContentLoaded"));
    await check({root,meta,button,system,storage,window,values,logs,release});
  } finally {
    release();
    // Await the same module evaluation and its continuation before restoring
    // globals, including the deliberately failed import.
    await import(pathToFileURL(join(directory,"i18n.js")).href).catch(()=>{});
    await new Promise(resolve=>setImmediate(resolve));
    console.error=oldError;
    for (const [key,val] of Object.entries(previous)) {
      if (val===undefined) delete globalThis[key]; else globalThis[key]=val;
    }
    await rm(directory,{recursive:true,force:true});
  }
}

test("a failed translation module leaves an accessible working theme switch", async () => {
  await withTheme({translation:"failure"},async ({root,meta,button,values,logs})=>{
    await until(()=>logs.length>0);
    assert.equal(button.hidden,false);
    assert.equal(button.title,"Switch to dark mode");
    assert.equal(button.label(),"Switch to dark mode");
    button.click();
    assert.equal(root.dataset.theme,"dark");
    assert.equal(meta.content,"#1e1e2e");
    assert.equal(values.get("rea-theme"),"dark");
    assert.equal(button.label(),"Switch to light mode");
    assert.match(String(logs[0][1]),/synthetic translation import failure/);
  });
});

test("the theme switch works while translations load and relabels the current theme", async () => {
  const messages={"Switch to dark mode":"Dark translated","Switch to light mode":"Light translated"};
  await withTheme({translation:"delayed",messages},async ({root,button,values,release})=>{
    await until(()=>globalThis.translationStarted);
    const hiddenWhileLoading=button.hidden;
    const labelWhileLoading=button.label();
    button.click();
    const themeWhileLoading=root.dataset.theme;
    release();
    await until(()=>button.label()==="Light translated" || button.label()==="Dark translated");
    assert.equal(hiddenWhileLoading,false);
    assert.equal(labelWhileLoading,"Switch to dark mode");
    assert.equal(themeWhileLoading,"dark");
    assert.equal(button.label(),"Light translated");
    assert.equal(values.get("rea-theme"),"dark");
    button.click();
    assert.equal(root.dataset.theme,"light");
    assert.equal(button.label(),"Dark translated");
  });
});

test("a malformed translation cannot partially replace the two theme labels", async () => {
  const messages={"Switch to dark mode":"Dark translated","Switch to light mode":42};
  await withTheme({messages},async ({root,button,logs})=>{
    await until(()=>logs.length>0 || button.label()==="Dark translated");
    assert.equal(button.hidden,false);
    assert.equal(button.label(),"Switch to dark mode");
    assert.equal(logs.length,1);
    button.click();
    assert.equal(root.dataset.theme,"dark");
    assert.equal(button.label(),"Switch to light mode");
  });
});

test("system-following and cross-tab stored preferences retain their behavior", async () => {
  const messages={"Switch to dark mode":"Dark translated","Switch to light mode":"Light translated"};
  await withTheme({messages,dark:true},async ({root,meta,button,system,storage,window,values})=>{
    await until(()=>button.label()==="Light translated");
    assert.equal(root.dataset.theme,"dark");
    system.matches=false; system.dispatchEvent(new Event("change"));
    assert.equal(root.dataset.theme,"light");
    assert.equal(button.label(),"Dark translated");
    values.set("rea-theme","dark");
    const changed=new Event("storage");
    Object.defineProperties(changed,{storageArea:{value:storage},key:{value:"rea-theme"}});
    window.dispatchEvent(changed);
    assert.equal(root.dataset.theme,"dark");
    assert.equal(meta.content,"#1e1e2e");
    assert.equal(button.label(),"Light translated");
    system.dispatchEvent(new Event("change"));
    assert.equal(root.dataset.theme,"dark");
  });
});
