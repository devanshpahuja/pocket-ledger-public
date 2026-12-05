const settingsTabs={accounts:"Accounts",categories:"Categories",cycles:"Cycles",bills:"Recurring bills",merchants:"Merchants",appearance:"Appearance"};
const settingsNewLabels={accounts:"Add payment method",categories:"Add category",cycles:"New cycle",bills:"Add recurring bill"};
const selectedSettingsTab=()=>state.settingsTab||"accounts";
const selectedSettingsItem=()=>state.settingsSelection?.[selectedSettingsTab()];

function settingsHeaderAction(){
  const label=settingsNewLabels[selectedSettingsTab()];
  return label?`<button class="btn primary" data-settings-new>${ledgerIcon("add")} ${label}</button>`:"";
}

function settingsView(){
  const payments=state.settings.filter(item=>item.kind==="payment");
  const tab=selectedSettingsTab();
  const counts={accounts:payments.length,categories:categoryNames().length};
  const views={accounts:()=>paymentSettingsView(payments),categories:categorySettingsView,cycles:cycleSettingsView,
    bills:()=>billSettingsView(payments),merchants:merchantSettingsView,appearance:appearanceSettingsView,reset:resetSettingsView};
  return `<nav class="settings-tabs" aria-label="Settings sections">
    ${Object.entries(settingsTabs).map(([key,label])=>`<button id="settings-tab-${key}" data-settings-tab="${key}" ${key===tab?'aria-current="page"':""}>${label}${counts[key]!==undefined?` (${counts[key]})`:""}</button>`).join("")}
    <button id="settings-tab-reset" class="settings-reset-tab" data-settings-tab="reset" ${tab==="reset"?'aria-current="page"':""}>${ledgerIcon("warning")} Reset ledger</button>
  </nav>${views[tab]()}
  <details class="settings-credits"><summary>Animation credits</summary>
    <p><a href="https://rive.app/marketplace/4051-8404-credit-card-icon-animation/" target="_blank" rel="noopener noreferrer">Credit Card Icon Animation</a> by mkagenius · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></p>
  </details>`;
}

function appearanceSettingsView(){
  const preference=document.documentElement.dataset.themePreference||"system";
  const options=[["system","System","settings"],["light","Light","sun"],["dark","Dark","moon"]];
  return `<section class="panel appearance-settings" aria-labelledby="appearance-title">
    <h2 id="appearance-title">Appearance</h2>
    <label class="field">Theme${iconSelect('id="ledger-theme" aria-describedby="theme-hint"',
      options.map(([value,label,icon])=>iconOption(value,label,icon,value===preference)).join(""))}</label>
    <p class="sub" id="theme-hint">System follows your device. Your preference is saved in this browser.</p>
  </section>`;
}

const accountTypeIcon=type=>({bank:"bank",card:"payment-card",cash:"receivable",wallet:"wallet"})[type]||"wallet";
const defaultCategoryIcon=name=>({
  groceries:"basket","food & drinks":"dining",shopping:"shopping",transport:"transport",
  "bills & utilities":"bolt",subscriptions:"repeat",health:"health",entertainment:"play",rent:"overview",
  travel:"travel",investments:"investments",rewards:"reward","card payment":"payment-card",income:"inflow","personal transfer":"balances",
})[name.toLowerCase()]||"tag";

function categoryTypeIcon(name){
  const key=(name||"").toLowerCase();
  const saved=state.settings.find(item=>item.kind==="category"&&item.name.toLowerCase()===key)?.category_icon;
  return Object.hasOwn(categoryIconPack,saved)?saved:defaultCategoryIcon(key);
}

function settingsTypeIcon(icon,color){
  return `<span class="settings-type-icon" data-type-icon="${icon}" aria-hidden="true">${ledgerIcon(icon)}
    ${color?`<span class="ledger-swatch" style="--chart-color:${color}"></span>`:""}</span>`;
}

function settingsRow({key,title,subtitle="",end="",color,icon,selected=false,pill=""}){
  return `<button class="settings-row" data-settings-item="${esc(key)}" aria-pressed="${selected}">
    ${icon?settingsTypeIcon(icon,color):""}
    <span class="settings-row-text"><strong>${esc(title)}</strong>${pill?` <span class="settings-pill ${pill==="Active"?"active-pill":""}">${esc(pill)}</span>`:""}
      ${subtitle?`<small title="${esc(subtitle)}">${esc(subtitle)}</small>`:""}</span>
    ${end?`<span class="settings-row-end numeric">${esc(end)}</span>`:""}${ledgerIcon("next")}
  </button>`;
}

