function spendingBreakdown(rows) {
  const total=(kind,field)=>rows.reduce((sum,row)=>sum+(row.kind===kind?row[field]:0),0);
  const expenses=total("expense","personal_amount");
  const refunds=-total("refund","personal_amount");
  const rewards=-total("reward","amount");
  return {expenses,refunds,rewards,net:expenses-refunds-rewards};
}

function categoryTotals(rows){
  const grouped=new Map();
  for(const row of rows){
    if(!["expense","refund"].includes(row.kind))continue;
    const parts=row.allocations?.map(item=>[item.category,Math.sign(row.amount)*item.amount-item.shares.reduce((sum,share)=>sum+share.amount,0)])||[[row.category,row.personal_amount]];
    for(const [category,personal] of parts)grouped.set(category,(grouped.get(category)||0)+personal);
  }
  return [...grouped].sort((a,b)=>b[1]-a[1]);
}

function dailySpending(period,approved) {
  const days=new Map();
  for(let date=new Date(period.start+"T12:00:00");localISO(date)<=period.end;date.setDate(date.getDate()+1)){
    days.set(localISO(date),[]);
  }
  for(const row of approved)days.get(row.date)?.push(row);
  const values=[...days].map(([date,rows])=>({date,value:spendingBreakdown(rows).net}));
  const max=Math.max(1,...values.map(item=>Math.abs(item.value)));
  const selected=values.find(item=>item.date===state.chartDay)||values.find(item=>item.value!==0)||values[0];
  if(!selected||!values.some(item=>item.value!==0))return '<p class="dashboard-chart-empty">Daily activity will appear here when this cycle has approved spending.</p>';
  const hasCredits=values.some(item=>item.value<0);
  return `<p class="chart-readout" data-chart-readout aria-live="polite">${nice(selected.date)} · ${fmt(selected.value)}</p>
    <div class="daily-chart${hasCredits?" has-credits":""}" role="group" aria-label="Daily net personal spending. Select a day for its amount.">
    ${values.map(({date,value})=>`<button type="button" class="chart-day" data-chart-day="${date}" data-chart-value="${value}"
      aria-label="${esc(nice(date))}, ${esc(fmt(value))}" aria-pressed="${date===selected.date}" title="${esc(nice(date))} · ${esc(fmt(value))}">
      <span class="chart-up">${value>0?`<i style="--size:${value/max*100}%"></i>`:value===0?"<i class='chart-zero'></i>":""}</span>
      <span class="chart-down">${value<0?`<i style="--size:${-value/max*100}%"></i>`:""}</span>
    </button>`).join("")}
    </div><div class="chart-axis"><span>${nice(period.start)}</span><span>${nice(period.end)}</span></div>`;
}

const dashboardContributions={
  spending:row=>row.kind==="reward"?row.amount:["expense","refund"].includes(row.kind)?row.personal_amount:0,
  outflow:row=>row.account_type==="bank"&&row.amount>0?row.amount:0,
  inflow:row=>row.account_type==="bank"&&row.amount<0?-row.amount:0,
  investments:row=>row.kind==="investment"?row.amount:0,
};

function dashboardScope(rows,period,asOf){
  const cutoff=asOf&&asOf<period.end?asOf:period.end;
  const entries=rows.filter(row=>row.date>=period.start&&row.date<=cutoff);
  return {cutoff,approved:entries.filter(row=>row.status==="approved"),pending:entries.filter(row=>row.status==="review")};
}

function dashboardEntries(period,key){
  const contribution=dashboardContributions[key];
  const entries=dashboardScope(state.rows,period,state.asOf).approved
    .map(row=>({row,value:contribution(row)})).filter(item=>item.value);
  return entries.length?`<ul class="ledger-list dashboard-contributions">${entries.map(({row,value})=>`<li>
    <button class="btn quiet" data-edit="${esc(row.id)}">${esc(row.description)}</button>
    <span class="sub">${nice(row.date)} · ${esc(row.account)}</span><strong class="numeric">${fmt(value)}</strong>
  </li>`).join("")}</ul>`:'<p class="sub">No approved entries contribute to this amount.</p>';
}

function dashboardDetails(key,label){
  return `<details class="dashboard-details" data-dashboard-entries="${key}"><summary>${label}</summary><div data-dashboard-entry-list></div></details>`;
}

