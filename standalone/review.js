const transactionFilters={
  All:()=>true,
  Expenses:row=>row.kind==="expense",
  Credits:row=>row.amount<0,
  Transfers:row=>row.kind==="transfer",
  Investments:row=>row.kind==="investment",
};

const kindTags={
  expense:["Expense","transactions","neutral"],
  income:["Income","inflow","credit"],
  transfer:["Transfer","balances","neutral"],
  refund:["Refund","inflow","credit"],
  reward:["Reward","reward","credit"],
  investment:["Investment","investments","warm"],
  reimbursement:["Reimbursement","inflow","credit"],
};

function reviewMetadata(row){
  const tags=[];
  const ocrReason=ocrConfidenceReason(row.confidence);
  if(ocrReason)tags.push(["Low OCR confidence","warm",ocrReason]);
  if(row.confidence==="balance mismatch")tags.push(["Balance mismatch","warm"]);
  const needsCategory=!row.category||row.category.toLowerCase()==="uncategorized";
  if(needsCategory)tags.push(["Needs category","neutral"]);
  const repayment=row.kind==="reimbursement"||(row.kind==="income"&&row.amount<0&&/\b(?:repay(?:ment|ments|ed)?|reimburs\w*|splitwise)\b/i.test(row.description));
  if(repayment)tags.push([row.settlement_person?"Linked repayment":"Possible reimbursement","credit"]);
  if(row.kind==="investment")tags.push(["Confirm investment","warm"]);
  if(row.recurring_bill_name)tags.push(["Recurring","neutral",row.recurring_bill_name]);
  return {tags,repayment,highConfidence:["ocr","high"].includes(row.confidence)&&!needsCategory&&["expense","reward"].includes(row.kind)};
}

function reviewCandidates(period){
  const search=(state.reviewSearch||"").trim().toLowerCase();
  return state.rows.filter(row=>row.status==="review"&&
    (!state.reviewAccount||row.account===state.reviewAccount)&&(!state.reviewLow||ocrConfidenceReason(row.confidence))&&
    (!state.reviewCycle||row.date>=period.start&&row.date<=period.end)&&
    (!search||[row.description,row.account,row.merchant,row.category,transactionEvent(row),row.reference,row.bill_id]
      .some(value=>String(value||"").toLowerCase().includes(search))));
}

const highConfidenceReview=rows=>rows.filter(row=>reviewMetadata(row).highConfidence).slice(0,100);
const kindTag=row=>kindTags[row.kind]||["Transaction","transactions","neutral"];
const transactionTag=(label,tone="neutral",title)=>`<span class="transaction-tag tone-${tone}"${title?` title="${esc(title)}"`:""}>${esc(label)}</span>`;

function reviewFilters(rows){
  const pending=state.rows.filter(row=>row.status==="review");
  const accounts=[...new Set(pending.map(row=>row.account))].sort();
  const sorting={newest:"Newest first",oldest:"Oldest first",largest:"Largest amount",smallest:"Smallest amount"};
  return `<div class="panel review-filter-panel">
    <div class="formgrid review-controls">
      <label class="field">Search review<span class="ledger-search-box">${ledgerIcon("search")}<input type="search" id="review-search" value="${esc(state.reviewSearch||"")}" placeholder="Merchant, description, or reference"></span></label>
      <label class="field">Account${iconSelect('id="review-account"',accountFilterOptions(pending,accounts,state.reviewAccount))}</label>
      <label class="field">Sort by${iconSelect('id="review-sort"',Object.entries(sorting).map(([key,name])=>
        iconOption(key,name,key==="newest"||key==="oldest"?"calendar":"receivable",(state.reviewSort||"newest")===key)).join(""))}</label>
    </div>
    <div class="review-filter-options">
      <div class="filters" role="group" aria-label="Filter by transaction type">${Object.entries(transactionFilters).map(([label,match])=>{
        const count=rows.filter(match).length;
        const active=state.filter===label;
        return `<button data-filter="${label}" aria-pressed="${active}" class="${active?"selected":""}">${label}${count?` (${count})`:""}</button>`;
      }).join("")}</div>
      <label class="review-low"><input type="checkbox" id="review-low" ${state.reviewLow?"checked":""}> Low OCR confidence only</label>
      <button class="btn quiet" id="review-cycle-scope">${state.reviewCycle?"Show all dates":"Filter by cycle"}</button>
    </div>
  </div>`;
}

