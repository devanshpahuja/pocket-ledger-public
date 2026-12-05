const elapsedDays=(start,end)=>Math.max(0,Math.round((Date.parse(end)-Date.parse(start))/86400000)+1);
const approvedBetween=(rows,start,end)=>rows.filter(row=>row.status==="approved"&&row.date>=start&&row.date<=end);

function expenditureDates(approved){
  let first="",last="";
  for(const row of approved){
    if(row.kind!=="expense"||!(row.personal_amount>0))continue;
    if(!first||row.date<first)first=row.date;
    if(!last||row.date>last)last=row.date;
  }
  return {first,last};
}

function dateAtOffset(start,days){
  const date=new Date(start+"T00:00:00Z");
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}

function analyticsSummary(selected,previousCycles,rows,today){
  const cutoff=today<selected.end?today:selected.end;
  const elapsed=elapsedDays(selected.start,cutoff);
  const duration=elapsedDays(selected.start,selected.end);
  const remaining=duration-elapsed;
  const approved=approvedBetween(rows,selected.start,cutoff);
  const spending=spendingBreakdown(approved);
  const earliest=rows.reduce((first,row)=>row.status==="approved"&&(!first||row.date<first)?row.date:first,"");
  const history=previousCycles.map(period=>{
    const entries=approvedBetween(rows,period.start,today<period.end?today:period.end);
    const eligible=entries.length>0&&earliest<=period.start&&period.end<today;
    return {period,entries,eligible,net:spendingBreakdown(entries).net,expenditures:expenditureDates(entries)};
  });
  const previous=history[0];
  let comparison=null;
  if(approved.length&&previous?.entries.length){
    const comparableDays=Math.min(elapsed,elapsedDays(previous.period.start,previous.period.end));
    const previousEnd=dateAtOffset(previous.period.start,comparableDays-1);
    const currentEnd=dateAtOffset(selected.start,comparableDays-1);
    const priorRows=approvedBetween(previous.entries,previous.period.start,previousEnd);
    const currentRows=approvedBetween(approved,selected.start,currentEnd);
    const before=spendingBreakdown(priorRows).net;
    const after=spendingBreakdown(currentRows).net;
    const priorCategories=new Map(categoryTotals(priorRows));
    const currentCategories=new Map(categoryTotals(currentRows));
    const categories=[...new Set([...priorCategories.keys(),...currentCategories.keys()])]
      .map(name=>[name,(currentCategories.get(name)||0)-(priorCategories.get(name)||0)])
      .filter(([,change])=>change!==0)
      .sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,3);
    comparison={days:comparableDays,before,after,delta:after-before,percent:before>0?(after-before)/before*100:null,categories};
  }

  let forecast=null;
  const expenseDays=new Set(approved.filter(row=>row.kind==="expense").map(row=>row.date)).size;
  if(expenseDays&&remaining>0&&today>=selected.start){
    const samples=history.filter(item=>item.eligible&&item.period.end<selected.start).flatMap(item=>{
      const tailStart=dateAtOffset(item.period.start,elapsed);
      const daysLeft=elapsedDays(tailStart,item.period.end);
      if(!daysLeft)return [];
      return [spendingBreakdown(approvedBetween(item.entries,tailStart,item.period.end)).net/daysLeft*remaining];
    }).sort((a,b)=>a-b);
    if(samples.length>=2){
      const midpoint=Math.floor(samples.length/2);
      const median=samples.length%2?samples[midpoint]:(samples[midpoint-1]+samples[midpoint])/2;
      forecast={amount:Math.round(spending.net+median),samples:samples.length,
        low:Math.round(spending.net+samples[0]),high:Math.round(spending.net+samples.at(-1))};
    }else if(elapsed>=7&&expenseDays>=3){
      forecast={amount:Math.round(spending.net*duration/elapsed),samples:0};
    }
  }
  return {approved,spending,elapsed,duration,remaining,history,comparison,forecast,expenditures:expenditureDates(approved)};
}

