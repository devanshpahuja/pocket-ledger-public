import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const demo = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(demo, "..");
const scratch = await mkdtemp(join(tmpdir(), "pocket-ledger-demo-"));
const assets = join(demo, "assets");
const port = process.env.LEDGER_DEMO_PORT ?? 4308;
const base = `http://127.0.0.1:${port}`;
await mkdir(assets, { recursive: true });
const server = spawn(process.execPath, ["scripts/local-server.mjs"], {
  cwd: workspace, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, POCKET_LEDGER_PORT: String(port), POCKET_LEDGER_DATA_DIR: join(scratch, "ledger") },
});
let chrome, socket;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, label) {
  let error;
  for (let i = 0; i < 150; i++) {
    try {
      const result = await check();
      if (result) return result;
    } catch (failure) { error = failure; }
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`, { cause: error });
}
async function post(route, payload) {
  const response = await fetch(base + route, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await response.text());
}
try {
  await waitFor(() => fetch(base).then(response => response.ok), "isolated demo server");
  for (const [name, accountType] of [["Everyday Bank","bank"],["Everyday Card","card"]]) {
    await post("/api/settings", { kind:"payment", name, accountType });
  }
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() - (today.getDate() < 25 ? 1 : 0), 25, 12);
  const elapsed = Math.floor((today - start)/86400000);
  const date = (offset, previous=false) => {
    const when = new Date(start.getFullYear(), start.getMonth() - Number(previous), 25 + Math.min(offset, Math.max(0,elapsed)), 12);
    return [when.getFullYear(), String(when.getMonth()+1).padStart(2,"0"), String(when.getDate()).padStart(2,"0")].join("-");
  };
  const row = (description, amount, category, day, {kind="expense", card=false, status="approved", prior=false}={}) => ({
    description, amount, category, kind, status, date:date(day,prior),
    account:card?"Everyday Card":"Everyday Bank", accountType:card?"card":"bank",
    personalAmount:kind==="expense"||kind==="refund"?amount:0,
    source:"demo-statement.csv", fingerprint:`demo|${description}`, confidence:status==="review"?"ocr-low-direction":"high",
  });
  await post("/api/settings",{kind:"opening-balance",name:"Everyday Bank",date:date(0),balance:2450000});
  await post("/api/transactions",{rows:[
    row("Home internet",149900,"Bills & utilities",1),
    row("Electricity bill",286000,"Bills & utilities",4),
    row("City Metro",55000,"Transport",2),
    row("Blinkit order",181300,"Groceries",7,{card:true}),
    row("Zepto groceries",112400,"Groceries",3,{card:true}),
    row("Weekend dinner",157000,"Food & drinks",9,{card:true}),
    row("Card cashback",-12650,"Rewards",10,{kind:"reward",card:true}),
    row("Credit card payment",450000,"Card payment",5,{kind:"transfer"}),
    row("Monthly investment",250000,"Investments",6,{kind:"investment"}),
    row("Transit top-up",29000,"Transport",4,{status:"review",card:true}),
    row("Last cycle bills",515500,"Bills & utilities",4,{prior:true}),
    row("Last cycle groceries",415800,"Groceries",8,{prior:true,card:true}),
  ]});

  chrome=spawn(process.env.LEDGER_DEMO_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless","--disable-gpu","--no-first-run","--hide-scrollbars","--remote-debugging-port=0",
    `--user-data-dir=${join(scratch,"browser")}`,"about:blank",
  ], { windowsHide:true, stdio:"ignore" });
  const cdpPort=await waitFor(async()=>(await readFile(join(scratch,"browser","DevToolsActivePort"),"utf8")).split(/\r?\n/)[0],"Chrome");
  const target=await waitFor(async()=>(await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).find(item=>item.type==="page"),"Chrome page");
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    socket.addEventListener("open",resolve,{once:true});
    socket.addEventListener("error",reject,{once:true});
  });
  let id=0;
  const waiting=new Map();
  socket.onmessage=({data})=>{
    const message=JSON.parse(data), request=waiting.get(message.id);
    if(!request)return;
    waiting.delete(message.id);
    if(message.error)request.reject(Error(message.error.message));
    else request.resolve(message.result);
  };
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    waiting.set(++id,{resolve,reject});
    socket.send(JSON.stringify({id,method,params}));
  });
  async function evaluate(expression){
    const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  }
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const nav=page=>click(`.nav [data-page=${page}]`);
  const set=(selector,value,event="input")=>evaluate(`(()=>{
    const field=document.querySelector(${JSON.stringify(selector)});
    field.value=${JSON.stringify(value)};
    field.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));
  })()`);
  async function capture(name){
    await delay(450);
    await evaluate('document.querySelector(".toast")?.remove()');
    const picture=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(join(assets,name+".png"),Buffer.from(picture.data,"base64"));
    console.log("Captured "+name);
  }
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1260,height:900,deviceScaleFactor:1,mobile:false});
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:"light"},{name:"prefers-reduced-motion",value:"reduce"}]});
  await send("Page.navigate",{url:base});
  await waitFor(()=>evaluate('!!document.querySelector(".spending-number")&&!!state.asOf'),"first dashboard");
  await capture("overview");
  await nav("import");
  await set("#savedPayment","Everyday Bank","change");
  const csv=`Date,Description,Amount\n${date(1)},Salary,+35000\n${date(8)},Neighborhood market,-900.01`;
  await evaluate(`(()=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(csv)}],"everyday-bank.csv",{type:"text/csv"}));
    const input=document.querySelector("#file");
    input.files=transfer.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await waitFor(()=>evaluate('!!document.querySelector("#csv-direction-rule")'),"direction mapping");
  await set("#csv-direction-rule","positive-credit","change");
  await capture("import");
  await click("[data-apply-direction]");
  await waitFor(()=>evaluate('!state.reading&&state.pending.length===2'),"import preview");
  assert.deepEqual(await evaluate("state.pending.map(r=>r.amount)"),[-3500000,90001]);
  await capture("preview");
  await click("[data-save]");
  await waitFor(()=>evaluate('state.page==="review"&&!state.busy&&document.querySelectorAll(".review-row").length===3'),"review inbox");
  await capture("review");
  await evaluate(`(()=>{
    const row=state.rows.find(r=>r.description==="Neighborhood market");
    document.querySelector("[data-edit="+CSS.escape(row.id)+"]").click();
  })()`);
  await click("[name=multi]");
  await set("[data-allocation] [data-category]","Groceries");
  await set("[data-allocation-amount]","400");
  await set("[data-allocation]:nth-child(2) [data-category]","Food & drinks");
  await click("[data-add-allocation]");
  await set("[data-allocation]:nth-child(3) [data-category]","Shopping");
  await evaluate('document.querySelector("[data-multi-toggle]").scrollIntoView({block:"start"});document.activeElement.blur()');
  await capture("categories");
  await click("[name=split]");
  await click("[data-allocation]:first-child [data-add-share]");
  await set("[data-person]","Alex");
  await set("[data-owed]","150");
  await evaluate('document.querySelector("[data-multi-toggle]").scrollIntoView({block:"start"});document.activeElement.blur()');
  await capture("split");
  await click('.transaction-dialog [data-status="approved"]');
  await waitFor(()=>evaluate('state.rows.some(r=>r.description==="Neighborhood market"&&r.status==="approved"&&r.personal_amount===75001)'),"approved personal share");
  await evaluate('document.querySelector("[data-close-edit]")?.click()');
  await nav("analytics");
  await evaluate('window.setLedgerTheme("dark")');
  await capture("analytics");
} finally {
  socket?.close();
  chrome?.kill();
  server.kill();
}
