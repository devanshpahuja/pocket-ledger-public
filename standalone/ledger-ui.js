const categories = ["Groceries","Food & drinks","Shopping","Transport","Bills & utilities","Subscriptions","Health","Entertainment","Rent","Travel","Investments","Rewards","Card payment","Income","Personal transfer","Other","Uncategorized"];
const accountDefaultColor=type=>type==="card"?"#79a287":"#163e31";
const categoryDefaultColor="#163e31";
const categoryChartColors=["#163e31","#527b10","#a15119","#79a287","#a33b20","#86b84d"];
const ledgerColor=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
const kinds = ["expense","income","transfer","refund","reward","investment","reimbursement"];
const paymentTypes = {bank:"Bank account",card:"Credit card",cash:"Cash",wallet:"Digital wallet"};
const bankAccountKinds = {"":"Unspecified",savings:"Savings",current:"Current",other:"Other"};
const moneyInput = value => value == null ? "" : (value/100).toFixed(2);
function iconSelect(attributes,options){
  return `<select class="icon-select" ${attributes}><button type="button"><selectedcontent></selectedcontent></button>${options}</select>`;
}
function iconOption(value,label,icon,selected){
  return `<option value="${esc(value)}" ${selected?"selected":""}>${ledgerIcon(icon)}<span class="select-label">${esc(label)}</span></option>`;
}
function paymentOption(item,selected,includeType=false){
  const label=includeType?`${item.name} · ${paymentLabel(item)}`:item.name;
  return iconOption(item.name,label,accountTypeIcon(item.account_type),item.name===selected);
}
const accountOptions = selected => Object.entries(paymentTypes).map(([value,name])=>
  iconOption(value,name,accountTypeIcon(value),value===selected)).join("");
const bankKindOptions = selected => Object.entries(bankAccountKinds).map(([value,name])=>
  iconOption(value,name,"bank",value===(selected||""))).join("");
function accountFilterOptions(rows,names,selected){
  const types=new Map(rows.map(row=>[row.account,row.account_type]));
  return iconOption("","All accounts","wallet",!selected)+names.map(name=>
    iconOption(name,name,accountTypeIcon(types.get(name)),name===selected)).join("");
}
const paymentLabel = item => [paymentTypes[item.account_type],bankAccountKinds[item.bank_account_kind]].filter(Boolean).join(" · ");
const transactionEvent = row => row.event_name?.trim()||row.linked_event?.trim()||"";
function spendingGroup(row){
  if(!["expense","refund"].includes(row.kind))return "";
  const name=transactionEvent(row);
  return name?`event:${name.toLowerCase()}`:"regular";
}
const ocrConfidenceReason = confidence => ({
  "ocr-low-score":"OCR scored part of this row below 85%.",
  "ocr-low-direction":"The screenshot did not supply an explicit debit or credit direction.",
  "ocr-low-both":"OCR scored part of this row below 85%, and debit or credit direction was inferred.",
  "ocr-low-currency":"Check the amount against the screenshot. OCR may have read the rupee symbol as an extra 2.",
})[confidence]||"";
function ocrConfidenceFlag(confidence){
  const reason=ocrConfidenceReason(confidence);
  return reason?`<span class="ocr-confidence" title="${esc(reason)}">Low OCR confidence</span>`:"";
}

function categoryNames() {
  const custom = state.settings.filter(entry=>entry.kind==="category").map(entry=>entry.name);
  return [...new Set([...categories,...custom])];
}

function categoryOptions(selected,preferred=[]) {
  return [...new Set([...preferred,...categoryNames(),selected].filter(Boolean))].map(name=>
    iconOption(name,name,categoryTypeIcon(name),name===selected)).join("");
}

const configuredCategories=transaction=>state.merchants.find(item=>item.id===transaction?.merchant_id)?.categories||[];

function merchantMappingView(item) {
  const assigned=item.categories||[];
  const choices=[...new Set([...categoryNames(),...assigned])];
  return `<article class="merchant-setting">
    <form data-settings="rename-merchant" class="formgrid form-inline-action">
      <input type="hidden" name="id" value="${esc(item.id)}">
      <label class="field">Merchant name<input name="name" required maxlength="80" value="${esc(item.name)}"></label>
      <button class="btn">Save name</button>
    </form>
    <details class="merchant-category-details" data-merchant-categories="${esc(item.id)}">
      <summary>${assigned.length===1?`Default category · ${esc(assigned[0])}`:`Merchant categories · ${assigned.length} selected`}</summary>
      <form data-settings="merchant-categories" class="ledger-spacing">
        <input type="hidden" name="id" value="${esc(item.id)}">
        <fieldset class="allocation-row">
          <legend>Categories for ${esc(item.name)}</legend>
          <p class="sub">Select one category to use it by default on new expenses.</p>
          <div class="merchant-category-options">
            ${choices.map(name=>`<label><input type="checkbox" name="category" value="${esc(name)}" ${assigned.includes(name)?"checked":""}> ${esc(name)}</label>`).join("")}
          </div>
        </fieldset>
        <button class="btn">Save categories</button>
      </form>
    </details>
  </article>`;
}

const personOptions = () => `<datalist id="ledgerPeople">${state.balances.map(({person})=>
  `<option value="${esc(person)}"></option>`).join("")}</datalist>`;

function cyclePreview(startDay,endDay,endMonth) {
  if(![startDay,endDay].every(day=>Number.isInteger(day)&&day>=1&&day<=31))return "Choose both days to preview the range.";
  if(endMonth===0&&endDay<startDay)return "In the same month, the end day must be on or after the start day.";
  const now=new Date();
  const start=cycleDay(now.getFullYear(),now.getMonth(),startDay);
  const end=cycleDay(now.getFullYear(),now.getMonth()+endMonth,endDay);
  const next=cycleDay(now.getFullYear(),now.getMonth()+1,startDay);
  const gap=cycleGap(end,next);
  return `Example ${cycleDateLabel(start)} to ${cycleDateLabel(end)}.${gap?` Excluded before the next cycle ${gap.label}.`:" No gap before the next cycle."}`;
}

function updateCyclePreview(form) {
  const fields=form.elements;
  form.querySelector("[data-cycle-preview]").textContent=cyclePreview(fields.startDay.valueAsNumber,fields.endDay.valueAsNumber,Number(fields.endMonth.value));
}

