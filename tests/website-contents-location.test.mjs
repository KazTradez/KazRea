import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

// Execute the actual website entry point with synthetic article geometry and
// inert navigation. No analysis tools, files, browser storage or network.
const main = readFileSync(new URL("../website/public/assets/main.js", import.meta.url), "utf8");
const entry = main.replace('await import("./i18n.js")', '({ t: (text) => text })');
assert.notEqual(entry, main);
const forbidden = () => { throw new Error("Reading position must not navigate, upload, persist or execute anything"); };
const details = class FixtureDetails {};
const link = (href, current) => ({
  attributes: new Map([["href", href], ...(current ? [["aria-current", current]] : [])]),
  getAttribute(name) { return this.attributes.get(name) ?? null; },
  setAttribute(name, value) { this.attributes.set(name, value); },
  removeAttribute(name) { this.attributes.delete(name); },
  addEventListener(type, callback) { this[type] = callback; },
  focus: forbidden,
});
function section(id, top, bottom, { section = true } = {}) {
  return {
    id, top, bottom, reads: 0, parentElement: null,
    matches(selector) { assert.equal(selector, "section[id]"); return section; },
    getBoundingClientRect() { this.reads++; return {top:this.top,bottom:this.bottom,height:this.bottom-this.top}; },
    scrollIntoView: forbidden,
  };
}
function eventTarget(extra = {}) {
  const events = new Map();
  return {
    ...extra, events,
    addEventListener(type, listener, options) {
      if(!events.has(type)) events.set(type, []);
      events.get(type).push({listener,options});
    },
    fire(type) { for(const {listener} of events.get(type) ?? []) listener({type}); },
  };
}
async function fixture({ empty=false, hash="", duplicate=false, second=false }={}) {
  const a=section("a",180,600), b=section("b",620,950), c=section("c",970,1300);
  const outside=section("outside",70,500), notSection=section("not-section",10,50,{section:false});
  const sections={a,b,c,outside,"not-section":notSection};
  const article={contains:e=>[a,b,c,notSection].includes(e)};
  const primary=[link("#a"),link("#b"),link("#c"),link("#missing"),link("#outside"),link("#not-section"),link("#%bad")];
  if(duplicate)primary.push(link("#%62"));
  const secondary=second?[link("#a"),link("#b"),link("#c")]:[];
  const nav = links => ({
    closest(selector){assert.equal(selector,".article-layout");return {querySelector(s){assert.equal(s,"article.article");return article;}};},
    querySelectorAll(selector){assert.equal(selector,'a[href^="#"]');return links;},
  });
  const navs=empty?[]:[nav(primary),...(second?[nav(secondary)]:[])];
  const topPage=link("/guide/", "page");
  const timers=new Map(), errors=[], history={pushState:forbidden,replaceState:forbidden};
  let timer=0;
  const win=eventTarget({
    innerHeight:600,scrollY:0,location:{hash},history,
    setTimeout(callback,ms){timers.set(++timer,{callback,ms});return timer;},
    getSelection:forbidden,scrollTo:forbidden,localStorage:{getItem:forbidden,setItem:forbidden},
  });
  const doc=eventTarget({
    documentElement:{scrollHeight:3000},
    querySelectorAll(selector){
      if(selector==="nav.contents")return navs;
      if(selector==='a[href^="#"]')return empty?[]:[...primary,...secondary];
      return [];
    },
    querySelector(){return null;},
    getElementById(id){return sections[id]??null;},
  });
  await runInNewContext(entry,{
    window:win,document:doc,history,fetch:forbidden,HTMLDetailsElement:details,
    console:{error:(...args)=>errors.push(args)},
  });
  const flush=()=>{
    const pending=[...timers.entries()];timers.clear();
    for(const [,item] of pending)item.callback();
  };
  const active=links=>links.filter(x=>x.getAttribute("aria-current")==="location").map(x=>x.getAttribute("href"));
  const geometry=(positions)=>{for(const [id,[top,bottom]]of Object.entries(positions)){sections[id].top=top;sections[id].bottom=bottom;}};
  return {win,doc,timers,errors,sections,primary,secondary,topPage,flush,geometry,active:()=>active(primary),activeSecondary:()=>active(secondary)};
}