function settingsPalette(color){
  const colors=[["Pine","#163e31"],["Olive","#527b10"],["Sage","#79a287"],["Amber","#a15119"],["Rust","#a33b20"],["Leaf","#86b84d"]];
  return `<fieldset class="settings-palette"><legend>Chart color</legend>
    <div class="settings-swatches">${colors.map(([label,value])=>`<button type="button" data-pick-color="${value}" style="--chart-color:${value}" aria-label="${label}" title="${label}" aria-pressed="${color===value}"></button>`).join("")}
      <input type="hidden" name="color" value="${color}">
      ${colors.some(([,value])=>value===color)?"":`<span class="settings-saved-color"><span class="ledger-swatch" style="--chart-color:${color}" aria-hidden="true"></span>Saved color</span>`}
    </div>
  </fieldset>`;
}

function updateSettingsPalette(color){
  for(const swatch of color.form.querySelectorAll("[data-pick-color]")){
    swatch.setAttribute("aria-pressed",String(swatch.dataset.pickColor===color.value));
  }
  const savedColor=color.form.querySelector(".settings-saved-color");
  if(savedColor)savedColor.hidden=categoryChartColors.includes(color.value);
}

function paymentSettingsView(payments){
  const choice=selectedSettingsItem();
  const item=choice===""?null:payments.find(account=>account.name===choice)||payments[0];
  const color=ledgerColor(item?.color,accountDefaultColor(item?.account_type||"bank"));
  const importedNames=[...new Set(state.rows.map(row=>row.account))].sort();
  return `<div class="settings-workspace">
    <section class="panel settings-library"><div class="sectionhead"><h2>Payment methods</h2><span>Select an account to edit</span></div>
      ${payments.length?`<div class="settings-rows">${payments.map(account=>settingsRow({key:account.name,title:account.name,subtitle:paymentLabel(account),
        end:Number.isSafeInteger(account.current_balance)?fmt(account.current_balance):"No opening balance",
        color:ledgerColor(account.color,accountDefaultColor(account.account_type)),icon:accountTypeIcon(account.account_type),selected:account===item})).join("")}</div>
        <p class="sub settings-hint">Calculated balances include transactions awaiting review and exclude entries before the opening date.</p>`:
        '<p class="sub">Register a bank account or credit card to import statements.</p>'}
    </section>
    <section class="panel settings-editor" id="settings-editor">
      <div class="sectionhead"><h2 class="settings-type-heading">${item?`${settingsTypeIcon(accountTypeIcon(item.account_type),color)}Edit account · ${esc(item.name)}`:"Add payment method"}</h2>${item?`<span class="settings-pill">${esc(paymentTypes[item.account_type])}</span>`:""}</div>
      <form class="settings-editor-form" data-settings="${item?"update-payment":"payment"}">
        ${item?`<input type="hidden" name="originalName" value="${esc(item.name)}">`:""}
        <label class="field">Account name<input id="settings-editor-name" name="name" maxlength="80" required value="${esc(item?.name)}" placeholder="e.g. SBI card" ${item?"":'list="knownAccounts"'}></label>
        ${item?"":`<datalist id="knownAccounts">${importedNames.map(name=>`<option value="${esc(name)}"></option>`).join("")}</datalist>`}
        ${item?"":`<label class="field">Type${iconSelect('name="accountType"',accountOptions("bank"))}</label>`}
        ${!item||item.account_type==="bank"?`<label class="field" data-bank-kind>Bank-account type${iconSelect('name="bankKind"',bankKindOptions(item?.bank_account_kind))}</label>`:""}
        ${settingsPalette(color)}
        ${item?`<div class="formgrid settings-opening">
          <label class="field">Opening date<input type="date" name="date" value="${esc(item.opening_date)}"></label>
          <label class="field">${item.account_type==="card"?"Amount owed at start of date":"Balance at start of date"} (₹)<input name="balance" inputmode="decimal" placeholder="0.00" value="${moneyInput(item.opening_balance)}"></label>
        </div>`:""}
        <div class="settings-editor-actions">${item?`<button type="button" class="btn quiet settings-remove" data-remove-payment="${esc(item.name)}">Remove account</button>`:""}
          <button class="btn primary">${ledgerIcon(item?"check":"add")} ${item?"Save changes":"Add payment method"}</button>
        </div>
      </form>
      ${Number.isSafeInteger(item?.current_balance)?`<details class="settings-adjustment"><summary>Adjust to actual balance</summary>
        <form data-account-adjustment class="settings-editor-form">
          <input type="hidden" name="name" value="${esc(item.name)}"><input type="hidden" name="expected" value="${item.current_balance}">
          <p class="sub">Calculated as of ${nice(state.asOf)} · ${fmt(item.current_balance)}</p>
          <label class="field">Actual ${item.account_type==="card"?"amount owed":"balance"} (₹)<input name="actual" inputmode="decimal" required></label>
          <button class="btn">Record adjustment</button>
        </form>
      </details>`:""}
    </section>
  </div>`;
}

