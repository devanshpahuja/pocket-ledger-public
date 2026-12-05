import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dataDir = mkdtempSync(join(tmpdir(), "pocket-ledger-test-"));
const legacyDb = new DatabaseSync(join(dataDir, "pocket-ledger.sqlite"));
legacyDb.exec(readFileSync("drizzle/0000_initial.sql","utf8"));
legacyDb.prepare(`INSERT INTO transactions
  (id,user_id,account,source,source_row,fingerprint,date,description,amount,kind,status,personal_amount,note,created_at)
  VALUES ('legacy','local-owner','Old bank','legacy.csv',1,'old','2025-10-01','Legacy expense',5000,'expense','approved',3500,'Existing remarks',1)`).run();
legacyDb.exec("INSERT INTO transactions SELECT 'other-row','other-user',account,account_type,source,source_row,fingerprint,date,value_date,description,reference,amount,balance,category,kind,status,personal_amount,note,confidence,created_at FROM transactions WHERE id='legacy'");
legacyDb.close();
const port = 4187;
const child = spawn(process.execPath, ["scripts/local-server.mjs"], {
  cwd: process.cwd(),
  env: { ...process.env, POCKET_LEDGER_DATA_DIR:dataDir, POCKET_LEDGER_PORT:String(port),POCKET_LEDGER_OCR_PYTHON:join(dataDir,"missing-python") },
  stdio:["ignore","pipe","pipe"],
});
let output = "";
child.stderr.on("data", chunk => { output += chunk.toString(); });
try {
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt=0; attempt<30; attempt++) {
    if (child.exitCode !== null) break;
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Local server unavailable: ${output}`);
  const appHtml=await (await fetch(base)).text();
  assert.match(appHtml,/<template id="ledger-footer">[\s\S]*href="\/privacy"[\s\S]*href="\/terms"/);
  for(const [path,title] of [["/privacy","Privacy Policy"],["/terms","Terms of Service"]]){
    const response=await fetch(base+path);
    assert.equal(response.status,200);
    assert.match(response.headers.get("content-type"),/^text\/html/);
    const page=await response.text();
    assert.ok(page.includes(`<h1>${title}</h1>`));
    assert.match(page,/Created by <strong>ashvend<\/strong> with love/);
    assert.doesNotMatch(page,/src="\/app\.js/);
  }
  const ocr=await fetch(base+"/api/screenshot?engine=auto",{method:"POST",headers:{"Content-Type":"image/png"},body:Buffer.from("synthetic")});
  assert.equal(ocr.status,422);
  assert.deepEqual(await ocr.json(),{engine:"PaddleOCR",canRetryWithWindows:process.platform==="win32",error:"PaddleOCR could not read this image."});
  const api = base + "/api/transactions";
  const request = async (url, method, body) => fetch(base+url,{
    method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  const row = {
    account:"Test bank", accountType:"bank", source:"synthetic.csv", sourceRow:1,
    fingerprint:"test|2026-01-01|11600|ref1", date:"2026-01-01",
    valueDate:"2026-01-01", description:"UPI-ZEPTO MARKETPLACE",
    reference:"ref1", amount:11600, balance:3785523, category:"Groceries",
    kind:"expense", status:"approved", personalAmount:11600, confidence:"medium",
  };
  const post = async () => {
    const r = await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({rows:[row]})});
    assert.equal(r.status,201);return r.json();
  };
  assert.equal((await request("/api/transactions","POST",{rows:[row]})).status,400);
  assert.equal((await request("/api/settings","POST",{kind:"payment",name:"Test bank",accountType:"bank",color:"#D86735"})).status,201);
  assert.equal((await request("/api/transactions","POST",{rows:[{...row,accountType:"card"}]})).status,400);
  assert.equal((await post()).inserted,1);
  assert.equal((await post()).duplicates,1);
  const found = await (await fetch(api)).json();
  assert.equal(found.transactions.length,2);
  assert.equal(found.transactions[0].amount,11600);
  const legacy = found.transactions.find(row=>row.id==="legacy");
  assert.equal(legacy.note,"Existing remarks");
  assert.equal(legacy.personal_amount,3500);
  assert.equal(legacy.debit_id,"DBT-legacy");
  const patch = await fetch(api,{method:"PATCH",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({id:found.transactions[0].id,kind:"expense",status:"approved",category:"Groceries",personalAmount:5800,note:"Split two ways"})});
  assert.equal(patch.status,200);
  const updated = await (await fetch(api)).json();
  assert.equal(updated.transactions[0].personal_amount,5800);
  const ledger = async () => (await (await fetch(api)).json());
  const makeRow = async (options) => {
    const response = await request("/api/transactions","POST",{rows:[{...row,...options}]});
    assert.equal(response.status,201);
    return (await ledger()).transactions.find(t=>t.fingerprint===options.fingerprint);
  };
  assert.equal((await request("/api/settings","POST",{kind:"category",name:"Munchies"})).status,201);
  assert.equal((await request("/api/settings","POST",{kind:"payment",name:"Flat card",accountType:"card"})).status,201);
  assert.equal((await request("/api/settings","POST",{kind:"category",name:"munchies"})).status,409);
  const purchase=await makeRow({fingerprint:"shared-purchase",amount:100000,personalAmount:100000,status:"review",merchant:"Zepto"});
  assert.equal(purchase.merchant,"Zepto");
  const shared={
    id:purchase.id,kind:"expense",status:"approved",category:"Munchies",personalAmount:0,note:"Shared grocery delivery",merchant:"Zepto Grocery",
    allocations:[
      {category:"Munchies",amount:40000,shares:[{person:"Mira",amount:25000}]},
      {category:"Groceries",amount:60000,shares:[{person:"Mira",amount:15000},{person:"Dev",amount:20000}]},
    ],
  };
  assert.equal((await request("/api/transactions","PATCH",{...shared,allocations:shared.allocations.slice(0,1)})).status,400);
  assert.equal((await request("/api/transactions","PATCH",shared)).status,200);
  let data=await ledger();
  assert.equal(data.settings.length,3);
  const saved=data.transactions.find(item=>item.id===purchase.id);
  assert.equal(saved.personal_amount,40000);
  assert.equal(saved.status,"approved");
  assert.equal(saved.merchant,"Zepto Grocery");
  assert.equal(saved.debit_id,purchase.debit_id);
  assert.notEqual(saved.debit_id,legacy.debit_id);
  assert.deepEqual(saved.allocations,shared.allocations);
  assert.deepEqual(data.balances.map(({person,amount})=>({person,amount})),[{person:"Dev",amount:20000},{person:"Mira",amount:40000}]);
  assert.deepEqual(data.balances.find(item=>item.person==="Mira").activity.map(({source,id,category,amount})=>({source,id,category,amount})),[
    {source:"split",id:purchase.id,category:"Munchies",amount:25000},
    {source:"split",id:purchase.id,category:"Groceries",amount:15000},
  ]);

  const opening={id:"opening-1",person:"dev",amount:-28000,note:"Existing loan"};
  assert.equal((await request("/api/balances","POST",opening)).status,201);
  assert.equal((await request("/api/balances","POST",opening)).status,201);
  const repayment=await makeRow({fingerprint:"mira-repayment",amount:-10000,personalAmount:0,status:"review"});
  assert.equal(repayment.debit_id,null);
  assert.equal((await request("/api/transactions","PATCH",{
    id:repayment.id,kind:"reimbursement",status:"approved",category:"Personal transfer",personalAmount:0,note:"Part repayment",settlementPerson:"mira",
  })).status,200);
  data=await ledger();
  assert.equal(data.outstandingEntries.length,1);
  assert.deepEqual(data.balances.map(({amount})=>amount),[-8000,30000]);
  assert.equal(data.balances.find(item=>item.person==="Mira").activity.find(item=>item.id===repayment.id).source,"repayment");
  assert.equal(data.outstandingEntries[0].action,null);
  const manual={id:"repayment-1",person:"Mira",amount:-30000,note:"Rest paid in cash",action:"received"};
  assert.equal((await request("/api/balances","POST",{...manual,amount:30000})).status,400);
  assert.equal((await request("/api/balances","POST",manual)).status,201);
  const settled=(await ledger()).balances.find(item=>item.person==="Mira");
  assert.equal(settled.amount,0);
  assert.equal(settled.activity.find(item=>item.source==="manual").action,"received");

  const discarded=await makeRow({fingerprint:"discarded",status:"review"});
  assert.equal((await request("/api/transactions","DELETE",{id:discarded.id})).status,200);
  assert.equal((await request("/api/transactions","DELETE",{id:purchase.id})).status,409);
  assert.ok(!(await ledger()).transactions.some(t=>t.id===discarded.id));
  const reimport=await request("/api/transactions","POST",{rows:[{...row,fingerprint:"discarded",status:"review"}]});
  assert.equal((await reimport.json()).duplicates,1);

  const settings = values=>request("/api/settings","POST",values);
  assert.equal((await settings({kind:"cycle",name:"Calendar month",startDay:1})).status,201);
  assert.equal((await settings({kind:"cycle",name:"Pay cycle",startDay:25})).status,201);
  assert.equal((await settings({kind:"active-cycle",name:"Calendar month"})).status,201);
  assert.deepEqual((await ledger()).cycles.map(c=>[c.name,c.start_day,c.active]),[["Calendar month",1,1],["Pay cycle",25,0]]);
  assert.equal((await settings({kind:"cycle",name:"Calendar month",startDay:2})).status,201);
  assert.equal((await settings({kind:"active-cycle",name:""})).status,201);
  assert.deepEqual((await ledger()).cycles.map(c=>[c.start_day,c.active]),[[2,0],[25,0]]);
  assert.equal((await settings({kind:"cycle",name:"Within month",startDay:1,endDay:26,endMonth:0})).status,201);
  assert.equal((await settings({kind:"cycle",name:"Across months",startDay:25,endDay:26,endMonth:1})).status,201);
  assert.equal((await settings({kind:"cycle",name:"Reversed",startDay:26,endDay:25,endMonth:0})).status,400);
  const newCycles=(await ledger()).cycles;
  assert.equal(newCycles.find(c=>c.name==="Across months").end_month,1);
  assert.equal(newCycles.find(c=>c.name==="Within month").end_day,26);

  assert.equal((await settings({kind:"opening-balance",name:"Test bank",date:"2026-02-30",balance:100000})).status,400);
  assert.equal((await settings({kind:"opening-balance",name:"Test bank",date:"2026-01-10",balance:100000})).status,201);
  await makeRow({fingerprint:"anchor-day",date:"2026-01-10",amount:12000,personalAmount:12000,status:"review"});
  await makeRow({fingerprint:"later-credit",date:"2026-01-11",amount:-1500,personalAmount:0,kind:"income",status:"approved"});
  await makeRow({fingerprint:"future",date:"2026-01-25",amount:400,personalAmount:400,status:"approved"});
  const asOf="2026-01-12";
  const snapshot=async account=>(await (await fetch(api+"?asOf="+asOf)).json()).settings.find(item=>item.name===account);
  assert.equal((await snapshot("Test bank")).current_balance,89500);
  const adjust = (name,expected,actual)=>request("/api/account-adjustments","POST",{name,date:asOf,expected,actual});
  assert.equal((await (await adjust("Test bank",89500,89500)).json()).adjusted,false);
  const [adjust1,adjust2]=await Promise.all([adjust("Test bank",89500,88000),adjust("Test bank",89500,88000)]);
  assert.deepEqual([adjust1.status,adjust2.status].sort(),[201,409]);
  assert.equal((await snapshot("Test bank")).current_balance,88000);
  assert.equal((await adjust("Test bank",88000,90000)).status,201);
  assert.equal((await snapshot("Test bank")).current_balance,90000);
  assert.deepEqual((await ledger()).transactions.filter(t=>t.source==="Balance adjustment").map(t=>[t.kind,t.amount]).sort(),
    [["expense",1500],["income",-2000]]);
  assert.equal((await settings({kind:"opening-balance",name:"Flat card",date:"2026-01-10",balance:20000})).status,201);
  await makeRow({account:"Flat card",accountType:"card",fingerprint:"card-after-opening",date:"2026-01-11",amount:5000,personalAmount:5000});
  assert.equal((await snapshot("Flat card")).current_balance,25000);
  assert.equal((await adjust("Flat card",25000,27000)).status,201);
  assert.equal((await snapshot("Flat card")).current_balance,27000);
  const a=await makeRow({fingerprint:"unknown-1",description:"UPI FABULOUS CAFE REF 1234567",status:"review"});
  const b=await makeRow({fingerprint:"unknown-2",description:"FABULOUS CAFE RRN 8765432",status:"review"});
  assert.match(a.merchant,/^Merchant /);
  assert.equal(a.merchant_id,b.merchant_id);
  const bulk=()=>request("/api/transactions","POST",{action:"approve-selected",ids:[a.id,b.id]});
  assert.equal((await (await bulk()).json()).approved,2);
  assert.equal((await (await bulk()).json()).approved,0);
  const firstBills=(await ledger()).transactions.filter(t=>[a.id,b.id].includes(t.id));
  assert.equal(firstBills.length,2);
  assert.ok(firstBills.every(t=>t.status==="approved"&&t.bill_id.startsWith("BILL-")));
  assert.notEqual(firstBills[0].bill_id,firstBills[1].bill_id);
  assert.equal((await settings({kind:"rename-merchant",id:a.merchant_id,name:"Fabulous Cafe"})).status,201);
  const repeat=await makeRow({fingerprint:"unknown-3",description:"POS Fabulous Cafe REF 5467890",status:"review"});
  assert.equal(repeat.merchant,"Fabulous Cafe");
  const after=(await ledger()).transactions;
  for(const before of firstBills){
    const entry=after.find(t=>t.id===before.id);
    assert.equal(entry.merchant,"Fabulous Cafe");
    assert.equal(entry.bill_id,before.bill_id);
  }
  assert.equal((await settings({kind:"bank-account-kind",name:"Test bank",bankKind:"savings"})).status,201);
  assert.equal((await snapshot("Test bank")).bank_account_kind,"savings");
  assert.equal((await settings({kind:"category-marker",name:"Groceries",marker:"Essential"})).status,201);
  assert.equal((await ledger()).settings.find(item=>item.name==="Groceries").category_marker,"Essential");
  assert.equal((await snapshot("Test bank")).color,"#d86735");
  assert.equal((await settings({kind:"account-color",name:"Test bank",color:"red"})).status,400);
  assert.equal((await settings({kind:"account-color",name:"Test bank",color:"#1d7467"})).status,201);
  assert.equal((await snapshot("Test bank")).color,"#1d7467");
  assert.equal((await settings({kind:"category",name:"Color test",color:"#7e398e"})).status,201);
  assert.equal((await snapshot("Color test")).color,"#7e398e");
  assert.equal((await settings({kind:"category-color",name:"Groceries",color:"#658c37"})).status,201);
  assert.equal((await snapshot("Groceries")).color,"#658c37");
  assert.equal((await snapshot("Groceries")).category_marker,"Essential");
  const groceries={kind:"category-details",name:"Groceries",marker:"Essential",color:"#658c37"};
  assert.equal((await settings({...groceries,icon:"coffee"})).status,201);
  assert.equal((await settings(groceries)).status,201);
  assert.equal((await snapshot("Groceries")).category_icon,"coffee");
  assert.equal((await settings({...groceries,icon:"made-up"})).status,400);
  assert.equal((await settings({...groceries,icon:""})).status,201);
  assert.equal((await snapshot("Groceries")).category_icon,null);
  assert.equal((await settings({kind:"category",name:"Coffee runs",icon:"coffee"})).status,201);
  assert.equal((await snapshot("Coffee runs")).category_icon,"coffee");
  assert.equal((await settings({kind:"recurring-bill",name:"Internet",matchText:"Fibre Internet",account:"Test bank",active:1})).status,201);
  const bill=(await ledger()).recurringBills.find(item=>item.name==="Internet");
  const recurring=await makeRow({fingerprint:"internet",description:"FIBRE INTERNET 117654",amount:20000,personalAmount:20000});
  assert.equal(recurring.recurring_bill_id,bill.id);
  assert.equal(recurring.recurring_bill_name,"Internet");
  const differentAccount=await makeRow({account:"Flat card",accountType:"card",fingerprint:"internet-other-account",description:"FIBRE INTERNET 117654"});
  assert.equal(differentAccount.recurring_bill_id,null);
  assert.equal((await settings({kind:"recurring-bill",id:bill.id,name:"Internet",matchText:"Fibre Internet",account:"Test bank",active:0})).status,201);
  const paused=await makeRow({fingerprint:"internet-paused",description:"FIBRE INTERNET 117655"});
  assert.equal(paused.recurring_bill_id,null);
  const original=await makeRow({fingerprint:"wedding",description:"Wedding venue",amount:10000,personalAmount:10000,status:"approved"});
  const edit=(item,values)=>request("/api/transactions","PATCH",{
    id:item.id,kind:item.kind,category:item.category,status:"approved",personalAmount:item.personal_amount,note:"",...values,
  });
  assert.equal((await edit(original,{eventName:"Wedding"})).status,200);
  const refundRow=await makeRow({fingerprint:"wedding-refund",amount:-3000,personalAmount:0,kind:"income",status:"review"});
  assert.equal((await edit(refundRow,{kind:"refund",personalAmount:-3000,linkedTransactionId:original.id})).status,200);
  const secondRefund=await makeRow({fingerprint:"wedding-refund-two",amount:-8000,personalAmount:0,kind:"income",status:"review"});
  assert.equal((await edit(secondRefund,{kind:"refund",personalAmount:-8000,linkedTransactionId:original.id})).status,409);
  const remainingRefund=await makeRow({fingerprint:"wedding-refund-rest",amount:-7000,personalAmount:0,kind:"income",status:"review"});
  assert.equal((await edit(remainingRefund,{kind:"refund",personalAmount:-7000,linkedTransactionId:original.id})).status,200);
  const refund=(await ledger()).transactions.find(item=>item.id===refundRow.id);
  assert.equal(refund.linked_event,"Wedding");
  assert.equal(refund.linked_description,"Wedding venue");
  const incorrect=await makeRow({account:"Flat card",accountType:"card",date:"2026-01-12",
    description:"Swiggy debit",fingerprint:"flat card|2026-01-12|275400||swiggy debit|1",amount:275400,
    personalAmount:275400,status:"review",confidence:"ocr-low-currency"});
  assert.equal((await edit(incorrect,{amount:75400,personalAmount:0,
    allocations:[{category:"Groceries",amount:75400,shares:[]}]})).status,200);
  const corrected=(await ledger()).transactions.find(item=>item.id===incorrect.id);
  assert.equal(corrected.amount,75400);
  assert.equal(corrected.personal_amount,75400);
  assert.equal(corrected.confidence,"ocr-corrected");
  const correctedImport=await request("/api/transactions","POST",{rows:[{...row,account:"Flat card",accountType:"card",
    description:"Swiggy debit",date:"2026-01-12",fingerprint:"flat card|2026-01-12|75400||swiggy debit|1",
    amount:75400,personalAmount:75400,status:"review",confidence:"ocr"}]});
  assert.equal((await correctedImport.json()).duplicates,1);
  const bulkFirst=await makeRow({fingerprint:"bulk-discard-1",status:"review"});
  const bulkSecond=await makeRow({fingerprint:"bulk-discard-2",status:"review"});
  const discardSelected=()=>request("/api/transactions","DELETE",{ids:[bulkFirst.id,bulkSecond.id,original.id]});
  assert.equal((await (await discardSelected()).json()).discarded,2);
  assert.equal((await (await discardSelected()).json()).discarded,0);
  const afterDiscard=await ledger();
  assert.ok(afterDiscard.transactions.find(t=>t.id===original.id));
  assert.ok(!afterDiscard.transactions.some(t=>t.id===bulkFirst.id||t.id===bulkSecond.id));
  const trashed=await makeRow({fingerprint:"trash-approved",description:"Trash test",status:"approved"});
  assert.equal((await request("/api/transactions","DELETE",{id:trashed.id,reason:"Duplicate entry"})).status,200);
  let trash=(await ledger()).trash;
  assert.equal(trash.find(t=>t.id===trashed.id).trash_reason,"Duplicate entry");
  assert.equal(trash.find(t=>t.id===trashed.id).pre_trash_status,"approved");
  assert.ok(!(await ledger()).transactions.some(t=>t.id===trashed.id));
  assert.equal((await request("/api/transactions","POST",{id:trashed.id,action:"restore-trashed"})).status,200);
  assert.equal((await ledger()).transactions.find(t=>t.id===trashed.id).status,"approved");
  assert.equal((await request("/api/transactions","DELETE",{id:original.id,reason:"Other"})).status,409);
  assert.equal((await request("/api/transactions","DELETE",{id:trashed.id,reason:"Other"})).status,200);
  const purge={id:trashed.id,action:"purge-trashed",confirmation:"DELETE"};
  assert.equal((await request("/api/transactions","DELETE",{...purge,confirmation:"yes"})).status,400);
  assert.equal((await request("/api/transactions","DELETE",purge)).status,200);
  trash=(await ledger()).trash;
  assert.ok(!trash.some(t=>t.id===trashed.id));
  const linkedIds=[refundRow.id,remainingRefund.id,original.id];
  const moveLinkedToTrash=async()=>{
    for(const id of linkedIds){
      assert.equal((await request("/api/transactions","DELETE",{id,reason:"Other"})).status,200);
    }
  };
  await moveLinkedToTrash();
  const restoreBatch=ids=>request("/api/transactions","POST",{action:"restore-trashed",ids});
  assert.deepEqual((await (await restoreBatch([refundRow.id])).json()).changedIds,[]);
  const restored=(await (await restoreBatch([...linkedIds,refundRow.id,corrected.id])).json()).changedIds;
  assert.equal(restored[0],original.id);
  assert.deepEqual(new Set(restored),new Set(linkedIds));
  assert.ok((await ledger()).transactions.filter(t=>restored.includes(t.id)).every(t=>t.status==="approved"));
  await moveLinkedToTrash();
  const purgeBatch=(ids,confirmation)=>request("/api/transactions","DELETE",{action:"purge-trashed",ids,confirmation});
  assert.equal((await purgeBatch(linkedIds)).status,400);
  assert.deepEqual((await (await purgeBatch([original.id],"DELETE")).json()).changedIds,[]);
  const purged=(await (await purgeBatch([original.id,refundRow.id,remainingRefund.id,corrected.id],"DELETE")).json()).changedIds;
  assert.equal(purged.at(-1),original.id);
  assert.deepEqual(new Set(purged),new Set(linkedIds));
  const afterPurge=await ledger();
  assert.ok(afterPurge.transactions.some(t=>t.id===corrected.id));
  assert.ok(!afterPurge.trash.some(t=>linkedIds.includes(t.id)));
  const restoredReview=(await (await restoreBatch([bulkFirst.id,bulkSecond.id])).json()).changedIds;
  assert.deepEqual(new Set(restoredReview),new Set([bulkFirst.id,bulkSecond.id]));
  assert.ok((await ledger()).transactions.filter(t=>restoredReview.includes(t.id)).every(t=>t.status==="review"));
  const merchantOriginal=await makeRow({fingerprint:"merchant-stem",description:"aaaabcccc",status:"review"});
  const merchantSuffix=await makeRow({fingerprint:"merchant-suffix",description:"aaaabcccc2323",merchant:"aaaabcccc2323",status:"review"});
  assert.equal(merchantSuffix.merchant_id,merchantOriginal.merchant_id);
  assert.equal(merchantSuffix.merchant_match_score,97);
  const merchantRepeat=await makeRow({fingerprint:"merchant-suffix-repeat",description:"AAAABCCCC2323",status:"review"});
  assert.equal(merchantRepeat.merchant_id,merchantOriginal.merchant_id);
  assert.equal(merchantRepeat.merchant_match_score,97);
  const differentMerchant=await makeRow({fingerprint:"different-merchant",description:"aaaabcccc MART",status:"review"});
  assert.notEqual(differentMerchant.merchant_id,merchantOriginal.merchant_id);
  assert.equal((await edit(merchantSuffix,{merchant:merchantSuffix.merchant})).status,200);
  assert.equal((await ledger()).transactions.find(item=>item.id===merchantSuffix.id).merchant_match_score,97);
  const occupiedName="Fabulous Cafe";
  const sourceBefore=(await ledger()).transactions.find(item=>item.id===merchantSuffix.id);
  assert.equal((await settings({kind:"merchant-categories",id:merchantOriginal.merchant_id,categories:["Shopping"]})).status,201);
  const defaulted=await makeRow({fingerprint:"merchant-category-default",description:"AAAABCCCC2323",category:"Groceries",status:"review"});
  assert.equal(defaulted.category,"Shopping");
  assert.equal((await settings({kind:"merchant-categories",id:merchantOriginal.merchant_id,categories:["Shopping","Groceries"]})).status,201);
  const stillSuggested=await makeRow({fingerprint:"merchant-category-multiple",description:"AAAABCCCC2323",category:"Food & drinks",status:"review"});
  assert.equal(stillSuggested.category,"Food & drinks");
  const cafe=(await ledger()).merchants.find(item=>item.name===occupiedName);
  assert.equal((await settings({kind:"merchant-categories",id:cafe.id,categories:["Food & drinks","Groceries"]})).status,201);
  const rename={kind:"rename-merchant",id:merchantOriginal.merchant_id,name:occupiedName.toUpperCase()};
  const conflict=await settings(rename);
  assert.equal(conflict.status,409);
  const {merge}=await conflict.json();
  assert.equal(merge.targetName,occupiedName);
  assert.equal((await ledger()).transactions.find(item=>item.id===merchantSuffix.id).merchant_id,merchantOriginal.merchant_id);
  assert.equal((await settings({...rename,mergeInto:merge.targetId,sourceName:merge.sourceName})).status,409);
  assert.equal((await settings({...rename,mergeInto:merge.targetId,sourceName:merge.sourceName,confirmation:"MERGE"})).status,201);
  const merged=await ledger();
  assert.ok(!merged.merchants.some(item=>item.id===merchantOriginal.merchant_id));
  assert.deepEqual(merged.merchants.find(item=>item.id===cafe.id).categories.sort(),["Food & drinks","Groceries","Shopping"]);
  const moved=merged.transactions.find(item=>item.id===merchantSuffix.id);
  assert.equal(moved.merchant,occupiedName);
  assert.equal(moved.bill_id,sourceBefore.bill_id);
  const afterMerge=await makeRow({fingerprint:"after-merchant-merge",description:"AAAABCCCC2323",status:"review"});
  assert.equal(afterMerge.merchant,occupiedName);
  assert.equal((await settings({kind:"payment",name:"Household cash",accountType:"cash"})).status,201);
  const cashEntry={action:"record-manual",submissionId:crypto.randomUUID(),account:"Household cash",
    date:"2026-01-22",description:"Cash vegetables",reference:"R-12",amount:22500,status:"approved"};
  const recordManual=payload=>request("/api/transactions","POST",payload);
  assert.equal((await recordManual({...cashEntry,account:"Unregistered account"})).status,400);
  assert.equal((await recordManual({...cashEntry,date:"2026-02-31"})).status,400);
  assert.deepEqual(await (await recordManual(cashEntry)).json(),{inserted:1,duplicates:0});
  assert.deepEqual(await (await recordManual(cashEntry)).json(),{inserted:0,duplicates:1});
  const manualRow=(await ledger()).transactions.find(item=>item.description==="Cash vegetables");
  assert.equal(manualRow.source,"Manual entry");
  assert.equal(manualRow.status,"review");
  assert.equal(manualRow.account_type,"cash");
  assert.equal(manualRow.personal_amount,22500);
  assert.equal(manualRow.reference,"R-12");
  const refundInput={...cashEntry,submissionId:crypto.randomUUID(),description:"Cash refund",amount:-22500};
  assert.equal((await recordManual(refundInput)).status,201);
  const manualRefund=(await ledger()).transactions.find(item=>item.description==="Cash refund");
  assert.equal(manualRefund.kind,"income");
  assert.equal(manualRefund.personal_amount,0);
  assert.equal((await request("/api/transactions","POST",{rows:[{...row,account:"Household cash",accountType:"cash"}]})).status,400);
  const bankBeforeRename=await snapshot("Test bank");
  const updatedBank=await settings({kind:"update-payment",name:"Renamed bank",originalName:"Test bank",
    date:bankBeforeRename.opening_date,balance:bankBeforeRename.opening_balance,bankKind:"savings",color:"#397661"});
  assert.equal(updatedBank.status,200);
  const renamedBank=await snapshot("Renamed bank");
  assert.equal(renamedBank.current_balance,bankBeforeRename.current_balance);
  assert.equal(renamedBank.import_key,"Test bank");
  assert.equal((await ledger()).recurringBills.find(item=>item.id===bill.id).account,"Renamed bank");
  assert.equal((await ledger()).transactions.find(item=>item.id===purchase.id).account,"Renamed bank");
  assert.equal((await settings({kind:"remove-payment",name:"Renamed bank",confirmation:"REMOVE"})).status,409);
  assert.equal((await settings({kind:"payment",name:"Test bank",accountType:"bank"})).status,409);
  const renamedReimport=await request("/api/transactions","POST",{rows:[{...row,account:"Renamed bank"}]});
  assert.equal((await renamedReimport.json()).duplicates,1);
  assert.equal((await request("/api/reset","POST",{confirmation:"yes"})).status,400);
  assert.ok((await ledger()).transactions.length>0);
  assert.equal((await fetch(base+"/api/reset",{method:"POST",headers:{"Content-Type":"text/plain"},body:'{"confirmation":"RESET"}'})).status,415);
  assert.equal((await request("/api/reset","POST",{confirmation:"RESET"})).status,200);
  const cleared=await ledger();
  for(const key of ["transactions","settings","cycles","merchants","recurringBills","balances","outstandingEntries","trash"]){
    assert.deepEqual(cleared[key],[]);
  }
  const resetDb=new DatabaseSync(join(dataDir,"pocket-ledger.sqlite"),{readOnly:true});
  assert.equal(resetDb.prepare("SELECT COUNT(*) AS count FROM transactions WHERE user_id='local-owner'").get().count,0);
  assert.equal(resetDb.prepare("SELECT COUNT(*) AS count FROM merchant_aliases WHERE user_id='local-owner'").get().count,0);
  assert.equal(resetDb.prepare("SELECT COUNT(*) AS count FROM transactions WHERE user_id='other-user'").get().count,1);
  resetDb.close();
  console.log("Local server, migration, registered imports, cycles, balances, adjustments, splits, and discard checks passed");
} finally {
  child.kill();
}
