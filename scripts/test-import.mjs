import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const iconPack = readFileSync("standalone/category-icons.json","utf8");
const code = `const categoryIconPack = ${iconPack};\n` + ["icons.js","ledger-ui.js","dashboard.js","analytics.js","review.js","import-ui.js","settings-ui.js","app.js"].map(file=>readFileSync("standalone/"+file,"utf8")).join("\n") + "\nglobalThis.testAPI = {importCsv, importScreenshot, isoDate, amount, state, render, cycle, saveMerchantName, remainingReviewOrder, merchantSummary, spendingBreakdown, analyticsSummary, sampleAmountColor, categoryTypeIcon, ledgerIcon, divideRemainder, dashboardScope};";
const root = { innerHTML:"", addEventListener(){} };
const document = { querySelector(){ return root; }, body:{addEventListener(){}} };
const sandbox = { document, fetch:async()=>({ok:true,json:async()=>({transactions:[]})}), AbortSignal, Intl, Date, Map, Number, String, RegExp, setTimeout, console };
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const {importCsv,importScreenshot,isoDate,amount,state,render,cycle,saveMerchantName,remainingReviewOrder,merchantSummary,spendingBreakdown,analyticsSummary,sampleAmountColor} = sandbox.testAPI;
assert.equal(isoDate("01/01/26"),"2026-01-01");
assert.equal(amount("2,500.00 Dr"),250000);
state.account="Savings"; state.accountType="bank"; state.name="sample.csv";
const csv=`Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/01/26,UPI-ZEPTO MARKETPLACE,REF1,01/01/26,116,,37855.23
05/01/26,O-MF-MOTILAL,REF2,05/01/26,2500,,35355.23
05/01/26,O-MF-MOTILAL,REF3,05/01/26,2500,,32855.23
06/01/26,UPI-RAJAT,REF4,06/01/26,,160,33015.23`;
const result=importCsv(csv);
assert.equal(result.rows.length,4);
assert.equal(result.rows[0].category,"Groceries");
assert.equal(result.rows[0].amount,11600);
assert.notEqual(result.rows[1].fingerprint,result.rows[2].fingerprint);
assert.equal(result.rows[3].amount,-16000);
assert.equal(result.rows[3].status,"review");
assert.equal(result.rows[0].balance,3785523);
assert.equal(result.rows[1].balance,3535523);
assert.equal(result.issues.length,0);
const pairedDirections=importCsv("Date,Description,Amount,Debit/Credit\n2026-11-30,Salary,500,CR\n2026-11-30,Zepto,-75,DR");
assert.deepEqual(Array.from(pairedDirections.rows,row=>row.amount),[-50000,7500]);
const signedCsv="Date,Description,Amount\n2026-11-30,Salary,+500\n2026-11-30,Zepto,-75";
assert.ok(importCsv(signedCsv).directionMapping);
assert.deepEqual(Array.from(importCsv(signedCsv,"signed.csv","positive-credit").rows,row=>row.amount),[-50000,7500]);
assert.deepEqual(Array.from(importCsv(signedCsv,"signed.csv","positive-debit").rows,row=>row.amount),[50000,-7500]);
const makerColumn="Date,Description,Amount,Indicator\n2026-11-30,Salary,500,credit";
assert.ok(importCsv(makerColumn).directionMapping);
assert.equal(importCsv(makerColumn,"signed.csv","column:3").rows[0].amount,-50000);
assert.equal(importCsv("Date,Description,Amount\n2026-11-30,Salary,500CR").rows[0].amount,-50000);
assert.equal(importCsv("Date,Description,Amount,Direction\n2026-11-30,Salary,500CR,DR").rows.length,0);
assert.deepEqual(Array.from(sandbox.testAPI.divideRemainder(10000,4000,1)),[6000]);
assert.deepEqual(Array.from(sandbox.testAPI.divideRemainder(10001,4000,2)),[3001,3000]);
assert.deepEqual(Array.from(sandbox.testAPI.divideRemainder(100,110,2)),[0,0]);
const dashboardPeriod={start:"2026-11-25",end:"2026-12-24"};
const scoped=sandbox.testAPI.dashboardScope([
  {date:"2026-11-24",status:"approved"},{date:"2026-11-25",status:"approved"},
  {date:"2026-12-06",status:"review"},{date:"2026-12-07",status:"approved"},
],dashboardPeriod,"2026-12-06");
assert.deepEqual(Array.from(scoped.approved,row=>row.date),["2026-11-25"]);
assert.deepEqual(Array.from(scoped.pending,row=>row.date),["2026-12-06"]);
const screenshot = [
  ["Date", "Description", "Amount"],
  ["18/09/2026", "AMAZON MARKETPLACE", "1 ,225.00 DR"],
  ["20 Sep 2026", "PAYMENT RECEIVED", "4,000.00 CR"],
  ["2026-09-21", "COFFEE SHOP", "₹150.00"],
  ["2026-09-21", "COFFEE SHOP", "₹150.00"],
  ["31/09/2026", "BAD DATE", "225.00"],
  ["2026-09-25", "TOTAL AMOUNT DUE", "4,000.00"],
].flatMap((line, row) => line.map((text, column) => ({
  text, x: column * 200, y: row * 30 + column, height: 18,
}))).reverse();
const extracted = importScreenshot(screenshot, "Test card", "screen.png");
assert.equal(extracted.rows.length, 4);
assert.equal(extracted.rows[0].amount, 122500);
assert.equal(extracted.rows[0].merchant, "Amazon");
assert.equal(extracted.rows[1].amount, -400000);
assert.equal(extracted.rows[1].merchant, "");
assert.equal(extracted.rows[1].kind, "transfer");
assert.equal(extracted.rows[2].amount, 15000);
assert.equal(extracted.rows[0].confidence,"ocr");
assert.equal(extracted.rows[2].confidence,"ocr-low-direction");
const scoredScreenshot=screenshot.map(word=>({...word,score:word.text==="AMAZON MARKETPLACE"||word.text==="COFFEE SHOP"?0.72:0.99}));
const scored=importScreenshot(scoredScreenshot,"Test card","scored.png");
assert.equal(scored.rows[0].confidence,"ocr-low-score");
assert.equal(scored.rows[1].confidence,"ocr");
assert.equal(scored.rows[2].confidence,"ocr-low-both");
assert.ok(extracted.rows.every(row => row.accountType === "card" && row.status === "review"));
assert.equal(extracted.skipped, 2);
assert.equal(extracted.assumed, 2);
assert.notEqual(extracted.rows[2].fingerprint, extracted.rows[3].fingerprint);
assert.equal(extracted.rows[2].fingerprint, importScreenshot(screenshot, "Test card", "renamed.png").rows[2].fingerprint);
const makeColor=(pixel)=>new Uint8ClampedArray(Array.from({length:6},()=>pixel).flat());
const green=sampleAmountColor(makeColor([12,197,42,255]));
const dark=sampleAmountColor(makeColor([45,46,44,255]));
assert.equal(green,"green");
assert.equal(dark,"dark");
const swiggyRows=[
  ["20/11/2026|19:09","PYU*Instamart GroceryBangalore","₹ 754.00",dark],
  ["21/11/2026 | 00:00","10% Swiggy CashBack","+ ₹ 45.30",green],
  ["22/11/2026 | 00:00","10% Swiggy CashBack","₹ 117.70",green],
  ["22/11/2026 | 06:30","AUTOPAY THANK YOU (Ref# 1234567)","+ ₹ 4,338.00",null],
  ["22/11/2026 | 18:07","Swiggy InstamartBENGALURU","₹ 420.00",dark],
  ["24/11/2026 | 00:00","10% Swiggy CashBack","+ ₹ 42.00",green],
  ["25/11/2026 | 20:16","Swiggy InstamartBENGALURU","₹ 263.00",dark],
  ["25/11/2026 | 15:22","SWIGGY FOODBANGALORE","₹ 177.00",dark],
  ["26/11/2026 | 00:07","PAY*SWIGGY FOODBANGALORE","₹ 171.00",dark],
  ["27/11/2026 | 00:00","10% Swiggy CashBack","+ ₹ 26.30",green],
  ["27/11/2026 | 17:18","Swiggy InstamartBENGALURU","₹ 366.00",dark],
  ["27/11/2026 | 09:40","PTM*SWIGGY INBANGALORE","₹ 392.00",dark],
  ["29/11/2026 | 00:00","10% Swiggy CashBack","+ ₹ 75.80",green],
  ["29/11/2026 | 20:49","Swiggy InstamartBENGALURU","₹ 362.00",dark],
  ["01/12/2026 | 00:00","10% Swiggy CashBack","+ ₹ 36.20",green],
];
const swiggy=importScreenshot(swiggyRows.flatMap(([date,description,value,amountColor],row)=>
  [date,description,value].map((text,i)=>({text,x:i*300,y:row*25,height:15,amountColor:i===2?amountColor:null}))),
  "Swiggy card","swiggy.png");