const transactionSummaryOpen=open=>open??(typeof window==="undefined"||!window.matchMedia("(max-width: 940px)").matches);

function eventTracker(rows) {
  const regular={name:"Regular expenses",total:0,count:0};
  const events=new Map([["regular",regular]]);
  for(const row of rows){
    const key=spendingGroup(row);
    if(row.status!=="approved"||!key)continue;
    const item=events.get(key)||{name:transactionEvent(row),total:0,count:0};
    item.total+=row.personal_amount;
    item.count++;
    events.set(key,item);
  }
  const named=[...events.entries()].filter(([key])=>key!=="regular").sort((a,b)=>a[1].name.localeCompare(b[1].name));
  const active=events.get(state.eventFilter);
  return `<details class="panel transaction-summary spending-groups" data-event-spending ${transactionSummaryOpen(state.eventSpendingOpen)?"open":""}>
    <summary id="transaction-events-summary"><strong>Event spending</strong><span class="sub">${active?`Showing ${esc(active.name)}`:`${named.length} ${named.length===1?"event":"events"}`}</span></summary>
    <p class="sub">Approved personal share after refunds</p>
    <ul class="transaction-event-list">${[...named,["regular",regular]].map(([key,item],index)=>`<li>
      <button class="btn" id="transaction-group-${index}" data-event-filter="${esc(key)}" aria-pressed="${state.eventFilter===key}" ${!item.count?"disabled":""}>${esc(item.name)}</button>
      <span class="numeric">${item.count} ${item.count===1?"entry":"entries"} · ${fmt(item.total)}</span>
    </li>`).join("")}</ul>
  </details>`;
}

const balanceActions={
  "owed-to-you":{label:"Someone owes me",button:"Add amount owed to me",history:"Amount owed to you added",sign:1,icon:"receivable"},
  "you-owe":{label:"I owe someone",button:"Add amount I owe",history:"Amount you owe added",sign:-1,icon:"wallet"},
  received:{label:"I received a repayment",button:"Record money received",history:"Repayment received",sign:-1,icon:"inflow"},
  paid:{label:"I sent a repayment",button:"Record payment sent",history:"Repayment sent",sign:1,icon:"outflow"},
};

function balanceActivityLabel(item){
  if(item.source==="split")return "Shared expense";
  if(item.source==="repayment")return balanceActions[item.amount<0?"received":"paid"].history;
  return balanceActions[item.action]?.history||"Manual balance change";
}

const balanceActivityDate=item=>item.date||localISO(new Date(item.created_at));

function balanceActivityAmount(value){
  return `<span class="balance-history-amount numeric" title="${value>0?"Increases what you’re owed":"Decreases what you’re owed"}">${value>0?"+":"−"}${fmt(Math.abs(value))}</span>`;
}

function balancePersonHistory(person,activity,available){
  if(!activity?.length)return "";
  const rows=activity.map(item=>({item,date:balanceActivityDate(item)}))
    .sort((a,b)=>b.date.localeCompare(a.date)||(b.item.created_at||0)-(a.item.created_at||0));
  const key=person.toLowerCase();
  const count=`${rows.length} ${rows.length===1?"entry":"entries"}`;
  return `<div class="balance-history-card">
    <details class="balance-history" data-balance-history="${esc(key)}" ${state.openBalanceHistories?.has(key)?"open":""}>
      <summary><span>Balance history · ${count}</span><span class="balance-history-control" aria-hidden="true"><span class="balance-history-show">Show all</span><span class="balance-history-hide">Show less</span></span></summary>
      <ul class="ledger-list">${rows.map(({item,date})=>{
      const context=[nice(date),item.account,item.category].filter(Boolean).map(esc).join(" · ");
      return `<li><div><strong>${balanceActivityLabel(item)}</strong>
        ${item.description?`<div class="balance-history-description">${esc(item.description)}</div>`:""}
        <p class="sub">${context}</p>${item.note?`<p class="sub">${esc(item.note)}</p>`:""}
        ${item.source!=="manual"&&available.has(item.id)?`<button class="btn quiet" data-edit="${esc(item.id)}">Open transaction</button>`:""}
      </div>${balanceActivityAmount(item.amount)}</li>`;
      }).join("")}</ul>
    </details>
    <ul class="balance-history-preview" aria-label="Recent balance history">${rows.slice(0,2).map(({item,date})=>{
      const title=[item.note||item.description||balanceActivityLabel(item),nice(date)].join(" · ");
      return `<li><span title="${esc(title)}">${esc(title)}</span>${balanceActivityAmount(item.amount)}</li>`;
    }).join("")}</ul>
  </div>`;
}

function balanceGroup({title,items,action,empty},available){
  const total=items.reduce((sum,item)=>sum+Math.abs(item.amount),0);
  const type=action==="received"?"receivable":action==="paid"?"payable":"settled";
  const icon=action==="received"?"inflow":action==="paid"?"outflow":"check";
  return `<section class="panel balance-group balance-group-${type}">
    <div class="sectionhead"><h2><span class="balance-group-icon">${ledgerIcon(icon)}</span>${title}</h2>${action?`<strong class="numeric">${fmt(total)}</strong>`:""}</div>
    ${items.length?items.map(item=>`<article class="balance-person">
      <div class="balance-person-head">
        <span class="avatar balance-person-avatar" aria-hidden="true">${esc(Array.from(item.person.trim())[0]?.toUpperCase()||"·")}</span>
        <div class="balance-person-name"><h3>${esc(item.person)}</h3><p class="sub">${item.amount>0?"Owes you":item.amount<0?"You owe":"Balance settled"}${item.amount?` <strong class="numeric">${fmt(Math.abs(item.amount))}</strong>`:""}</p></div>
        ${action?`<button class="btn" data-balance-action="${action}" data-balance-person="${esc(item.person)}" aria-label="${balanceActions[action].button} ${action==="received"?"from":"to"} ${esc(item.person)}">${balanceActions[action].button}</button>`:""}
      </div>
      ${balancePersonHistory(item.person,item.activity,available)}
    </article>`).join(""):`<p class="sub">${empty}</p>`}
  </section>`;
}