function spendingByAccount(approved,settings){
  const methods=new Map(settings.filter(item=>item.kind==="payment").map(item=>[item.name.toLowerCase(),{...item,rows:[]}]));
  for(const row of approved){
    if(!["expense","refund","reward"].includes(row.kind))continue;
    const key=row.account.toLowerCase();
    if(!methods.has(key))methods.set(key,{name:row.account,account_type:row.account_type,rows:[]});
    methods.get(key).rows.push(row);
  }
  return [...methods.values()].map(({rows,...account})=>({...account,...spendingBreakdown(rows),active:rows.length>0}))
    .sort((a,b)=>b.net-a.net||a.name.localeCompare(b.name));
}

function accountSpendingView(approved){
  const accounts=spendingByAccount(approved,state.settings);
  const peak=Math.max(1,...accounts.map(account=>Math.abs(account.net)));
  const active=accounts.filter(account=>account.active).length;
  return `<section class="panel account-spending">
    <div class="account-spending-heading">
      <div class="account-animation" aria-hidden="true"><span>${ledgerIcon("payment-card")}</span><canvas data-account-animation width="68" height="68" hidden></canvas></div>
      <div><h2>Spending by account</h2><p class="sub">Approved personal spending after refunds and rewards</p></div>
      <span class="account-spending-count numeric">${active} active ${active===1?"account":"accounts"}</span>
    </div>
    ${accounts.length?`<ul class="account-spending-list">${accounts.map(account=>{
      const color=ledgerColor(account.color,accountDefaultColor(account.account_type));
      return `<li style="--chart-color:${color}">
        <span class="account-spending-name"><span class="ledger-swatch" aria-hidden="true"></span>${esc(account.name)}</span>
        <span class="account-spending-type">${esc(paymentLabel(account))}</span>
        <strong class="numeric">${fmt(account.net)}</strong>
        <span class="analytics-category-meter" aria-hidden="true"><i style="--size:${Math.abs(account.net)/peak*100}%"></i></span>
      </li>`;
    }).join("")}</ul>`:'<p class="sub">Add a payment method in Settings to track its spending here.</p>'}
  </section>`;
}

let accountAnimation,animationCanvas,riveLibrary;
function syncAccountAnimation(){
  const canvas=root.querySelector?.("[data-account-animation]");
  if(canvas===animationCanvas)return;
  accountAnimation?.cleanup();
  accountAnimation=null;
  animationCanvas=canvas;
  if(!canvas||typeof window==="undefined"||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  riveLibrary??=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="/assets/rive.js";
    script.onload=()=>resolve(window.rive);
    script.onerror=reject;
    document.head.append(script);
  });
  riveLibrary.then(({Rive,RuntimeLoader})=>{
    if(canvas!==animationCanvas)return;
    RuntimeLoader.setWasmUrl("/assets/rive.wasm");
    RuntimeLoader.setWasmFallbackUrl("/assets/rive_fallback.wasm");
    accountAnimation=new Rive({
      canvas,src:"/assets/credit-card-icon.riv",animations:"Timeline 1",autoplay:true,shouldDisableRiveListeners:true,
      onLoad:()=>{
        if(canvas!==animationCanvas)return;
        canvas.hidden=false;
        canvas.parentElement.classList.add("animation-ready");
        accountAnimation.resizeDrawingSurfaceToCanvas();
      },
      onLoop:()=>{if(canvas===animationCanvas)accountAnimation.pause();},
    });
  }).catch(()=>{riveLibrary=null;});
}

const analyticsPercent=value=>new Intl.NumberFormat("en-IN",{style:"percent",maximumFractionDigits:1}).format(value/100);
const signedSpend=value=>value===0?fmt(0):`${value>0?"+":"−"}${fmt(Math.abs(value))}`;
const changeTone=value=>value===0?"steady":value>0?"higher":"lower";