assert.deepEqual(Array.from(swiggy.rows,row=>row.amount),
  [75400,-4530,-11770,-433800,42000,-4200,26300,17700,17100,-2630,36600,39200,-7580,36200,-3620]);
assert.equal(swiggy.assumed,0);
assert.equal(swiggy.skipped,0);
assert.equal(swiggy.rows[2].confidence,"ocr");
assert.equal(swiggy.rows[3].kind,"transfer");
assert.equal(swiggy.rows[0].description,"PYU*Instamart GroceryBangalore");
assert.equal(swiggy.rows[8].merchant,"Swiggy");
assert.equal(swiggy.rows[14].kind,"reward");
const currencyRows=[
  ["Swiggy Instamart","2 754.00",false],
  ["Swiggy 2 Store","₹ 2754.00",false],
  ["PAY*SWIGGY","2754.00",true],
  ["Swiggy Food","2754.00",false],
  ["Swiggy CashBack","+ 2 45.30",false],
];
const currency=importScreenshot(currencyRows.flatMap(([merchant,value,separatedCurrencyGlyph],row)=>
  ["20/11/2026 | 19:09",merchant,value].map((text,i)=>({text,x:i*300,y:row*25,height:15,
    separatedCurrencyGlyph:i===2&&separatedCurrencyGlyph,amountColor:i===2?"dark":null}))),
  "Swiggy card","currency.png");