function categorySettingsView(){
  const names=categoryNames();
  const choice=selectedSettingsItem();
  const selected=choice===""?"":names.find(name=>name===choice)||names[0];
  const lookup=new Map(state.settings.filter(item=>item.kind==="category").map(item=>[item.name.toLowerCase(),item]));
  const item=lookup.get(selected?.toLowerCase());
  return `<div class="settings-workspace">
    <section class="panel settings-library"><div class="sectionhead"><h2>Spending categories</h2><span>Select a category to edit</span></div>
      <div class="settings-rows">${names.map(name=>{
        const category=lookup.get(name.toLowerCase());
        return settingsRow({key:name,title:name,subtitle:category?.category_marker,color:ledgerColor(category?.color,categoryDefaultColor),icon:categoryTypeIcon(name),selected:name===selected});
      }).join("")}</div>
    </section>
    <section class="panel settings-editor" id="settings-editor"><div class="sectionhead"><h2 class="settings-type-heading">${selected?`${settingsTypeIcon(categoryTypeIcon(selected),ledgerColor(item?.color,categoryDefaultColor))}Edit category · ${esc(selected)}`:"Add category"}</h2></div>
      <form class="settings-editor-form" data-settings="${selected?"category-details":"category"}">
        ${selected?`<input type="hidden" name="name" value="${esc(selected)}">`:'<label class="field">Category name<input id="settings-editor-name" name="name" maxlength="80" placeholder="e.g. Munchies" required></label>'}
        <label class="field">Optional marker<input id="${selected?"settings-editor-name":"settings-marker"}" name="marker" maxlength="80" value="${esc(item?.category_marker)}" placeholder="e.g. Essential"></label>
        <label class="field">Category icon${iconSelect('name="icon"',
          iconOption("","Automatic",defaultCategoryIcon(selected||""),!item?.category_icon)+
          Object.entries(categoryIconPack).map(([key,label])=>iconOption(key,label,key,key===item?.category_icon)).join(""))}</label>
        ${settingsPalette(ledgerColor(item?.color,categoryDefaultColor))}
        <div class="settings-editor-actions"><button class="btn primary">${ledgerIcon(selected?"check":"add")} ${selected?"Save category":"Add category"}</button></div>
      </form>
    </section>
  </div>`;
}

function cycleSettingsView(){
  const choice=selectedSettingsItem();
  const selected=state.cycles.find(item=>item.name===choice);
  const defaultEditing=choice===null;
  const start=selected?.start_day??(defaultEditing?25:1);
  const end=selected?.end_day??(start===1?31:start-1);
  const month=selected?.end_month??Number(start!==1);
  const configured=[{name:"",start_day:25,end_day:24,end_month:1,active:!state.cycles.some(item=>item.active)},...state.cycles];
  return `<div class="settings-workspace">
    <section class="panel settings-library"><div class="sectionhead"><h2>Tracking cycles</h2><span>Used across Overview &amp; Analytics</span></div>
      <div class="settings-rows">${configured.map(item=>`<article class="settings-action-row ${item.active?"current-setting":""}">
        <div class="settings-row-text"><strong>${esc(item.name||"Default")}</strong>
          ${item.active?'<span class="settings-pill active-pill">Active</span>':""}
          <small>${item.start_day} ${item.end_day?`to ${item.end_day} of ${item.end_month?"the following month":"the same month"}`:"to the day before the next cycle"}</small>
        </div>
        <div class="settings-row-actions">
          ${!item.active?`<form data-settings="active-cycle"><input type="hidden" name="name" value="${esc(item.name)}"><button class="btn primary">Use cycle</button></form>`:""}
          <button class="btn" ${item.name?`data-settings-item="${esc(item.name)}"`:'data-settings-default'}>${item.name?"Edit":"Edit dates"}</button>
        </div>
      </article>`).join("")}</div>
    </section>
    <section class="panel settings-editor" id="settings-editor"><div class="sectionhead"><h2>Create or update cycle</h2></div>
      <p class="sub">${defaultEditing?"Save the default dates as a named cycle to customize them.":"Enter a saved name to update it, or a new name to add a cycle."}</p>
      <form class="settings-editor-form" data-settings="cycle">
        <label class="field">Cycle name<input id="settings-editor-name" name="name" maxlength="80" placeholder="e.g. Calendar month" value="${esc(selected?.name)}" required></label>
        <div class="formgrid">
          <label class="field">From day of starting month<input name="startDay" type="number" min="1" max="31" step="1" value="${start}" required></label>
          <label class="field">To day<input name="endDay" type="number" min="1" max="31" step="1" value="${end}" required></label>
        </div>
        <label class="field">End month${iconSelect('name="endMonth"',
          iconOption("0","Same month as the start","calendar",month!==1)+iconOption("1","Following month","next",month===1))}</label>
        <div class="settings-cycle-preview"><p data-cycle-preview aria-live="polite">${cyclePreview(start,end,month)}</p><p class="sub">Both dates are included. If a month has fewer days, its last day is used.</p></div>
        <div class="settings-editor-actions"><button class="btn primary">${ledgerIcon("check")} Save cycle</button></div>
      </form>
    </section>
  </div>`;
}

