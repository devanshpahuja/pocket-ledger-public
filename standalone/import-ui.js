function importStages(){
  const active=state.reading||state.ocrError?1:state.pending.length?2:state.account?1:0;
  return `<ol class="import-stages" aria-label="Statement import steps">
    ${["Choose account","Add statement","Check entries"].map((label,index)=>
      `<li ${index===active?'aria-current="step"':""}>${label}</li>`).join("")}
  </ol>`;
}

function recentImports(rows){
  const imports=new Map();
  for(const row of rows){
    if(!Number.isFinite(row.created_at)||!(/\.(csv|png|jpe?g|webp)$/i.test(row.source)))continue;
    const date=localISO(new Date(row.created_at));
    const key=JSON.stringify([row.account,row.source,date]);
    const entry=imports.get(key)||{account:row.account,source:row.source,date,count:0,latest:0};
    entry.latest=Math.max(entry.latest,row.created_at);
    entry.count++;
    imports.set(key,entry);
  }
  const recent=[...imports.values()].sort((a,b)=>b.latest-a.latest).slice(0,3);
  return `<section class="recent-imports"><h3>Recent imports</h3>
    ${recent.length?`<ul>${recent.map(item=>`<li><span title="${esc(item.source)}"><strong>${esc(item.account)}</strong> · ${esc(item.source)}</span>
      <span class="numeric">${item.count} ${item.count===1?"entry":"entries"} · ${nice(item.date)}</span></li>`).join("")}</ul>`
      :'<p class="sub">Saved statements will appear here.</p>'}
  </section>`;
}

function entryFields(draft){
  return `<div class="formgrid">
    <label class="field">Transaction date<input type="date" name="date" value="${esc(draft.date??localISO(new Date()))}" required></label>
    <label class="field">Amount (₹)<input name="amount" inputmode="decimal" value="${esc(draft.amount)}" placeholder="225.00" required></label>
    <label class="field">Direction${iconSelect('name="direction"',
      iconOption("D","Debit / purchase","outflow",draft.direction!=="C")+
      iconOption("C","Credit / payment / refund","inflow",draft.direction==="C"))}</label>
    <label class="field">Reference (optional)<input name="reference" value="${esc(draft.reference)}" placeholder="UPI or bill ref" maxlength="180"></label>
  </div>
  <label class="field">Description<input name="description" value="${esc(draft.description)}" placeholder="Merchant or statement text" maxlength="500" required></label>`;
}

function manualEntryView(){
  const accounts=state.settings.filter(item=>item.kind==="payment"&&paymentTypes[item.account_type]);
  const draft=state.manualDraft||{};
  const selected=draft.account??selectedAccount()?.name??(accounts.length===1?accounts[0].name:"");
  return `<section class="panel manual-entry">
    <h2>Record a transaction yourself</h2>
    <p class="sub">Add a cash, UPI, or card entry manually.</p>
    <form id="manual-entry-form" data-import-draft="manualDraft">
      <fieldset ${state.manualSaving||state.busy?"disabled":""}>
        <label class="field">Payment method${iconSelect('name="account" required',
          iconOption("","Select a payment method","wallet",!selected)+
          accounts.map(item=>paymentOption(item,selected,true)).join(""))}</label>
        ${entryFields(draft)}
        ${accounts.length?"":'<button type="button" class="btn quiet ledger-spacing" data-page="settings">Add a payment method in Settings</button>'}
      </fieldset>
      <p class="warning" data-manual-error role="alert" ${state.manualError?"":"hidden"}>${esc(state.manualError)}</p>
      <div class="manual-entry-footer">
        <p class="sub">Saves directly to Review inbox</p>
        <button class="btn manual-save" ${state.manualSaving||state.busy||!accounts.length?"disabled":""}>${ledgerIcon("add")} ${state.manualSaving?"Saving…":"Add transaction"}</button>
      </div>
    </form>
  </section>`;
}

function screenshotEntryView(){
  if(!state.image)return "";
  const screenshots=state.importQueue.filter(item=>item.url);
  return `<section class="panel screenshot-entry"><h2>Screenshot preview &amp; corrections</h2>
    ${screenshots.length>1?`<label class="field">Screenshot preview${iconSelect('id="screenshot-preview"',
      state.importQueue.map((item,index)=>item.url?iconOption(index,item.file.name,"preview",state.image===item.url):"").join(""))}</label>`:""}
    <img src="${esc(state.image)}" alt="Selected statement screenshot" class="statement-image">
    <form id="screenshot-entry-form" data-import-draft="screenshotDraft">
      <fieldset ${state.reading||state.busy?"disabled":""}>
        ${entryFields(state.screenshotDraft||{})}
        <button class="btn ledger-spacing">${ledgerIcon("add")} Add to statement preview</button>
      </fieldset>
      <p class="warning" data-screenshot-error role="alert" hidden></p>
    </form>
  </section>`;
}