function analyticsForecastView(period,{spending,elapsed,duration,remaining,forecast,comparison}){
  const percent=comparison?.percent;
  const direction=comparison?changeTone(comparison.delta):"steady";
  const projected=forecast?fmt(forecast.amount):elapsed&&!remaining?fmt(spending.net):"";
  const heading=projected||(!elapsed?"This cycle hasn’t started":"More data needed");
  const description=forecast
    ?forecast.samples?`Projected through ${nice(period.end)} using the median remaining spend from ${forecast.samples} earlier cycles.`
      :`Projected through ${nice(period.end)} using your ${elapsed}-day spending pace.`
    :!elapsed?"A forecast will appear once the cycle is underway."
      :!remaining?"Approved net spending for this completed cycle."
      :"A forecast needs comparable earlier cycles or seven elapsed days with approved expenses on three days.";
  return `
      <section class="spending-panel analytics-forecast">
        <div class="analytics-forecast-heading"><h2 class="section-kicker">Spending forecast</h2>
          ${Number.isFinite(percent)?`<span class="analytics-change ${direction}">${ledgerIcon("analytics")}${direction==="steady"?"On pace with prior cycle":`${analyticsPercent(Math.abs(percent))} ${direction==="lower"?"below":"above"} prior cycle pace`}</span>`:""}
        </div>
        <div class="${projected?"spending-number numeric":"analytics-forecast-status"}">${heading}</div>
        <p>${description}</p>
        ${forecast?.samples&&forecast.low!==forecast.high?`<p class="analytics-forecast-range">Past cycles suggest ${fmt(forecast.low)} to ${fmt(forecast.high)}.</p>`:""}
        <progress class="analytics-progress" aria-label="Cycle elapsed" value="${elapsed}" max="${duration}"></progress>
        <dl class="spending-breakdown">
          <div><dt>Approved net spending so far</dt><dd>${fmt(spending.net)}</dd></div>
          <div><dt>Cycle elapsed</dt><dd>${elapsed} of ${duration} days</dd></div>
          <div class="analytics-pace"><dt>Daily pace</dt><dd>${elapsed?`${fmt(Math.round(spending.net/elapsed))} / day`:"—"}</dd></div>
        </dl>
      </section>`;
}

function previousCycleView(previous,comparison){
  return `<section class="panel analytics-compare"><h2>Previous cycle comparison</h2>
    ${comparison?`<p class="analytics-delta numeric ${changeTone(comparison.delta)}">${signedSpend(comparison.delta)} vs. prior cycle</p>
      <div class="analytics-prior">
        <div><p class="sub">${esc(previous.period.label)}</p><strong class="numeric">${fmt(comparison.before)}</strong></div>
        ${comparison.percent===null?"":`<span class="analytics-change ${changeTone(comparison.delta)}" aria-label="Spending change ${analyticsPercent(comparison.percent)}">${comparison.percent>0?"+":""}${analyticsPercent(comparison.percent)}</span>`}
      </div>
      <p class="sub analytics-comparison-period">First ${comparison.days} ${comparison.days===1?"day":"days"} of each cycle</p>
      ${comparison.categories.length?`<ul class="analytics-deltas" aria-label="Largest category changes">${comparison.categories.map(([name,change])=>`<li><span>${esc(name)}</span><b class="numeric ${changeTone(change)}">${signedSpend(change)}</b></li>`).join("")}</ul>`:""}`
      :'<p class="sub">A comparison appears once both cycles have approved entries.</p>'}
  </section>`;
}