function billSettingsView(payments){
  const rule=state.recurringBills.find(item=>item.id===selectedSettingsItem());
  return `<div class="settings-workspace">
    <section class="panel settings-library"><div class="sectionhead"><h2>Recurring bills</h2></div>
      <p class="sub">Matching debits are flagged when you next import a statement.</p>
      <div class="settings-rows">${state.recurringBills.map(item=>settingsRow({key:item.id,title:item.name,subtitle:`Matches “${item.match_text}” · ${item.account||"Any registered method"}`,pill:item.active?"Active":"Paused",selected:rule===item})).join("")}</div>
    </section>
    <section class="panel settings-editor" id="settings-editor"><div class="sectionhead"><h2>${rule?"Edit recurring bill":"Add recurring bill"}</h2></div>
      <form class="settings-editor-form" data-settings="recurring-bill">
        <input type="hidden" name="id" value="${esc(rule?.id)}">
        <label class="field">Bill name<input id="settings-editor-name" name="name" value="${esc(rule?.name)}" placeholder="e.g. Netflix" maxlength="80" required></label>
        <label class="field">Words in statement description<input name="matchText" value="${esc(rule?.match_text)}" placeholder="e.g. Netflix subscription" maxlength="120" required></label>
        <div class="formgrid">
          <label class="field">Payment method${iconSelect('name="account"',
            iconOption("","Any registered method","wallet",!rule?.account)+
            payments.map(item=>paymentOption(item,rule?.account)).join(""))}</label>
          <label class="field">Status${iconSelect('name="active"',
            iconOption("1","Active","check",rule?.active!==0)+iconOption("0","Paused","pause",rule?.active===0))}</label>
        </div>
        <button class="btn primary">${ledgerIcon(rule?"check":"add")} ${rule?"Save recurring bill":"Add recurring bill"}</button>
      </form>
    </section>
  </div>`;
}

function merchantSettingsView(){
  const query=(state.settingsMerchantSearch||"").trim().toLowerCase();
  const merchants=state.merchants.filter(item=>item.name.toLowerCase().includes(query));
  const selected=merchants.find(item=>item.id===selectedSettingsItem())||merchants[0];
  return `<div class="settings-workspace">
    <section class="panel settings-library"><div class="sectionhead"><h2>Merchant mappings</h2><span>Select a merchant to edit</span></div>
      <label class="field settings-merchant-search">Search merchants<input type="search" id="settings-merchant-search" value="${esc(state.settingsMerchantSearch)}"></label>
      ${merchants.length?`<div class="settings-rows">${merchants.map(item=>settingsRow({key:item.id,title:item.name,subtitle:(item.categories||[]).join(", "),selected:item===selected})).join("")}</div>`:
        `<p class="sub">${query?"No merchants match your search.":"Mappings appear as debit transactions are imported or approved."}</p>`}
    </section>
    <section class="panel settings-editor" id="settings-editor"><div class="sectionhead"><h2>${selected?`Edit merchant · ${esc(selected.name)}`:"Merchant details"}</h2></div>
      ${selected?merchantMappingView(selected):'<p class="sub">Select a merchant to edit its name or categories.</p>'}
    </section>
  </div>`;
}

function resetSettingsView(){
  return `<section class="panel settings-editor reset-settings" id="settings-editor"><div class="sectionhead"><h2>Reset ledger</h2></div>
    <div class="reset-warning">${ledgerIcon("warning")}<div><strong>This permanently deletes your local ledger</strong>
      <p>All transactions, Trash entries, balance history, and settings will be erased. This cannot be undone.</p></div></div>
    <form data-reset-ledger class="settings-editor-form">
      <label class="field">Type RESET to confirm<input name="confirmation" autocomplete="off" required pattern="RESET" maxlength="5"></label>
      <div class="settings-editor-actions"><button class="btn reset-danger">Reset all data</button></div>
    </form>
  </section>`;
}