assert.deepEqual(Array.from(currency.rows,row=>row.amount),[75400,275400,75400,275400,-4530]);
assert.equal(currency.rows[1].confidence,"ocr");
assert.equal(currency.rows[3].confidence,"ocr-low-currency");
assert.equal(currency.rows[0].description,"Swiggy Instamart");
state.rows = [{
  id:"combined", date:cycle().start, description:"Shared order", account:"Flat card", account_type:"card",
  status:"approved", kind:"expense", amount:100000, personal_amount:40000, category:"Munchies",
  allocations:[
    {category:"Munchies",amount:40000,shares:[{person:"Mira",amount:25000}]},
    {category:"Groceries",amount:60000,shares:[{person:"Dev",amount:35000}]},
  ],
},{
  id:"investment", date:cycle().start, description:"Investment", account:"Bank", account_type:"bank",
  status:"approved",kind:"investment",amount:200000,personal_amount:0,category:"Investments",
}];
state.settings = [{kind:"payment",name:"Flat card",account_type:"card"},{kind:"category",name:"Munchies"}];
state.balances = [{person:"Mira",amount:25000}];
state.asOf = cycle().start;
render();
assert.match(root.innerHTML, /class="btn inbox-status inbox-clear"[^>]*>.*?Inbox clear/s);
assert.match(root.innerHTML, /Your share<\/dt><dd>₹400\.00/);
assert.match(root.innerHTML, /Daily spending/);
assert.match(root.innerHTML, /Groceries<\/span>.*?<b>₹250\.00<\/b>/s);
assert.match(root.innerHTML, /Munchies<\/span>.*?<b>₹150\.00<\/b>/s);
assert.match(root.innerHTML, /data-edit="combined">[\s\S]*?<strong title="Munchies, Groceries">Munchies, Groceries<\/strong><small[^>]*>[^<]*Shared order/);
assert.match(root.innerHTML, /Investments<span class="metric-mark">.*?<\/h2><strong class="numeric">₹2,000\.00<\/strong>/s);
state.rows.push({...state.rows[0],id:"pending-other-cycle",date:"2025-01-01",status:"review"});
render();
assert.match(root.innerHTML, /class="btn inbox-status inbox-pending"[^>]*>.*?1 awaiting review/s);
assert.doesNotMatch(root.innerHTML, /Inbox clear/);
state.error="Could not load ledger";
render();
assert.doesNotMatch(root.innerHTML, /inbox-status/);
state.error="";
state.rows.pop();
const example=spendingBreakdown([
  {kind:"expense",personal_amount:3407929},{kind:"refund",personal_amount:-350000},{kind:"reward",amount:-5000},
  {kind:"investment",amount:500000,personal_amount:0},
]);
assert.equal(example.net,3052929);
const period={start:"2026-06-01",end:"2026-06-30"};
const history=[{start:"2026-05-01",end:"2026-05-31"},{start:"2026-04-01",end:"2026-04-30"}];
const expense=(date,personal_amount,status="approved")=>({date,kind:"expense",personal_amount,status,category:"Groceries"});
const thisCycle=[expense("2026-06-02",40000),expense("2026-06-04",40000),expense("2026-06-09",30000),
  {...expense("2026-06-09",-10000),kind:"refund"},expense("2026-06-10",880000,"review"),expense("2026-06-11",990000)];