function cycleHistoryView(period,summary){
  const current={period,entries:summary.approved,net:summary.spending.net,expenditures:summary.expenditures};
  const cycles=[current,...summary.history];
  const peak=Math.max(1,...cycles.filter(item=>item.entries.length).map(item=>Math.abs(item.net)));
  const rows=items=>`<ul class="ledger-list analytics-history-list">${items.map(item=>`<li ${item===current?'class="current-cycle" aria-current="date"':""}>
    <span class="numeric">${esc(item.period.label)}</span>
    ${item.entries.length?`<span class="analytics-category-meter" aria-hidden="true"><i style="--size:${Math.abs(item.net)/peak*100}%"></i></span><strong class="numeric">${fmt(item.net)}</strong>`
      :'<span class="sub analytics-history-empty">No approved entries</span>'}
    <small class="analytics-expenditure-dates sub">${item.expenditures.first?
      `<span>First expenditure <time datetime="${esc(item.expenditures.first)}">${nice(item.expenditures.first)}</time></span>
       <span>Last expenditure <time datetime="${esc(item.expenditures.last)}">${nice(item.expenditures.last)}</time></span>`
      :"No approved personal expenditures"}</small>
  </li>`).join("")}</ul>`;
  return `<section class="panel analytics-history"><div class="sectionhead"><h2>Cycle history</h2><span>Approved net spending</span></div>
    ${rows(cycles.slice(0,4))}
    ${cycles.slice(4).some(item=>item.entries.length)?`<details class="analytics-older"><summary>Earlier cycles</summary>${rows(cycles.slice(4))}</details>`:""}
  </section>`;
}

function analyticsMerchantView(rows){
  const top=merchantRanks(rows).named.slice(0,3);
  return `<section class="panel analytics-merchants"><div class="sectionhead"><h2>Top 3 merchants</h2><span>By debits</span></div>
    ${top.length?`<ul class="ledger-list transaction-merchant-list">${top.map(item=>`<li>
      <div><strong>${esc(item.name)}</strong><p class="sub">${item.count} ${item.count===1?"debit":"debits"}</p></div>
      <span class="numeric">${fmt(item.total)}</span></li>`).join("")}</ul>`:'<p class="sub">Named merchants appear here when this cycle has approved debits.</p>'}</section>`;
}

function analyticsView(period){
  const now=new Date();
  const today=state.asOf||localISO(now);
  const previous=Array.from({length:6},(_,index)=>cycle(now,state.offset-index-1));
  const summary=analyticsSummary(period,previous,state.rows,today);
  const groups=categoryTotals(summary.approved).filter(([,value])=>value>0);
  const counts=new Map();
  for(const row of summary.approved){
    if(row.kind!=="expense")continue;
    const names=new Set(row.allocations?.map(item=>item.category)||[row.category]);
    for(const name of names)counts.set(name,(counts.get(name)||0)+1);
  }
  const total=groups.reduce((sum,[,value])=>sum+value,0);
  const categoryColors=new Map(state.settings.filter(item=>item.kind==="category").map(item=>[item.name.toLowerCase(),item.color]));
  return `<div class="analytics">
    <div class="dashboard-lead">
      ${analyticsForecastView(period,summary)}
      ${previousCycleView(summary.history[0],summary.comparison)}
    </div>
    ${accountSpendingView(summary.approved)}
    <div class="dashboard-detail">
      <div class="analytics-history-column">${cycleHistoryView(period,summary)}${analyticsMerchantView(summary.approved)}</div>
      <section class="panel analytics-category-panel"><h2>Spending by category</h2><p class="sub">Personal share after refunds</p>
        ${groups.length?`<ul class="ledger-list analytics-categories">${groups.map(([name,value],index)=>`<li><span class="category-icon-label">${ledgerIcon(categoryTypeIcon(name))}<span>${esc(name)} <small class="sub" title="Approved expense count">(${counts.get(name)||0})</small></span></span><strong class="numeric">${fmt(value)}</strong><span class="analytics-category-meter" aria-hidden="true"><i style="--size:${value/total*100}%;--chart-color:${ledgerColor(categoryColors.get(name?.toLowerCase()),categoryChartColors[index%categoryChartColors.length])}"></i></span></li>`).join("")}</ul>`
          :'<p class="sub">No approved category spending in this cycle.</p>'}
      </section>
    </div>
    <p class="sub">Net spending uses your personal share of approved expenses, minus refunds and rewards, through today.</p>
  </div>`;
}