function statementPreviewView(){
  if(!state.pending.length)return "";
  const shown=state.image?state.pending:state.pending.slice(0,100);
  const locked=state.busy||state.reading;
  const totals=state.pending.reduce((sum,row)=>{
    if(row.amount>0)sum.debit+=row.amount;
    else sum.credit-=row.amount;
    return sum;
  },{debit:0,credit:0});
  const mapped=(state.importQueue||[]).filter(item=>item.done&&item.directionBasis);
  return `<div class="import-direction-summary">
    <strong>Debits ${fmt(totals.debit)} · Credits ${fmt(totals.credit)}</strong>
    ${mapped.length?`<ul>${mapped.map(item=>`<li>${esc(item.file.name)} · ${esc(item.directionBasis)}</li>`).join("")}</ul>`:""}
    </div><div class="preview"><table><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Suggestion</th><th>Review</th>${state.image?"<th>Action</th>":""}</tr></thead>
    <tbody>${shown.map((row,index)=>`<tr class="${ocrConfidenceReason(row.confidence)?"ocr-low":""}"><td>${esc(row.date)}</td><td title="${esc(row.description)}">${esc(row.description)}</td>
      <td>${previewAmount(row,index)}</td><td>${esc(row.category)}</td><td>${ocrConfidenceFlag(row.confidence)||esc(row.status)}</td>
      ${state.image?`<td><button class="btn" data-remove="${index}" aria-label="Remove row ${index+1}" ${locked?"disabled":""}>Remove</button></td>`:""}</tr>`).join("")}
    </tbody></table></div>
    <p class="sub import-preview-note">${shown.length<state.pending.length?"Showing first 100. All parsed rows will be saved. ":""}Original files are not stored.</p>
    <div class="import-actions">
      <button class="btn primary" data-save ${locked||state.manualSaving||(state.importQueue?.length||0)>(state.importIndex||0)?"disabled":""}>${ledgerIcon("check")} Save ${state.pending.length} entries</button>
      <button class="btn" data-reset-import ${locked?"disabled":""}>Clear preview</button>
    </div>`;
}

function csvDirectionView(item){
  const options=[["positive-debit","Unmarked: positive is debit"],["positive-credit","Unmarked: positive is credit"],
    ...item.directionMapping.columns.map(({index,label})=>[`column:${index}`,`Use column: ${label}`])];
  return `<div class="notice warn import-direction-mapping">
    <p role="alert"><strong>Map debit and credit for ${esc(item.file.name)}</strong><br>${esc(item.directionMapping.reason)}</p>
    <label class="field">How does this file show direction?${iconSelect('id="csv-direction-rule"',
      iconOption("","Choose a direction rule","balances",!item.directionRule)+
      options.map(([value,label])=>iconOption(value,label,"",value===item.directionRule)).join(""))}</label>
    <div class="import-actions"><button class="btn primary" data-apply-direction ${item.directionRule?"":"disabled"}>Apply and preview</button>
    <button class="btn" data-skip-ocr>Skip file</button></div>
  </div>`;
}

function importView(){
  const accounts=statementAccounts();
  const card=state.accountType==="card";
  return `<div class="twocol import-layout">
    <section class="panel statement-import">
      <div class="statement-import-heading"><h2>Statement import</h2>${importStages()}</div>
      <label class="field statement-account">Registered account${iconSelect(
        `id="savedPayment" ${state.reading||state.busy||state.pending.length||state.ocrError?"disabled":""}`,
        iconOption("","Select an account","wallet",!state.account)+
        accounts.map(item=>paymentOption(item,state.account,true)).join(""))}</label>
      ${!accounts.length?'<button class="btn quiet" data-page="settings">Register a bank account or credit card</button>':""}
      ${selectedAccount()?`<label class="upload"><div class="upload-mark" aria-hidden="true">${ledgerIcon("import")}</div>
        <strong>Choose a statement</strong><p class="sub">${state.reading?"A file is being processed. New files join the queue.":card?"Drop CSV files or card statement screenshots here":"Drop bank statement CSV files here"}</p>
        <span class="btn primary">${ledgerIcon("folder")} ${state.importQueue?.length?"Add files":"Browse files"}</span>
        <input type="file" id="file" aria-label="Choose statement files" accept="${card?".csv,image/png,image/jpeg,image/webp":".csv"}" multiple ${state.busy?"disabled":""}>
      </label>`:`<div class="upload upload-disabled"><div class="upload-mark" aria-hidden="true">${ledgerIcon("import")}</div><strong>Choose a statement</strong><p class="sub">Select a bank account or credit card to add files.</p></div>`}
      ${importQueueView()}
      ${state.ocrProgress?`<div class="work-progress ocr-meter">
        <div><span>${state.reading?`File ${state.importIndex+1} of ${state.importQueue.length} · `:""}<span data-ocr-stage role="status">${esc(state.ocrProgress.label)}${state.ocrProgress.estimated?" · estimated progress":""}</span></span><strong data-ocr-percent>${state.ocrProgress.value}%</strong></div>
        <progress data-ocr-progress aria-label="Statement processing progress" value="${state.ocrProgress.value}" max="100"></progress>
      </div>`:""}
      ${state.busy?'<div class="work-progress" role="status">Saving imported entries<progress aria-label="Saving imported entries"></progress></div>':""}
      ${state.ocrError?(state.importQueue[state.importIndex]?.directionMapping?csvDirectionView(state.importQueue[state.importIndex]):`<div class="notice warn"><p role="alert">${esc(state.importQueue?.[state.importIndex]?.file.name||"Statement")} · ${esc(state.ocrError)} Retry this file or skip it to continue the queue.</p>
        <div class="import-actions"><button class="btn primary" data-retry-ocr="${esc(state.ocrEngine||"auto")}">Retry file</button>
        ${state.canRetryWithWindows?'<button class="btn" data-retry-ocr="windows">Retry with Windows OCR</button>':""}
        <button class="btn" data-skip-ocr>Skip file</button></div>
      </div>`):""}
      ${state.importInfo?`<p role="status" class="notice">${esc(state.importInfo)}</p>`:""}
      ${state.issues.length?`<p class="notice warn">${state.issues.map(esc).join(" · ")}</p>`:""}
      ${statementPreviewView()}
      ${recentImports(state.rows)}
    </section>
    <div class="import-entry-column">${manualEntryView()}${screenshotEntryView()}</div>
  </div>`;
}