async function animateReviewExit(ids){
  if(state.page!=="review"||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const selected=new Set(ids);
  const rows=[...root.querySelectorAll("[data-review-row]")].filter(row=>selected.has(row.dataset.reviewRow));
  await Promise.allSettled(rows.map(row=>row.animate(
    [{opacity:1,transform:"none"},{opacity:0,transform:"translateY(-4px)"}],
    {duration:120,easing:"cubic-bezier(.22,.72,.24,1)",fill:"forwards"}
  ).finished));
}

function reviewRow(row,selecting){
  const {tags,repayment}=reviewMetadata(row);
  const [kind,icon,tone]=kindTag(row);
  const title=row.merchant&&!row.merchant_is_placeholder?row.merchant:row.description;
  const context=[row.account,nice(row.date),row.reference?`Ref ${row.reference}`:row.merchant&&!row.merchant_is_placeholder?row.description:""].filter(Boolean).join(" · ");
  const category=row.allocations?.map(item=>item.category).join(", ")||row.category||"Uncategorized";
  const id=esc(row.id), disabled=state.bulkBusy?"disabled":"";
  return `<li class="review-row${selecting?" selecting":""}" data-review-row="${id}">
    ${selecting?`<input type="checkbox" id="review-pick-${id}" aria-label="Select ${esc(title)}" data-select-review="${id}" ${state.selected.has(row.id)?"checked":""} ${disabled}>`:""}
    <span class="review-row-icon tone-${tags.some(([label])=>label==="Low OCR confidence")?"warm":tone}">${ledgerIcon(icon)}</span>
    <div class="review-row-main">
      <button class="review-row-title" data-edit="${id}" title="${esc(row.description)}" ${disabled}>${esc(title)}</button>
      <div class="review-tags">${transactionTag(kind,tone)}${tags.map(tag=>transactionTag(...tag)).join("")}</div>
      <div class="review-context" title="${esc(context)}">${esc(context)}</div>
    </div>
    <div class="review-row-summary">
      ${transactionTag(category)}
      <strong class="numeric${row.amount<0?" positive":""}">${row.amount<0?"+":"−"}${fmt(Math.abs(row.amount))}</strong>
    </div>
    <div class="review-row-actions">
      <button class="btn primary" data-approve-review="${id}" aria-label="Approve ${esc(title)}" ${disabled}>${ledgerIcon("check")} Approve</button>
      <button class="btn" data-edit="${id}" ${repayment?'data-review-repayment':""} aria-label="${repayment?"Review repayment for":"Edit"} ${esc(title)}" ${disabled}>${repayment?"Repayment":"Edit"}</button>
      <button class="btn quiet review-trash" data-trash-review="${id}" aria-label="Move ${esc(title)} to Trash" title="Move to Trash" ${disabled}>${ledgerIcon("trash")}</button>
    </div>
  </li>`;
}

function reviewView(period,visible,reviewCount){
  const high=highConfidenceReview(visible).length;
  const selecting=state.reviewSelecting;
  const disabled=state.bulkBusy?"disabled":"";
  return `<section class="review-inbox" aria-label="Review queue">
    ${reviewFilters(reviewCandidates(period))}
    <div class="review-list-heading">
      <div><h2>${visible.length} ${visible.length===1?"entry":"entries"} to decide</h2><span class="sub">${state.reviewCycle?esc(period.label):"All dates"}</span></div>
      ${visible.length?`<div class="review-list-actions">
        <button class="btn quiet" id="review-select-mode" aria-pressed="${Boolean(selecting)}" ${disabled}>${selecting?"Done selecting":"Select entries"}</button>
        ${high?`<button class="btn review-approve-high" data-approve-high title="Approve visible categorized expenses and rewards with high confidence or unflagged OCR" ${disabled}>${ledgerIcon("check")} Approve high-confidence (${high})</button>`:""}
      </div>`:""}
    </div>
    ${selecting&&visible.length?`<div class="review-selection">
      <button class="btn" data-select-visible ${disabled}>Select visible (up to 100)</button>
      <button class="btn" data-clear-selected ${state.bulkBusy||!state.selected.size?"disabled":""}>Clear selection</button>
      <button class="btn primary" data-bulk-approve ${state.bulkBusy||!state.selected.size?"disabled":""}>Approve selected (${state.selected.size})</button>
      <button class="btn reset-danger" data-bulk-discard ${state.bulkBusy||!state.selected.size?"disabled":""}>Move selected to Trash</button>
    </div>`:""}
    ${visible.length?`<ul class="review-rows">${visible.map(row=>reviewRow(row,selecting)).join("")}</ul>`:
      `<div class="panel empty"><h3>${reviewCount?"No entries match these filters":"Review queue is clear"}</h3>
      <button class="btn" ${reviewCount?'data-clear-review-filters':'data-page="transactions"'}>${reviewCount?"Clear filters":"View approved transactions"}</button></div>`}
  </section>`;
}