function dashboardView(period) {
  const {cutoff,approved,pending}=dashboardScope(state.rows,period,state.asOf);
  const {expenses,refunds,rewards,net}=spendingBreakdown(approved);
  const groups=categoryTotals(approved).filter(([,value])=>value>0).slice(0,4);
  const days=elapsedDays(period.start,cutoff);
  const total=(rows,key)=>rows.reduce((sum,row)=>sum+dashboardContributions[key](row),0);
  const owed=state.balances.reduce((sum,item)=>sum+Math.max(0,item.amount),0);
  const accounts=state.settings.filter(item=>item.kind==="payment"&&Number.isSafeInteger(item.current_balance));
  const categoryColors=new Map(state.settings.filter(item=>item.kind==="category").map(item=>[item.name.toLowerCase(),item.color]));
  const metrics=[
    ["Bank outflow",total(approved,"outflow"),"Approved bank debits, including card payments and investments.","outflow"],
    ["Bank inflow",total(approved,"inflow"),"Approved bank credits, including repayments and transfers.","inflow"],
    ["Investments",total(approved,"investments"),"Approved investment outflow minus investment inflow.","investments"],
    ["Owed to you",owed,"Open receivables · all dates","receivable"],
  ];
  return `<div class="dashboard">
    <div class="dashboard-lead">
      <section class="spending-panel">
        <div class="overview-spending-head">
        <div><h2 class="section-kicker">Approved personal spending</h2>
        <div class="spending-number numeric">${fmt(net)}</div></div>
        <dl class="spending-breakdown">
          <div><dt>Your share</dt><dd>${fmt(expenses)}</dd></div>
          <div><dt>Refunds</dt><dd>${refunds===0?fmt(0):fmt(-refunds)}</dd></div>
          <div><dt>Rewards</dt><dd>${rewards===0?fmt(0):fmt(-rewards)}</dd></div>
        </dl>
        </div>
        <p class="dashboard-basis">Your approved share of expenses, minus refunds and rewards. Card payments, transfers and investments are excluded.</p>
        ${dashboardDetails("spending","See personal spending entries")}
        <div class="chart-heading"><h3>Daily spending</h3>${days?`<span class="chart-average numeric" title="Average over ${days} elapsed calendar days">Avg ${fmt(Math.round(net/days))} / elapsed day</span>`:""}<span>After refunds and rewards</span></div>
        ${dailySpending(period,approved)}
      </section>
      <section class="panel overview-categories">
        <div class="sectionhead"><h2>Spending by category</h2><span>Net share</span></div>
        ${groups.length?`<ul class="overview-category-list">${groups.map(([name,value],index)=>`<li class="barrow">
          <span class="category-icon-label">${ledgerIcon(categoryTypeIcon(name))}<span>${esc(name)}</span></span><b>${fmt(value)}</b><div class="bartrack" aria-hidden="true"><span class="barfill" style="width:${value/groups[0][1]*100}%;--chart-color:${ledgerColor(categoryColors.get(name?.toLowerCase()),categoryChartColors[index%categoryChartColors.length])}"></span></div>
        </li>`).join("")}</ul>`:'<p class="sub">No approved category spending in this cycle.</p>'}
        <div class="overview-account">
          <span class="metric-mark">${ledgerIcon("bank")}</span>
          <div><h3>Account balances</h3><p class="sub">${accounts.length&&state.asOf?`As of ${nice(state.asOf)} · includes entries awaiting review`:"No opening balance set"}</p></div>
          <button class="btn quiet" data-page="settings" aria-label="${accounts.length?"Manage":"Set up"} account balances">${accounts.length?"Manage":"Set up"}</button>
          ${accounts.length?`<ul class="account-list">${accounts.map(item=>{
            const unreviewed=state.rows.filter(row=>row.status==="review"&&row.account_type===item.account_type&&
              row.account.toLowerCase()===item.name.toLowerCase()&&row.date>=item.opening_date&&row.date<=state.asOf);
            const effect=unreviewed.reduce((sum,row)=>sum+row.amount,0)*(item.account_type==="card"?1:-1);
            return `<li><span>${esc(item.name)}${item.account_type==="card"?" · owed":""}${unreviewed.length?`<small class="sub">Pending effect ${fmt(effect)}</small>`:""}</span><strong class="numeric">${fmt(item.current_balance)}</strong></li>`;
          }).join("")}</ul>`:
          ""}
        </div>
      </section>
    </div>
    ${pending.length?`<section class="notice warn dashboard-coverage"><div><strong>${pending.length} awaiting review in this cycle</strong>
       <p>Bank debits ${fmt(total(pending,"outflow"))} · Bank credits ${fmt(total(pending,"inflow"))}. These are excluded from the approved totals below.</p></div>
       <button class="btn" data-page="review" data-dashboard-review>Review this cycle</button></section>`:""}
    <div class="dashboard-metrics">${metrics.map(([name,value,note,icon])=>`<section class="panel dashboard-metric"><h2>${name}<span class="metric-mark">${ledgerIcon(icon)}</span></h2><strong class="numeric${icon==="inflow"&&value>0?" positive":""}">${icon==="inflow"&&value>0?"+":""}${fmt(value)}</strong><p class="sub">${note}</p>${icon==="receivable"?'<button class="btn quiet dashboard-balances-link" data-page="balances">See who owes you</button>':dashboardDetails(icon,`See ${name.toLowerCase()} entries`)}</section>`).join("")}</div>
      <section class="panel overview-activity"><div class="sectionhead"><h2>Recent activity</h2><button class="btn quiet" data-page="transactions">View all dates</button></div>
        ${approved.length?rowView(approved.slice().sort((a,b)=>b.date.localeCompare(a.date)||b.created_at-a.created_at).slice(0,4),{compact:true}):
          '<p class="sub dashboard-empty">No approved transactions in this cycle. Use View all dates to find entries from earlier cycles.</p>'}
      </section>
  </div>`;
}