function balancesView() {
  const {balances}=state;
  const available=new Set(state.rows.map(row=>row.id));
  const received={title:"Owed to you",items:balances.filter(item=>item.amount>0),action:"received",empty:"Nobody owes you money."};
  const payable={title:"You owe",items:balances.filter(item=>item.amount<0),action:"paid",empty:"You have no outstanding payments."};
  const settled=balances.filter(item=>item.amount===0);
  const net=balances.reduce((sum,item)=>sum+item.amount,0);
  const active=received.items.length+payable.items.length;
  const position=net?`${net>0?"+":"−"}${fmt(Math.abs(net))} ${net>0?"receivable":"payable"}`:`${fmt(0)} ${active?"net balance":"outstanding"}`;
  return `<div class="twocol balances-layout">
    <div class="balance-groups">
      <section class="net-balance" aria-label="Net outstanding position">
        <div><h2>Net outstanding position</h2><p class="numeric">${position}</p></div>
        <span>${active} active ${active===1?"person":"people"}</span>
      </section>
      ${balanceGroup(received,available)}
      ${balanceGroup(payable,available)}
      ${settled.length?balanceGroup({title:"Settled",items:settled},available):""}
    </div>
    <section class="panel balance-entry" id="balance-entry">
      <h2>Record a balance or repayment</h2>
      <form data-balance-form>
        <label class="field">What are you recording?${iconSelect('name="action"',
          Object.entries(balanceActions).map(([key,item])=>iconOption(key,item.label,item.icon)).join(""))}</label>
        <div class="formgrid">
          <label class="field">Person<input name="person" maxlength="80" list="ledgerPeople" placeholder="Name" required></label>
          <label class="field">Amount (₹)<input name="amount" inputmode="decimal" placeholder="0.00" required></label>
        </div>
        <label class="field">Remarks (optional)<textarea name="note" maxlength="500" placeholder="Trip, dinner split, or note"></textarea></label>
        <button class="btn primary ledger-spacing" data-submit-balance>${balanceActions["owed-to-you"].button}</button>
      </form>
      <p class="sub balance-entry-hint">If a repayment is already in your statement, open it in Review or Transactions and link it to the person.</p>
    </section>
    </div>${personOptions()}`;
}

function shareFields({person="",amount=null}={}) {
  return `<div class="share-fields">
    <label class="field">Who owes you<input data-person maxlength="80" list="ledgerPeople" value="${esc(person)}"></label>
    <label class="field">They owe (₹)<input data-owed inputmode="decimal" value="${moneyInput(amount)}"></label>
    <button type="button" class="btn" data-remove-share>Remove person</button>
  </div>`;
}

function allocationFields({category="Uncategorized",amount=null,shares=[],automatic=false}={}) {
  return `<fieldset class="allocation-row" data-allocation><legend>Category allocation</legend>
    <div class="allocation-fields">
      <label class="field">Category${iconSelect("data-category",categoryOptions(category,configuredCategories(state.edit)))}</label>
      <label class="field" data-allocation-amount-label>Category amount (₹)<input data-allocation-amount ${automatic?"data-auto-allocate":""} inputmode="decimal" value="${moneyInput(amount)}"></label>
      <button type="button" class="btn" data-remove-allocation>Remove category</button>
    </div>
    <div data-category-splits>
      <div data-share-list>${shares.map(shareFields).join("")}</div>
      <button type="button" class="btn" data-add-share>Add person to this category</button>
      <p class="sub" data-personal-preview></p>
    </div>
  </fieldset>`;
}

function editedTransactionAmount(form,transaction){
  const field=form.elements.statementAmount;
  if(!field)return transaction.amount;
  const corrected=amount(field.value);
  return Number.isSafeInteger(corrected)&&corrected>0?Math.sign(transaction.amount)*corrected:null;
}

function divideRemainder(total,fixed,count){
  const remaining=Math.max(0,total-fixed);
  const portion=Math.floor(remaining/count);
  return Array.from({length:count},(_,index)=>portion+(index<remaining%count?1:0));
}

function fillAutomaticAllocations(rows,total){
  const inputs=rows.map(row=>row.querySelector("[data-allocation-amount]"));
  const automatic=inputs.slice(1).filter(input=>input.hasAttribute("data-auto-allocate"));
  if(!automatic.length||total===null)return;
  const fixed=inputs.filter(input=>!automatic.includes(input)).reduce((sum,input)=>sum+Math.max(0,amount(input.value)||0),0);
  divideRemainder(Math.abs(total),fixed,automatic.length).forEach((value,index)=>{
    automatic[index].value=moneyInput(value);
  });
}

function updateEditForm(form) {
  const expense = form.elements.kind.value==="expense" && state.edit.amount>0;
  const categorized = ["expense","refund","investment"].includes(form.elements.kind.value);
  const multi = categorized && form.elements.multi.checked;
  const split = expense && form.elements.split.checked;
  const rows = [...form.querySelectorAll("[data-allocation]")];
  const statementAmount=editedTransactionAmount(form,state.edit);
  if(multi)fillAutomaticAllocations(rows,statementAmount);
  form.querySelector("[data-multi-toggle]").hidden = !categorized;
  form.querySelector("[data-auto-allocation-hint]").hidden = !multi;
  form.querySelector("[data-split-toggle]").hidden = !expense;
  form.querySelector("[data-add-allocation]").hidden = !multi;
  form.querySelector("[data-single-category]").hidden = categorized;
  form.querySelector("[data-allocations]").hidden = !categorized;
  const settlement = ["transfer","reimbursement"].includes(form.elements.kind.value);
  form.querySelector("[data-settlement]").hidden = !settlement;
  const purchaseId=form.elements.linkedTransaction?.value;
  const purchase=purchaseId?state.rows.find(row=>row.id===purchaseId):null;
  const linkedEvent=purchase?transactionEvent(purchase):purchaseId===state.edit.linked_transaction_id?state.edit.linked_event:"";
  form.querySelector("#entry-event-help").textContent=linkedEvent
    ?`This refund follows ${linkedEvent} unless you enter another event.`
    :"Approved expenses and refunds with no event count as Regular expenses.";
  const legacy = form.querySelector("[data-legacy]");
  if(legacy) legacy.hidden = !expense || multi || split;
  let assigned = 0;
  for (const [index,row] of rows.entries()){
    row.hidden = !multi && index>0;
    row.querySelector("[data-allocation-amount-label]").hidden = !multi;
    row.querySelector("[data-remove-allocation]").hidden = !multi||rows.length<2;
    row.querySelector("[data-category-splits]").hidden = !split;
    if(row.hidden || !categorized) continue;
    const value = multi ? amount(row.querySelector("[data-allocation-amount]").value) : statementAmount===null?null:Math.abs(statementAmount);
    const owed = [...row.querySelectorAll("[data-owed]")].reduce((sum,input)=>sum+(amount(input.value)||0),0);
    row.querySelector("[data-personal-preview]").textContent = value==null?"":`Your share ${fmt(value-owed)}`;
    assigned += value||0;
  }
  form.querySelector("[data-allocation-total]").textContent = multi ? `${fmt(assigned)} allocated of ${fmt(Math.abs(statementAmount??state.edit.amount))}` : "";
}