test("initial visible article section is marked as the current location, only once per contents list",async()=>{
  const f=await fixture({duplicate:true,second:true});
  assert.deepEqual(f.active(),["#a"]);
  assert.deepEqual(f.activeSecondary(),["#a"]);
  assert.equal(f.topPage.getAttribute("aria-current"),"page");
  assert.equal(f.errors.length,0);
  f.geometry({a:[-500,70],b:[70,430],c:[430,760]});
  f.win.fire("scroll");f.flush();
  assert.deepEqual(f.active(),["#b"]);
  assert.deepEqual(f.activeSecondary(),["#b"]);
  assert.equal(f.primary.at(-1).getAttribute("aria-current"),null,"duplicate anchor not current");
});

test("scroll events coalesce into one bounded geometry update with latest viewport position",async()=>{
  const f=await fixture();
  const before=f.sections.a.reads;
  f.geometry({a:[-900,-500],b:[-500,25],c:[25,650]});
  for(let i=0;i<20;i++)f.win.fire("scroll");
  assert.equal(f.timers.size,1);
  assert.ok([...f.timers.values()][0].ms>=40);
  assert.equal(f.sections.a.reads,before);
  f.flush();
  assert.equal(f.sections.a.reads,before+1);
  assert.deepEqual(f.active(),["#c"]);
  assert.equal(f.timers.size,0,"no continuous polling");
});

test("no section is falsely current before content appears, after it leaves, or while hidden",async()=>{
  const f=await fixture();
  f.geometry({a:[700,1100],b:[1100,1500],c:[1500,1900]});
  f.win.fire("resize");f.flush();
  assert.deepEqual(f.active(),[]);
  f.geometry({a:[-600,-200],b:[-200,0],c:[0,0]});
  f.doc.fire("toggle");f.flush();
  assert.deepEqual(f.active(),[]);
  f.geometry({a:[-600,-200],b:[-200,80],c:[400,550]});
  f.win.fire("resize");f.flush();
  assert.deepEqual(f.active(),["#c"]);
});

test("a final short section remains reachable at the actual page bottom",async()=>{
  const f=await fixture();
  f.geometry({a:[-950,-400],b:[-400,300],c:[320,510]});
  f.win.scrollY=2400;
  f.win.fire("scroll");f.flush();
  assert.deepEqual(f.active(),["#c"]);
  f.win.scrollY=0;
  f.win.fire("scroll");f.flush();
  assert.deepEqual(f.active(),["#b"],"a short viewport at the top does not pretend to be the final section");
});

test("native valid hash is acknowledged when its section is visible, without changing hashes or focus",async()=>{
  const f=await fixture();
  const hrefs=f.primary.map(x=>x.getAttribute("href"));
  f.geometry({a:[-500,-50],b:[-50,350],c:[350,580]});
  f.win.location.hash="#%63";
  f.win.fire("hashchange");f.flush();
  assert.deepEqual(f.active(),["#c"]);
  assert.equal(f.win.location.hash,"#%63");
  assert.deepEqual(f.primary.map(x=>x.getAttribute("href")),hrefs);
  f.geometry({a:[-200,200],b:[200,650],c:[650,900]});
  f.win.fire("scroll");f.flush();
  assert.deepEqual(f.active(),["#a"]);
  assert.equal(f.win.location.hash,"#%63");
});

test("malformed, missing, nonsection and outside-article links cannot become active",async()=>{
  const f=await fixture({hash:"#outside"});
  assert.deepEqual(f.active(),["#a"]);
  for(const hash of ["#outside","#missing","#not-section","#%bad"]){
    f.win.location.hash=hash;f.win.fire("hashchange");f.flush();
    assert.deepEqual(f.active(),["#a"]);
    assert.equal(f.win.location.hash,hash);
  }
  assert.equal(f.sections.outside.reads,0);
  assert.equal(f.sections["not-section"].reads,0);
});

test("no content index means no tracking timers or position listeners",async()=>{
  const f=await fixture({empty:true});
  assert.equal(f.timers.size,0);
  assert.equal(f.win.events.has("scroll"),false);
  assert.equal(f.win.events.has("resize"),false);
  assert.equal(f.doc.events.has("toggle"),false);
  assert.equal(f.errors.length,0);
});

test("the current contents link has a visible non-colour indicator",()=>{
  const css=readFileSync(new URL("../website/public/assets/styles.css",import.meta.url),"utf8");
  const rule=/\.contents a\[aria-current="location"\]\s*\{([^}]+)\}/.exec(css);
  assert.ok(rule);
  assert.match(rule[1],/text-decoration:\s*underline/);
});