const ledger=[...thisCycle,expense("2026-05-04",90000),expense("2026-05-25",210000),
  expense("2026-04-01",50000),expense("2026-04-29",100000)];
const prediction=analyticsSummary(period,history,ledger,"2026-06-10");
assert.equal(prediction.expenditures.first,"2026-06-02");
assert.equal(prediction.expenditures.last,"2026-06-09");
assert.equal(prediction.history[0].expenditures.first,"2026-05-04");
assert.equal(prediction.history[0].expenditures.last,"2026-05-25");
const onlyCredits=analyticsSummary(period,[],[
  {...expense("2026-06-03",-500),kind:"refund"},expense("2026-06-04",0)
],"2026-06-10");
assert.equal(onlyCredits.expenditures.first,"");
assert.equal(onlyCredits.expenditures.last,"");
for(const icon of Object.keys(JSON.parse(iconPack)))assert.match(sandbox.testAPI.ledgerIcon(icon),/<svg/);
assert.equal(prediction.spending.net,100000);
const {days,before,after,delta,percent,categories:changes}=prediction.comparison;
assert.deepEqual({days,before,after,delta},{days:10,before:90000,after:100000,delta:10000});
assert.equal(Math.round(percent*10)/10,11.1);
assert.equal(JSON.stringify(changes),JSON.stringify([["Groceries",10000]]));
const zeroPrior=analyticsSummary(period,history,[...thisCycle,expense("2026-05-30",5000)],"2026-06-10");
assert.equal(zeroPrior.comparison.percent,null);
assert.deepEqual({...prediction.forecast},{amount:250000,samples:2,low:200000,high:300000});
assert.equal(analyticsSummary(period,history,thisCycle,"2026-06-10").forecast.amount,300000);
assert.equal(analyticsSummary(period,history,ledger,"2026-05-31").forecast,null);
assert.equal(analyticsSummary(period,history,ledger,"2026-06-30").forecast,null);
assert.equal(analyticsSummary(period,history,ledger,"2026-06-01").forecast,null);
state.page="analytics";
render();
assert.match(root.innerHTML, /<h1>Analytics<\/h1>/);
assert.match(root.innerHTML, /Spending forecast/);
assert.match(root.innerHTML, /aria-current="page" data-page="analytics"/);
assert.match(root.innerHTML, /<progress class="analytics-progress" aria-label="Cycle elapsed"/);
assert.match(root.innerHTML, /class="current-cycle" aria-current="date"/);
assert.match(root.innerHTML, /Inbox clear/);
state.page = "settings";
render();
assert.match(root.innerHTML, /Saved|Flat card/);
assert.match(root.innerHTML, /data-type-icon="payment-card"/);
assert.equal([...root.innerHTML.matchAll(/data-pick-color=/g)].length,6);
assert.doesNotMatch(root.innerHTML, /type="color"/);
state.settingsTab="categories";
render();
assert.match(root.innerHTML, /data-type-icon="basket"/);
assert.match(root.innerHTML, /data-type-icon="tag"/);
state.settingsTab="accounts";
state.page = "balances";
render();
assert.match(root.innerHTML, /Owes you <strong class="numeric">₹250\.00/);
assert.match(root.innerHTML, /\+₹250\.00 receivable/);
assert.match(root.innerHTML, /1 active person/);
assert.match(root.innerHTML, /Record money received from Mira/);
assert.match(root.innerHTML, /You have no outstanding payments/);
state.balances.push({person:"Dev",amount:-25000});
render();
assert.match(root.innerHTML, /₹0\.00 net balance/);
assert.match(root.innerHTML, /2 active people/);
state.balances[1].amount=-30000;
render();
assert.match(root.innerHTML, /−₹50\.00 payable/);
state.balances.pop();
state.page = "import";
render();
assert.match(root.innerHTML, /Registered account/);
assert.match(root.innerHTML, /Record a transaction yourself/);
assert.match(root.innerHTML, /Saves directly to Review inbox/);
assert.doesNotMatch(root.innerHTML,/id="file"/);
state.account = "Flat card";
state.accountType = "card";
Object.assign(state.rows[0],{source:"example-statement.csv",created_at:Date.now()});
render();
assert.match(root.innerHTML,/id="file"[^>]*accept="\.csv,image/);
assert.match(root.innerHTML,/Recent imports[\s\S]*example-statement\.csv[\s\S]*1 entry/);
state.page = "transactions";
state.rows.push({...state.rows[0],id:"old-reviewed",date:"2025-01-10",description:"Earlier approved purchase"});
state.rows[0].merchant = "Zepto";
state.rows.push({...state.rows[0],id:"second-tagged",merchant:"zepto",description:"Other approved purchase"});
state.rows.push({...state.rows[0],id:"pending",status:"review",description:"Still pending",confidence:"ocr-low-score"});
render();
assert.match(root.innerHTML,/Earlier approved purchase/);
assert.doesNotMatch(root.innerHTML,/Still pending/);
assert.match(root.innerHTML,/Zepto<\/strong><p class="sub">2 debits/);
assert.match(root.innerHTML, /<header class="top">[\s\S]*?data-export[\s\S]*?<\/header>/);
assert.match(root.innerHTML, /class="transaction-layout">\s*<section class="panel transactions-list">/);
state.rows[0].event_name="Wedding Shopping";
const eventRefund={...state.rows[0],id:"event-refund",description:"Event refund",amount:-5000,personal_amount:-5000,kind:"refund",event_name:"",linked_event:"wedding shopping"};
state.rows.push(eventRefund);
render();
assert.match(root.innerHTML, /data-event-spending open>/);
assert.match(root.innerHTML, /data-event-filter="event:wedding shopping"[^>]*>Wedding Shopping<\/button>\s*<span class="numeric">2 entries · ₹350\.00/);
assert.match(root.innerHTML, /data-event-filter="regular"[^>]*>Regular expenses<\/button>\s*<span class="numeric">2 entries · ₹800\.00/);
state.eventFilter="regular";
render();
assert.doesNotMatch(root.innerHTML, /data-edit="event-refund"/);
assert.match(root.innerHTML, /data-edit="old-reviewed"/);
state.eventFilter="";
state.rows.pop();
delete state.rows[0].event_name;
state.page="review";
render();
assert.match(root.innerHTML,/Low OCR confidence/);
assert.match(root.innerHTML,/data-review-row="pending"/);
assert.match(root.innerHTML,/transaction-tag tone-neutral">Expense/);
assert.doesNotMatch(root.innerHTML,/data-approve-high/);
state.rows.push(
  {...state.rows[0],id:"high-ocr",status:"review",confidence:"ocr"},
  {...state.rows[0],id:"investment-review",status:"review",kind:"investment",confidence:"ocr"},
  {...state.rows[0],id:"receipt",status:"review",kind:"income",amount:-80000,confidence:"ocr",description:"Roommate repayment"},
);
render();
assert.match(root.innerHTML,/Approve high-confidence \(1\)/);
assert.match(root.innerHTML,/Confirm investment/);
assert.match(root.innerHTML,/Possible reimbursement/);
assert.match(root.innerHTML,/data-review-repayment/);
state.reviewLow=true;
render();
assert.doesNotMatch(root.innerHTML,/data-review-row="high-ocr"/);
assert.match(root.innerHTML,/data-review-row="pending"/);
state.reviewLow=false;
state.rows.splice(-3);
state.page="transactions";
state.allDates = false;
render();
assert.doesNotMatch(root.innerHTML,/Earlier approved purchase/);
state.cycles = [{name:"Calendar month",start_day:1,active:1}];
assert.equal(cycle(new Date(2026,0,1)).start,"2026-01-01");
assert.equal(cycle(new Date(2026,0,1)).end,"2026-01-31");
state.cycles = [{name:"Month end",start_day:31,active:1}];
assert.equal(cycle(new Date(2026,1,15)).end,"2026-02-27");
assert.equal(cycle(new Date(2026,1,28)).start,"2026-02-28");
assert.equal(cycle(new Date(2026,1,28)).end,"2026-03-30");
state.cycles = [{name:"Within a month",start_day:1,end_day:25,end_month:0,active:1}];
assert.equal(cycle(new Date(2026,1,27)).start,"2026-02-01");
assert.equal(cycle(new Date(2026,1,27)).end,"2026-02-25");
assert.equal(cycle(new Date(2026,1,27)).gap.start,"2026-02-26");
assert.equal(cycle(new Date(2026,1,27)).gap.end,"2026-02-28");
assert.equal(cycle(new Date(2028,1,27)).gap.end,"2028-02-29");
state.page = "overview";
render();
assert.match(root.innerHTML,/Dates outside the cycle/);
assert.match(root.innerHTML,/View all dates/);
state.cycles = [{name:"Across months",start_day:26,end_day:31,end_month:1,active:1}];
assert.equal(cycle(new Date(2028,1,15)).start,"2028-01-26");
assert.equal(cycle(new Date(2028,1,15)).end,"2028-02-29");
assert.equal(cycle(new Date(2028,1,15)).gap,null);
await new Promise(resolve=>setImmediate(resolve));
state.merchants=[{id:"first",name:"Needs Supermarket"},{id:"second",name:"Another merchant"}];
let dialog;
let opened=0;
document.body.append=()=>{};
document.createElement=tag=>{
  assert.equal(tag,"dialog");
  dialog={setAttribute(){},addEventListener(type,callback){assert.equal(type,"close");this.onClose=callback;},
    showModal(){opened++;},remove(){},close(value){this.returnValue=value;this.onClose();}};
  return dialog;
};
const posted=[];
sandbox.fetch=async (url,options)=>{
  posted.push(JSON.parse(options.body));
  return {ok:true,json:async()=>({ok:true,merged:true})};
};
const rename={kind:"rename-merchant",id:"second",name:"needs supermarket"};
const cancelled=saveMerchantName(rename);
assert.equal(opened,1);
assert.match(dialog.innerHTML,/This cannot be undone/);
assert.equal(posted.length,0);
dialog.close("cancel");
assert.equal(await cancelled,null);
assert.equal(posted.length,0);
const confirmed=saveMerchantName(rename);
assert.equal(opened,2);
assert.equal(posted.length,0);
dialog.close("confirm");
assert.equal((await confirmed).merged,true);
assert.equal(posted[0].mergeInto,"first");
assert.equal(posted[0].confirmation,"MERGE");
state.page="review";
state.rows=[
  {id:"first",date:"2026-12-04",created_at:3,kind:"expense",status:"review"},
  {id:"second",date:"2026-12-03",created_at:2,kind:"expense",status:"review"},
  {id:"third",date:"2026-12-02",created_at:1,kind:"expense",status:"review"},
  {id:"approved",date:"2026-12-02",created_at:1,kind:"expense",status:"approved"},
];
assert.deepEqual(Array.from(remainingReviewOrder("second")),["third","first"]);
state.rows[0].amount=900;
state.rows[1].amount=300;
state.rows[2].amount=500;
state.rows[1].confidence="ocr-low-score";
state.reviewSort="smallest";
assert.deepEqual(Array.from(remainingReviewOrder("second")),["third","first"]);
state.reviewLow=true;
assert.deepEqual(Array.from(remainingReviewOrder("first")),["second"]);
state.reviewLow=false;
state.reviewSort="";
const merchantPanel=merchantSummary([
  {merchant:"Named grocer",status:"approved",amount:2500},
  {merchant:"Merchant A12BC34D",merchant_is_placeholder:true,status:"approved",amount:3500},
  {merchant:null,status:"approved",amount:2000},
]);
assert.match(merchantPanel,/<details[^>]*data-top-merchants[^>]*>/);
assert.match(merchantPanel,/Named grocer/);
assert.match(merchantPanel,/Others<\/strong><p class="sub">2 debits<\/p><\/div>\s*<span class="numeric">₹55\.00/);
assert.doesNotMatch(merchantPanel,/A12BC34D/);
console.log("Import parser and ledger render checks passed");