function merchantRanks(rows) {
  const merchants=new Map();
  const others={name:"Others",count:0,total:0};
  for(const row of rows){
    if(row.status!=="approved"||row.amount<=0)continue;
    const named=row.merchant&&!row.merchant_is_placeholder;
    const key=named?row.merchant.toLowerCase():null;
    const item=key?(merchants.get(key)||{name:row.merchant,count:0,total:0}):others;
    item.count++;
    item.total+=row.amount;
    if(key)merchants.set(key,item);
  }
  return {named:[...merchants.values()].sort((a,b)=>b.count-a.count||b.total-a.total||a.name.localeCompare(b.name)),others};
}

function merchantSummary(rows) {
  const {named,others}=merchantRanks(rows);
  const top=named.slice(0,5);
  if(others.count)top.push(others);
  return `<details class="panel transaction-summary" data-top-merchants ${transactionSummaryOpen(state.topMerchantsOpen)?"open":""}>
    <summary id="transaction-merchants-summary"><strong>Top merchants</strong><span class="sub">By debits</span></summary>
    ${top.length?`<ul class="ledger-list transaction-merchant-list">${top.map(item=>`<li>
      <div><strong>${esc(item.name)}</strong><p class="sub">${item.count} ${item.count===1?"debit":"debits"}</p></div>
      <span class="numeric">${fmt(item.total)}</span></li>`).join("")}</ul>`:
      '<p class="sub">Approved debits will appear here.</p>'}</details>`;
}

function transactionsView(period,visible,scope){
  return `<section class="transactions-page" aria-label="Approved transactions">
    <div class="panel transaction-toolbar">
      <div class="ledger-search-box transaction-search-box">${ledgerIcon("search")}
        <input type="search" id="transaction-search" aria-label="Search approved transactions" value="${esc(state.search||"")}" placeholder="Merchant, account, category, or reference">
      </div>
      <div class="filters" role="group" aria-label="Filter by transaction type">${Object.keys(transactionFilters).map(label=>`<button data-filter="${label}" aria-pressed="${state.filter===label}" class="${state.filter===label?"selected":""}">${label}</button>`).join("")}</div>
      <button class="btn" id="transaction-cycle-scope" data-cycle-scope>${ledgerIcon("calendar")} ${state.allDates?"Filter by cycle":"Show all dates"}</button>
      ${state.allDates?"":`<div class="transaction-cycle">${cycleControls(period)}</div>`}
    </div>
    ${state.justApproved?`<div class="notice"><button class="btn" data-edit="${esc(state.justApproved)}">Open the transaction you just approved</button></div>`:""}
    <div class="transaction-layout">
      <section class="panel transactions-list">
        <div class="sectionhead"><h2>${visible.length} approved ${visible.length===1?"entry":"entries"}</h2><span>${state.allDates?"All dates":esc(period.label)}</span></div>
        ${state.eventFilter?'<button class="btn quiet transaction-clear-event" id="transaction-clear-event" data-event-filter="">Clear spending filter</button>':""}
        ${visible.length?rowView(visible):state.rows.some(row=>row.status==="approved")?`<div class="empty"><h3>No transactions match these filters</h3><button class="btn" data-clear-transaction-filters>Clear filters</button></div>`:rowView([])}
      </section>
      <aside class="transaction-summaries" aria-label="Spending summaries">
        ${merchantSummary(scope)}
        ${eventTracker(scope)}
      </aside>
    </div>
  </section>`;
}

function editPayload(form, t, status) {
  const fields = form.elements;
  const kind = fields.kind.value;
  const statementAmount=editedTransactionAmount(form,t);
  if(statementAmount===null)throw Error("Enter a valid statement amount greater than zero.");
  const payload = {id:t.id,kind,status,merchant:fields.merchant.value,note:fields.note.value,personalAmount:0,
    category:fields.category.value,allocations:null,settlementPerson:"",eventName:fields.eventName.value,
    recurringBillId:fields.recurringBill.value,linkedTransactionId:kind==="refund"?fields.linkedTransaction?.value||"":""};
  if(statementAmount!==t.amount)payload.amount=statementAmount;
  if (["transfer","reimbursement"].includes(kind)) payload.settlementPerson = fields.settlement.value;
  if (!["expense","refund","investment"].includes(kind)) return payload;
  const multi = fields.multi.checked;
  const split = kind==="expense" && t.amount>0 && fields.split.checked;
  const rows = [...form.querySelectorAll("[data-allocation]")];
  payload.category = rows[0].querySelector("[data-category]").value;
  if (!multi && !split && fields.legacy && kind==="expense") {
    payload.personalAmount = amount(fields.legacy.value);
    return payload;
  }
  if (multi && rows.length<2) throw Error("Add at least two categories or turn off category-wise amounts.");
  payload.allocations = (multi?rows:rows.slice(0,1)).map(row=>({
    category:row.querySelector("[data-category]").value,
    amount:multi?amount(row.querySelector("[data-allocation-amount]").value):Math.abs(statementAmount),
    shares:split?[...row.querySelectorAll(".share-fields")].map(share=>({
      person:share.querySelector("[data-person]").value,
      amount:amount(share.querySelector("[data-owed]").value),
    })):[],
  }));
  if (split && !payload.allocations.some(item=>item.shares.length)) throw Error("Add at least one person to a category.");
  return payload;
}

function renderEdit() {
  if(document.querySelector(".transaction-dialog[open]")) return;
  const t = state.edit;
  const entries = t.allocations || [{category:t.category,amount:Math.abs(t.amount),shares:[]}];
  const legacy = t.kind==="expense" && t.amount>0 && !t.allocations && t.personal_amount<t.amount;
  const payment=state.settings.find(item=>item.kind==="payment"&&item.name.toLowerCase()===t.account.toLowerCase());
  const eventNames=[...new Set(state.rows.map(transactionEvent).filter(Boolean))].sort();
  const refunds=state.rows.filter(row=>row.linked_transaction_id===t.id);
  const dialog = document.createElement("dialog");
  dialog.className = "modal ledger-dialog transaction-dialog";
  dialog.setAttribute("aria-labelledby","ledger-edit-title");
  dialog.innerHTML = `<header class="dialog-heading">
    <div class="dialog-context"><span>${t.status==="review"?"Review transaction":"Transaction details"}</span><span class="dialog-token">${t.amount<0?"Credit":"Debit"}</span></div>
    <h2 id="ledger-edit-title">${fmt(Math.abs(t.amount))}</h2>
    <p>${nice(t.date)} · ${esc(t.account)}${payment?` · ${esc(paymentLabel(payment))}`:""}</p>
    </header>
    ${ocrConfidenceReason(t.confidence)?`<p class="notice warn">${ocrConfidenceFlag(t.confidence)} ${esc(ocrConfidenceReason(t.confidence))}</p>`:""}
    <details class="statement-detail"><summary>Original statement entry</summary>
    <div class="raw"><strong>${esc(t.description)}</strong><br>Source ${esc(t.source)}, row ${t.source_row}
    ${t.debit_id?`<br>Debit ID <code>${esc(t.debit_id)}</code>`:""}
    ${t.bill_id?`<br>Bill ID <code>${esc(t.bill_id)}</code>`:""}
    ${Number.isInteger(t.merchant_match_score)?`<br>Merchant match score ${t.merchant_match_score}%`:""}
    ${t.reference?`<br>Reference ${esc(t.reference)}`:""}${t.balance!==null?`<br>Closing balance ${fmt(t.balance)}`:""}
    ${refunds.length?`<br>Linked refunds ${refunds.map(row=>`${fmt(-row.amount)} on ${nice(row.date)}`).join(" · ")}`:""}</div></details>
    <form data-edit-form>
      <div class="formgrid">
        ${t.confidence?.startsWith("ocr")?`<label class="field">Statement amount (₹)<input name="statementAmount" inputmode="decimal" required value="${(Math.abs(t.amount)/100).toFixed(2)}"></label>`:""}
        <label class="field">Transaction kind${iconSelect('name="kind"',kinds.map(kind=>{
          const icons={expense:"outflow",income:"inflow",transfer:"balances",refund:"restore",
            reward:"reward",investment:"investments",reimbursement:"receivable"};
          return iconOption(kind,kind[0].toUpperCase()+kind.slice(1),icons[kind],kind===t.kind);
        }).join(""))}</label>
        <label class="field">Merchant tag<input name="merchant" maxlength="80" list="merchantTags"
          value="${esc(t.merchant??(t.confidence?.startsWith("ocr")?merchantFromOcr(t.description,t.amount,t.kind):""))}"></label>
        <label class="field">Recurring bill (optional)${iconSelect('name="recurringBill"',
          iconOption("","None","")+state.recurringBills.map(item=>
            iconOption(item.id,item.name,"repeat",item.id===t.recurring_bill_id)).join(""))}</label>
        ${t.amount<0?`<label class="field" data-refund-link>Refund for (optional)${iconSelect('name="linkedTransaction"',
          iconOption("","No linked purchase","")+state.rows.filter(row=>row.amount>0&&(row.status==="approved"||row.id===t.linked_transaction_id)).map(row=>
            iconOption(row.id,`${nice(row.date)} · ${fmt(row.amount)} · ${row.description}`,"transactions",row.id===t.linked_transaction_id)).join(""))}</label>`:""}
        <label class="field" data-single-category>Category${iconSelect('name="category"',categoryOptions(t.category))}</label>
        <label class="field" data-settlement>${t.amount<0?"Repayment received from":"Repayment sent to"}<input name="settlement" maxlength="80" list="ledgerPeople" value="${esc(t.settlement_person)}"></label>
      </div>
      <div class="entry-event">
        <label class="field">Event (optional)<input name="eventName" maxlength="80" list="eventNames" value="${esc(t.event_name)}"
          aria-describedby="entry-event-help" placeholder="e.g. Wedding Shopping"></label>
        <p class="sub" id="entry-event-help"></p>
      </div>
      <label class="toggle" data-multi-toggle><input type="checkbox" name="multi" ${entries.length>1?"checked":""}> Use category-wise amounts</label>
      <p class="sub" data-auto-allocation-hint hidden>Enter the first category’s amount. New categories share the remainder equally until you edit their amounts.</p>
      <label class="toggle" data-split-toggle><input type="checkbox" name="split" ${entries.some(item=>item.shares.length)?"checked":""}> Split this transaction with others</label>
      ${legacy?`<label class="field" data-legacy>Your previously saved share (₹)<input name="legacy" inputmode="decimal" value="${moneyInput(t.personal_amount)}"></label>`:""}
      <div data-allocations>${entries.map(allocationFields).join("")}</div>
      <button type="button" class="btn" data-add-allocation>Add category</button>
      <p class="sub" data-allocation-total aria-live="polite"></p>
      <label class="field ledger-spacing">Remarks<textarea name="note" maxlength="500">${esc(t.note)}</textarea></label>
      <p class="warning" role="alert" data-edit-error></p>
      <div class="modalfooter">
        <button type="button" class="btn danger" data-discard>Move to Trash</button>
        <button type="button" class="btn" data-close-edit>Cancel</button>
        <button class="btn primary" data-status="approved">${t.status==="review"?"Approve transaction":"Save changes"}</button>
        <button class="btn" data-status="review">${t.status==="review"?"Save for later":"Return to review"}</button>
      </div>
    </form>${personOptions()}<datalist id="eventNames">${eventNames.map(name=>`<option value="${esc(name)}"></option>`).join("")}</datalist>
    <datalist id="merchantTags">${[...new Set(state.rows.map(row=>row.merchant).filter(Boolean))].sort()
      .map(name=>`<option value="${esc(name)}"></option>`).join("")}</datalist>`;
  dialog.addEventListener("cancel",event=>{
    if(dialog.querySelector("form").dataset.saving)event.preventDefault();
    else if(state.edit===t)state.edit=null;
  });
  dialog.addEventListener("close",()=>{if(state.edit===t)state.edit=null;dialog.remove();});
  document.body.append(dialog);
  updateEditForm(dialog.querySelector("form"));
  dialog.showModal();
}

async function ledgerRequest(url, method, payload) {
  const response = await fetch(url,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const result = await response.json();
  if(!response.ok) throw Object.assign(Error(result.error),{merge:result.merge});
  return result;
}

const trashReasonOptions=["Duplicate entry","OCR or import error","Wrong account","Non-transaction row","Other"];

function confirmLedgerAction({title,message,action,irreversible=false,danger=false,reasons}) {
  const dialog=document.createElement("dialog");
  dialog.className="modal ledger-dialog confirmation-dialog";
  dialog.setAttribute("aria-labelledby","ledger-confirm-title");
  dialog.setAttribute("aria-describedby","ledger-confirm-message");
  dialog.innerHTML=`<div class="confirmation-symbol ${danger?"destructive":""}" aria-hidden="true">${ledgerIcon(danger?"warning":"balances")}</div>
    <h2 id="ledger-confirm-title">${esc(title)}</h2>
    <p id="ledger-confirm-message">${esc(message)}${irreversible?" <strong>This cannot be undone.</strong>":""}</p>
    <form method="dialog">
      ${reasons?`<label class="field ledger-spacing">Reason${iconSelect('name="reason" required',
        iconOption("","Choose a reason","tag")+reasons.map(reason=>iconOption(reason,reason,"")).join(""))}</label>`:""}
      <div class="modalfooter">
        <button class="btn" value="cancel" formnovalidate autofocus>Cancel</button>
        <button class="btn ${danger?"confirm-danger":"primary"}" value="confirm">${esc(action)}</button>
      </div>
    </form>`;
  return new Promise(resolve=>{
    dialog.addEventListener("close",()=>{
      const confirmed=dialog.returnValue==="confirm"&&(reasons?dialog.querySelector("[name=reason]").value:true);
      dialog.remove();
      resolve(confirmed);
    },{once:true});
    document.body.append(dialog);
    dialog.showModal();
  });
}

const confirmMerchantMerge=({sourceName,targetName})=>confirmLedgerAction({
  title:"Merge merchants?",message:`“${sourceName}” will be merged into “${targetName}”. Their transactions and future matches will share one name.`,
  action:"Merge merchants",irreversible:true,danger:true,
});

function confirmMoveToTrash(count){
  return confirmLedgerAction({
    title:count===1?"Move this entry to Trash?":`Move ${count} entries to Trash?`,
    message:"Trashed entries are excluded from the ledger. You can restore them from Trash.",
    action:"Move to Trash",danger:true,reasons:trashReasonOptions,
  });
}

function visibleTrash(){
  const {search,account,reason,direction}=state.trashFilters;
  const query=search.trim().toLowerCase();
  return state.trash.filter(item=>
    (!query||[item.description,item.account,item.date,nice(item.date),item.trash_reason].some(value=>value?.toLowerCase().includes(query)))&&
    (!account||item.account===account)&&(!reason||(item.trash_reason||"No reason recorded")===reason)&&
    (!direction||(item.amount<0?"Credit":"Debit")===direction));
}

const trashPageSize=6;
const lastTrashPage=count=>Math.max(0,Math.ceil(count/trashPageSize)-1);

function trashView(){
  if(!state.trash.length)return '<section class="panel empty"><h2>Trash is empty</h2><p>Entries you move to Trash will appear here.</p></section>';
  const rows=visibleTrash(),{search,account,reason,direction}=state.trashFilters;
  const accounts=[...new Set([account,...state.trash.map(item=>item.account)])].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  const selected=rows.filter(item=>state.trashSelection.has(item.id)).length;
  const lastPage=lastTrashPage(rows.length);
  const page=Math.min(state.trashPage||0,lastPage);
  const start=page*trashPageSize;
  const visible=rows.slice(start,start+trashPageSize);
  const disabled=state.trashBusy?"disabled":"";
  const filter=(key,label,options)=>`<label class="field">${label}${iconSelect(
    `id="trash-${key}" data-trash-filter="${key}" ${disabled}`,options)}</label>`;
  return `<section class="panel trash-panel" aria-label="Trashed entries">
    <div class="trash-filters" role="group" aria-label="Trash filters">
      <label class="field">Search<span class="ledger-search-box">${ledgerIcon("search")}<input type="search" id="trash-search" value="${esc(search)}" placeholder="Description or date" ${disabled}></span></label>
      ${filter("account","Account",accountFilterOptions(state.trash,accounts,account))}
      ${filter("direction","Direction",iconOption("","All","balances",!direction)+
        iconOption("Debit","Debit","outflow",direction==="Debit")+iconOption("Credit","Credit","inflow",direction==="Credit"))}
      ${filter("reason","Trash reason",iconOption("","All reasons","tag",!reason)+
        [...trashReasonOptions,"No reason recorded"].map(option=>iconOption(option,option,"",option===reason)).join(""))}
      <button class="btn" id="trash-clear-filters" aria-label="Reset Trash filters" ${state.trashBusy||!(search||account||direction||reason)?"disabled":""}>Reset</button>
    </div>
    <div class="trash-toolbar" role="group" aria-label="Trash selection">
      <button class="btn" id="trash-select-all" ${state.trashBusy||!rows.length||selected===rows.length?"disabled":""}>Select all${rows.length!==state.trash.length?" results":""}</button>
      <button class="btn" id="trash-clear-selection" ${state.trashBusy||!selected?"disabled":""}>Clear selection</button>
      <span class="sub" role="status">${selected} selected</span>
      <div class="trash-actions trash-bulk-actions">
        <button class="btn primary" data-restore-selected ${state.trashBusy||!selected?"disabled":""}>${ledgerIcon("restore")} Restore selected</button>
        <button class="btn reset-danger" data-purge-selected ${state.trashBusy||!selected?"disabled":""}>${ledgerIcon("trash")} Delete selected</button>
      </div>
    </div>
    ${rows.length?`<ul class="ledger-list trash-list">${visible.map(item=>`<li class="trash-item">
      <input type="checkbox" id="trash-entry-${esc(item.id)}" data-select-trash="${esc(item.id)}" aria-label="Select ${esc(item.description)}, ${nice(item.date)}, ${esc(item.account)}" ${state.trashSelection.has(item.id)?"checked":""} ${disabled}>
      <div class="trash-details"><strong title="${esc(item.description)}">${esc(item.description)}</strong>
        <small>${nice(item.date)} · ${esc(item.account)} · ${esc(item.trash_reason||"No reason recorded")}${item.trashed_at?` · Moved ${nice(localISO(new Date(item.trashed_at)))}`:""}</small>
      </div>
      <div class="trash-amount"><strong class="numeric ${item.amount<0?"positive":""}">${item.amount<0?"+":"−"}${fmt(Math.abs(item.amount))}</strong><small>${item.amount<0?"Credit":"Debit"}</small></div>
      <div class="trash-actions">
        <button class="btn" data-restore-entry="${esc(item.id)}" ${disabled}>Restore</button>
        <button class="btn reset-danger" data-purge-entry="${esc(item.id)}" ${disabled}>Delete permanently</button>
      </div>
    </li>`).join("")}</ul>`:'<div class="empty"><h3>No entries match these filters</h3><p>Clear or change your filters to see more entries.</p></div>'}
    <footer class="trash-pagination">
      <span class="sub" aria-live="polite">${rows.length?`Showing ${start+1}–${start+visible.length} of ${rows.length} ${rows.length===1?"trashed entry":"trashed entries"}`:"0 matching entries"}</span>
      <div><button class="btn" id="trash-previous" data-trash-page="-1" ${state.trashBusy||!page?"disabled":""}>Previous</button>
        <button class="btn" id="trash-next" data-trash-page="1" ${state.trashBusy||page===lastPage?"disabled":""}>Next</button></div>
    </footer>
  </section>`;
}

function duplicateMerchant({id,name}) {
  const canonical=value=>value.trim().replace(/[A-Z]/g,letter=>letter.toLowerCase());
  const source=state.merchants.find(item=>item.id===id);
  const target=state.merchants.find(item=>item.id!==id&&canonical(item.name)===canonical(name));
  return source&&target?{sourceName:source.name,targetName:target.name,targetId:target.id}:null;
}

async function saveMerchantName(payload) {
  let merge=duplicateMerchant(payload);
  try {
    if(!merge)return await ledgerRequest("/api/settings","POST",payload);
  } catch(error) {
    if(!error.merge)throw error;
    merge=error.merge;
  }
  if(!await confirmMerchantMerge(merge))return null;
  return await ledgerRequest("/api/settings","POST",{
    ...payload,mergeInto:merge.targetId,sourceName:merge.sourceName,confirmation:"MERGE",
  });
}

function bindLedgerControls() {
  document.body.addEventListener("change",event=>{
    const field=event.target;
    const form=field.form;
    if(field.name==="action"&&form?.matches("[data-balance-form]")){
      form.querySelector("[data-submit-balance]").textContent=balanceActions[field.value].button;
      return;
    }
    if(field.name!=="name"||form?.dataset.settings!=="rename-merchant"||form.dataset.saving)return;
    if(duplicateMerchant({id:form.elements.id.value,name:field.value})){
      form.requestSubmit();
    }
  });
  document.body.addEventListener("submit",async event=>{
    const form = event.target;
    if(!form.matches("[data-edit-form],[data-settings],[data-balance-form],[data-account-adjustment],[data-reset-ledger]"))return;
    event.preventDefault();
    if(form.dataset.saving)return;
    const submit = event.submitter || form.querySelector("button[type=submit], button:not([type])");
    form.dataset.saving = "true";
    if(submit)submit.disabled=true;
    try {
      if(form.matches("[data-reset-ledger]")){
        if(state.busy||state.reading||state.bulkBusy||state.manualSaving)throw Error("Wait for the current operation to finish.");
        const confirmation=form.elements.confirmation.value;
        if(confirmation!=="RESET")throw Error("Type RESET to confirm deletion.");
        if(!await confirmLedgerAction({title:"Permanently reset this ledger?",
          message:"All transactions, Trash entries, balance history, and settings will be erased from this device.",
          action:"Erase ledger data",danger:true,irreversible:true}))return;
        await ledgerRequest("/api/reset","POST",{confirmation});
        resetImport();
        state.selected.clear();
        state.openBalanceHistories?.clear();
        state.settingsSelection={};
        state.settingsMerchantSearch="";
        Object.assign(state,{account:"",accountType:"",offset:0,eventFilter:"",filter:"All",allDates:true,justApproved:null,manualDraft:{},manualError:""});
        await refresh();
        notify("Ledger data cleared");
        return;
      }else if(form.matches("[data-edit-form]")){
        const transaction=state.edit;
        const status=submit?.dataset.status||transaction.status;
        const fromReview=state.page==="review";
        const remaining=fromReview?remainingReviewOrder(transaction.id):[];
        await ledgerRequest("/api/transactions","PATCH",editPayload(form,transaction,status));
        const dialog=form.closest("dialog");
        dialog.close();
        dialog.remove();
        state.edit=null;
        if(fromReview){
          await refresh(remaining);
          notify(status==="approved"?"Transaction approved":"Saved for later");
          return;
        }
        if (status==="approved" && transaction.status==="review") {
          state.page="transactions";
          state.filter="All";
          state.eventFilter="";
          state.allDates=true;
          state.justApproved=transaction.id;
        } else if(status==="review" && state.justApproved===transaction.id) state.justApproved=null;
      }else if(form.dataset.settings){
        const fields=form.elements;
        const kind=form.dataset.settings;
        if(kind==="rename-merchant"){
          const result=await saveMerchantName({kind,id:fields.id.value,name:fields.name.value.trim()});
          if(result){
            await refresh();
            notify(result.merged?"Merchants merged":"Merchant renamed");
          }else{
            fields.name.focus();
          }
          return;
        }
        if(kind==="merchant-categories"){
          const id=fields.id.value;
          const selected=[...form.querySelectorAll('input[name="category"]:checked')].map(input=>input.value);
          await ledgerRequest("/api/settings","POST",{kind,id,categories:selected});
          await refresh();
          const details=[...document.querySelectorAll("[data-merchant-categories]")].find(item=>item.dataset.merchantCategories===id);
          if(details)details.open=true;
          notify("Merchant categories saved");
          return;
        }
        const balance=fields.balance?.value.trim()?amount(fields.balance.value):null;
        if(fields.balance?.value.trim()&&!Number.isSafeInteger(balance))throw Error("Enter a valid opening balance.");
        const name=fields.name.value.trim();
        const originalName=fields.originalName?.value;
        const renamed=kind==="update-payment"&&originalName!==name;
        if(renamed&&((state.account===originalName&&(state.busy||state.reading))||
          (state.manualSaving&&state.manualDraft?.account===originalName)))throw Error("Wait for this account’s import or entry to finish.");
        await ledgerRequest("/api/settings","POST",{kind,id:fields.id?.value||undefined,name,originalName,accountType:fields.accountType?.value,
          bankKind:fields.bankKind?.value,color:fields.color?.value,marker:fields.marker?.value,icon:fields.icon?.value,
          matchText:fields.matchText?.value,account:fields.account?.value,
          active:fields.active?Number(fields.active.value):undefined,
          startDay:fields.startDay?.valueAsNumber,endDay:fields.endDay?.valueAsNumber,
          endMonth:fields.endMonth?Number(fields.endMonth.value):undefined,date:fields.date?.value||null,balance});
        if(renamed){
          if(state.account===originalName)state.account=name;
          for(const row of state.pending)if(row.account===originalName)row.account=name;
          if(state.manualDraft?.account===originalName)state.manualDraft.account=name;
          if(state.reviewAccount===originalName)state.reviewAccount=name;
          if(state.trashFilters.account===originalName)state.trashFilters.account=name;
        }
        const selection=state.settingsSelection??={};
        if(["payment","update-payment"].includes(kind))selection.accounts=name;
        if(["category","category-details"].includes(kind))selection.categories=name;
        if(kind==="cycle")selection.cycles=name;
        if(kind==="cycle"||kind==="active-cycle")state.offset=0;
      }else if(form.matches("[data-account-adjustment]")){
        const fields=form.elements;
        const actual=amount(fields.actual.value);
        if(!Number.isSafeInteger(actual))throw Error("Enter the actual balance.");
        const expected=Number(fields.expected.value);
        const delta=actual-expected;
        if(delta&&!await confirmLedgerAction({
          title:"Adjust the balance?",message:`Record a ${fmt(Math.abs(delta))} adjustment for ${fields.name.value}.`,
          action:"Record adjustment",
        }))return;
        const result=await ledgerRequest("/api/account-adjustments","POST",{name:fields.name.value,date:state.asOf,actual,expected});
        await refresh();
        document.querySelector(".settings-adjustment")?.setAttribute("open","");
        notify(result.adjusted?"Balance adjustment recorded":"The balances already match");
        return;
      }else{
        const fields=form.elements;
        const value=amount(fields.amount.value);
        const action=fields.action.value;
        if(!Number.isSafeInteger(value)||value<=0)throw Error("Enter a positive amount.");
        form.dataset.entryId ||= crypto.randomUUID();
        await ledgerRequest("/api/balances","POST",{id:form.dataset.entryId,person:fields.person.value,amount:value*balanceActions[action].sign,action,note:fields.note.value});
      }
      await refresh();
      notify("Saved");
    }catch(error){
      const message = form.querySelector("[data-edit-error]");
      if(message) message.textContent=error.message;
      else notify(error.message);
    }finally{
      delete form.dataset.saving;
      if(submit)submit.disabled=false;
    }
  });

  document.body.addEventListener("input",event=>{
    if(event.target.name==="accountType"){
      const field=event.target.form?.querySelector("[data-bank-kind]");
      if(field)field.hidden=event.target.value!=="bank";
      const color=event.target.form?.elements.color;
      if(color&&!color.dataset.chosen){
        color.value=accountDefaultColor(event.target.value);
        updateSettingsPalette(color);
        delete color.dataset.chosen;
      }
    }
    if(event.target.name==="color"){
      event.target.dataset.chosen="true";
      updateSettingsPalette(event.target);
    }
    const cycleForm=event.target.closest('form[data-settings="cycle"]');
    if(cycleForm)updateCyclePreview(cycleForm);
    const form=event.target.closest("[data-edit-form]");
    if(form){
      if(event.target.matches("[data-allocation-amount]"))event.target.removeAttribute("data-auto-allocate");
      if(event.target.name==="multi"&&event.target.checked&&form.querySelectorAll("[data-allocation]").length===1){
        form.querySelector("[data-allocations]").insertAdjacentHTML("beforeend",allocationFields({automatic:true}));
      }
      if(event.target.name==="linkedTransaction"&&event.target.value){
        form.elements.kind.value="refund";
        const original=state.rows.find(row=>row.id===event.target.value);
        if(original&&!form.elements.multi.checked){
          const category=form.querySelector("[data-category]");
          if([...category.options].some(option=>option.value===original.category))category.value=original.category;
        }
      }
      updateEditForm(form);
    }
  });
  document.body.addEventListener("click",async event=>{
    const button=event.target.closest("button");
    const form=button?.closest("[data-edit-form]");
    if(!form||form.dataset.saving)return;
    const row=button.closest("[data-allocation]");
    if(button.matches("[data-close-edit]")){
      state.edit=null;
      const dialog=form.closest("dialog");
      dialog.close();
      dialog.remove();
      return;
    }
    if(button.matches("[data-add-allocation]")){
      if(form.querySelectorAll("[data-allocation]").length>=25)return;
      form.querySelector("[data-allocations]").insertAdjacentHTML("beforeend",allocationFields({automatic:true}));
      form.querySelector("[data-allocation]:last-child select").focus();
    }
    if(button.matches("[data-remove-allocation]")){row.remove();form.querySelector("[data-add-allocation]").focus();}
    if(button.matches("[data-add-share]")){
      if(row.querySelectorAll("[data-person]").length>=25)return;
      row.querySelector("[data-share-list]").insertAdjacentHTML("beforeend",shareFields());
      row.querySelector(".share-fields:last-child [data-person]").focus();
    }
    if(button.matches("[data-remove-share]")){button.closest(".share-fields").remove();row.querySelector("[data-add-share]").focus();}
    if(button.matches("[data-discard]")){
      const reason=await confirmMoveToTrash(1);
      if(!reason)return;
      form.dataset.saving="true";
      try{
        const id=state.edit.id;
        const remaining=state.page==="review"?remainingReviewOrder(id):[];
        await ledgerRequest("/api/transactions","DELETE",{id,reason});
        const dialog=form.closest("dialog");
        dialog.close();
        dialog.remove();
        state.edit=null;
        await refresh(remaining);
        notify("Transaction moved to Trash");
      }catch(error){form.querySelector("[data-edit-error]").textContent=error.message;}
      finally{delete form.dataset.saving;}
      return;
    }
    if(state.edit)updateEditForm(form);
  });
}

