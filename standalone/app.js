const state={page:"overview",rows:[],settings:[],merchants:[],recurringBills:[],eventFilter:"",selected:new Set(),bulkBusy:false,cycles:[],asOf:"",balances:[],outstandingEntries:[],offset:0,allDates:true,filter:"All",account:"",accountType:"",pending:[],importInfo:"",issues:[],image:"",name:"",edit:null,busy:false,reading:false,error:""};
const emptyTrashFilters={search:"",account:"",direction:"",reason:""};
Object.assign(state,{trash:[],trashSelection:new Set(),trashFilters:{...emptyTrashFilters},trashBusy:false});
const root=document.querySelector("#root");
const ledgerFooter=document.querySelector("#ledger-footer")?.innerHTML||"";
const openingDeadline=root.querySelector?.("[data-ledger-loading]")?performance.now()+2000:0;
const fmt=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(n/100);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const isoDate=s=>{
  s=String(s||"").trim(); let m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if(m){let y=+m[3];if(y<100)y+=2000;const d=+m[1],mo=+m[2],dt=new Date(Date.UTC(y,mo-1,d));
    return dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d?[y,String(mo).padStart(2,"0"),String(d).padStart(2,"0")].join("-"):null;}
  m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(m)return isoDate(`${m[3]}/${m[2]}/${m[1]}`);
  m=s.match(/^(\d{1,2})[ -]([a-z]{3})[ -](\d{2,4})$/i);
  if(m){const mo=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(m[2].toLowerCase());return mo<0?null:isoDate(`${m[1]}/${mo+1}/${m[3]}`);}
  return null;
};
const amount=s=>{s=String(s||"").replace(/[₹,\s]/g,"").replace(/^\((.*)\)$/,"-$1").replace(/(Dr|Cr|[DC])$/i,"");return /^-?\d+(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;};
const parseCsv=s=>{s=s.replace(/^\uFEFF/,"");let rows=[],row=[],cell="",quote=false;for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quote&&s[i+1]==='"'){cell+='"';i++;}else quote=!quote;}else if(c===","&&!quote){row.push(cell.trim());cell="";}else if((c==="\n"||c==="\r")&&!quote){if(c==="\r"&&s[i+1]==="\n")i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell="";}else cell+=c;}row.push(cell.trim());if(row.some(Boolean))rows.push(row);return rows;};
function suggest(description,value){
  const s=description.toLowerCase();
  if(/payment received|credit card payment|card bill|autopay|payment towards/.test(s))return {kind:"transfer",category:"Card payment",status:"review",personalAmount:0,confidence:"medium"};
  if(/cashback|reward credit/.test(s))return {kind:"reward",category:"Rewards",status:"approved",personalAmount:0,confidence:"high"};
  if(/mutual fund|motilal|zerodha|groww|investment/.test(s))return {kind:"investment",category:"Investments",status:"review",personalAmount:0,confidence:"medium"};
  if(value<0)return {kind:"income",category:"Income or refund",status:"review",personalAmount:0,confidence:"low"};
  const mappings=[[/zepto|blinkit|instamart|needs supermarket|grocery/,"Groceries"],[/amazon|flipkart|myntra/,"Shopping"],[/cafe|coffee|restaurant|swiggy|zomato/,"Food & drinks"],[/uber|ola|rapido|metro/,"Transport"],[/netflix|spotify|youtube|prime video/,"Subscriptions"]];
  const found=mappings.find(([re])=>re.test(s));
  return found?{kind:"expense",category:found[1],status:"approved",personalAmount:value,confidence:"medium"}:{kind:"expense",category:"Uncategorized",status:"review",personalAmount:value,confidence:"low"};
}
const importIdentity=account=>state.settings.find(item=>item.kind==="payment"&&item.name===account)?.import_key||account;

function csvDirection(value){
  const marker=String(value||"").trim().toLowerCase();
  if(/^(d|dr|debit|withdrawal)$/.test(marker))return 1;
  if(/^(c|cr|credit|deposit)$/.test(marker))return -1;
  return 0;
}

function importCsv(text, source=state.name, mapping=""){
  const table=parseCsv(text), h=table.findIndex(r=>r.some(c=>/^date$|transaction date|trans date/i.test(c))&&r.some(c=>/narration|description|transaction details|particulars/i.test(c)));
  if(h<0)return {rows:[],skipped:table.length,issues:["Date and description columns not found. Export a transaction table as CSV."]};
  const head=table[h].map(x=>x.toLowerCase().replace(/[^a-z ]/g," ").replace(/\s+/g," ").trim());
  const idx=(...tests)=>head.findIndex(x=>tests.some(re=>re.test(x)));
  const d=idx(/^date$/, /transaction date/,/trans date/),vd=idx(/value date/),desc=idx(/narration/,/description/,/transaction details/,/particulars/);
  const out=idx(/^withdrawal/,/^debit(?! credit\b| cr\b| dr\b| c\b)(?:$| )/),inc=idx(/^deposit/,/^credit(?! debit\b| dr\b| cr\b| d\b)(?:$| )/),amt=idx(/^amount/,/transaction amount/),bal=idx(/closing balance/,/^balance/),ref=idx(/ref no/,/reference/,/chq/);
  if(out<0&&inc<0&&amt<0)return {rows:[],skipped:table.length,issues:["Amount columns not found."]};
  const singleAmount=out<0&&inc<0;
  const column=idx(/^(direction|dr cr|cr dr|debit credit|credit debit|d c|c d|type|transaction type|debit credit indicator)$/);
  const directionColumn=mapping.startsWith("column:")?Number(mapping.slice(7)):mapping?-1:column;
  const columns=table[h].flatMap((label,index)=>label&&![d,vd,desc,amt,bal,ref].includes(index)?[{label,index}]:[]);
  const mappingRequired=(row,reason)=>({rows:[],issues:[],directionMapping:{columns,reason:`Row ${row}: ${reason}`}});
  let rows=[],skipped=0,issues=[],seen=new Map();
  for(let i=h+1;i<table.length;i++){
    const cells=table[i],date=isoDate(cells[d]),description=(cells[desc]||"").trim();
    if(!date){skipped++;if(issues.length<4)issues.push(`Row ${i+1}: date not recognized`);continue;}
    let value=null;
    if(!singleAmount){
      const a=amount(cells[out]),b=amount(cells[inc]);
      if(Boolean(a)===Boolean(b)||(cells[out]&&a===null)||(cells[inc]&&b===null)){
        skipped++;
        if(issues.length<4)issues.push(`Row ${i+1}: ambiguous debit/credit`);
        continue;
      }
      value=a?Math.abs(a):-Math.abs(b);
    }else{
      const raw=cells[amt]||"",v=amount(raw.replace(/^\+\s*/,""));
      if(v&&description){
        const suffix=csvDirection(raw.match(/(Dr|Cr|D|C)$/i)?.[1]);
        const marker=csvDirection(cells[directionColumn]);
        if(directionColumn>=0&&(!marker||(suffix&&marker!==suffix))){
          return mappingRequired(i+1,marker?"direction column conflicts with the amount suffix.":"direction column must say debit or credit.");
        }
        const direction=marker||suffix||(mapping==="positive-debit"?Math.sign(v):mapping==="positive-credit"?-Math.sign(v):0);
        if(!direction)return mappingRequired(i+1,"choose how this statement identifies debits and credits.");
        value=direction*Math.abs(v);
      }
    }
    if(!description||!value){skipped++;if(issues.length<4)issues.push(`Row ${i+1}: description or amount missing`);continue;}
    const reference=ref>=0?cells[ref]||null:description.match(/Ref No[:\s-]*([\w-]+)/i)?.[1]||null;
    const key=[importIdentity(state.account).toLowerCase(),date,value,reference||"",description.toLowerCase().replace(/\s+/g," ")].join("|");
    const count=(seen.get(key)||0)+1;seen.set(key,count);
    rows.push({account:state.account,accountType:state.accountType,source,sourceRow:i+1,fingerprint:key.slice(0,175)+"|"+count,date,valueDate:vd>=0?isoDate(cells[vd]):null,description,reference,amount:value,balance:bal>=0?amount(cells[bal]):null,...suggest(description,value)});
  }
  for(let i=1;i<rows.length;i++){
    const prior=rows[i-1],current=rows[i];
    if(prior.balance!==null&&current.balance!==null&&Math.abs(current.balance-(prior.balance-current.amount))>1){
      current.status="review";current.confidence="balance mismatch";
      if(issues.length<5)issues.push(`Row ${current.sourceRow}: closing balance does not reconcile`);
    }
  }
  return {rows,skipped,issues,directionBasis:!singleAmount?"Debit and credit columns":
    directionColumn>=0?`Direction column: ${table[h][directionColumn]}`:
    mapping==="positive-debit"?"Unmarked positives are debits, unmarked negatives are credits":
    mapping==="positive-credit"?"Unmarked positives are credits, unmarked negatives are debits":"Debit/credit suffixes"};
}
function screenshotKey(account, date, value, description) {
  return [importIdentity(account).toLowerCase(), date, value, "", description.toLowerCase().replace(/\s+/g, " ")].join("|");
}

function merchantFromOcr(description, value, kind) {
  if(value<=0||kind!=="expense")return "";
  const known=[
    [/^amazon(?:in|\b)/i,"Amazon"],[/^zepto\b/i,"Zepto"],[/^blinkit\b/i,"Blinkit"],
    [/^(?:(?:pyu|pay|ptm)\s*[*-]\s*)?(?:swiggy\s*)?instamart/i,"Swiggy Instamart"],
    [/^(?:(?:pay|ptm|pyu)\s*[*-]\s*)?swiggy/i,"Swiggy"],[/^zomato\b/i,"Zomato"],[/^flipkart\b/i,"Flipkart"],
  ].find(([pattern])=>pattern.test(description));
  return known?.[1]||description.replace(/\s+/g," ").trim().slice(0,80);
}

function importScreenshot(words, account, source) {
  const lines = [];
  const swiggy=words.some(word=>/\b(?:swiggy|instamart)/i.test(word.text));
  const rupeeStatement=swiggy||words.some(word=>word.text.includes("₹"));
  const positioned = words.map(word => ({ ...word, center: word.y + word.height / 2 }));
  positioned.sort((a, b) => a.center - b.center);
  for (const word of positioned) {
    const line = lines.at(-1);
    // Windows OCR can return separate lines for adjacent table columns.
    if (line && word.center - line.center <= Math.min(line.height, word.height) * 0.55) {
      line.words.push(word);
    } else {
      lines.push({ center: word.center, height: word.height, words: [word] });
    }
  }

  const rows = [], seen = new Map();
  let skipped = 0, assumed = 0;
  for (const [index, line] of lines.entries()) {
    const text = line.words.sort((a, b) => a.x - b.x).map(word=>{
      if(rupeeStatement&&/^(?:\+\s*)?2\s*\d[\d,\s]*\.\s*\d{2}\b/.test(word.text)&&
          (word.separatedCurrencyGlyph||/^(?:\+\s*)?2\s+\d/.test(word.text))){
        return word.text.replace(/^(\+\s*)?2\s*/,"$1₹ ");
      }
      return word.text;
    }).join(" ");
    const dateMatch = text.match(/^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:[/-]\d{1,2}[/-]|[ -][a-z]{3}[ -])\d{2,4})(?=\s|\|)\s*/i);
    if (!dateMatch) continue;
    const date = isoDate(dateMatch[1]);
    const remainder = text.slice(dateMatch[0].length);
    const time=/^\|?\s*\d{1,2}\s*:\s*\d{2}(?=\s|$)\s*/.exec(remainder);
    const swiggyRow=swiggy&&Boolean(time);
    const transactionText=time?remainder.slice(time[0].length):remainder;
    const match = transactionText.match(/^(.*?)\s+(?:([-+])\s*)?(?:(₹|INR|Rs\.?)\s*)?(\(?[-+]?(?:\d{1,3}(?:\s*,\s*\d{2,3})*\s*,\s*\d{3}|\d+)\s*\.\s*\d{2}\)?)(?:\s*(CR|DR|C|D))?(?:\s*[•●·])?$/i);
    const description = match?.[1].trim();
    const value = match && amount(match[4].replace(/^\+/, ""));
    if (!date || !description || description.length > 500 || !Number.isSafeInteger(value) || !value ||
        /^(?:total|opening balance|closing balance|amount due|payment due|statement date)\b/i.test(description)) {
      skipped++;
      continue;
    }
    const direction = match[5]?.toUpperCase();
    const prefix=match[2]||(/^[-+(]/.test(match[4])?match[4][0]:"");
    const color=swiggyRow?line.words.findLast(word=>/\d\s*\.\s*\d{2}\b/.test(word.text))?.amountColor:null;
    const explicitCredit=direction?direction.startsWith("C"):prefix?prefix!=="+"||swiggyRow:null;
    const inferredDirection=explicitCredit===null&&!color;
    const lowScore = line.words.some(word=>Number.isFinite(word.score)&&word.score<0.85);
    const ambiguousRupee=!match[3]&&/^[(-+]?2\d/.test(match[4]);
    const confidence = ambiguousRupee?"ocr-low-currency":lowScore
      ? (inferredDirection?"ocr-low-both":"ocr-low-score")
      : (inferredDirection?"ocr-low-direction":"ocr");
    const credit=explicitCredit??(color?color==="green":
      /\b(?:payment received|card payment|autopay|refund|cashback|reversal|credit adjustment)\b/i.test(description));
    if(inferredDirection&&!credit)assumed++;
    const signed = Math.abs(value) * (credit ? -1 : 1);
    const key = screenshotKey(account, date, signed, description);
    const occurrence = (seen.get(key) || 0) + 1;
    seen.set(key, occurrence);
    const suggestion=suggest(description,signed);
    rows.push({
      account, accountType: "card", source, sourceRow: index + 1,
      fingerprint: key.slice(0, 175) + "|" + occurrence,
      date, valueDate: null, description, reference: null, amount: signed, balance: null,
      ...suggestion, merchant:merchantFromOcr(description,signed,suggestion.kind), status: "review", confidence,
    });
  }
  return { rows, skipped, assumed };
}

function updateOcrProgress(value,label,estimated=false){
  state.ocrProgress={value,label,estimated};
  const meter=root.querySelector("[data-ocr-progress]");
  if(!meter)return;
  meter.value=value;
  root.querySelector("[data-ocr-percent]").textContent=value+"%";
  const stage=root.querySelector("[data-ocr-stage]");
  const wording=label+(estimated?" · estimated progress":"");
  if(stage.textContent!==wording)stage.textContent=wording;
}

function uploadScreenshot(image,engine){
  return new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();
    let progressTimer;
    request.open("POST","/api/screenshot?engine="+encodeURIComponent(engine));
    request.timeout=185_000;
    request.responseType="json";
    request.setRequestHeader("Content-Type",image.type);
    request.upload.addEventListener("progress",event=>{
      if(event.lengthComputable&&event.total>0)updateOcrProgress(Math.max(2,Math.round(event.loaded/event.total*25)),"Sending screenshot to local OCR");
    });
    request.upload.addEventListener("load",()=>{
      const start=performance.now();
      const update=()=>updateOcrProgress(25+Math.floor(65*(1-Math.exp(-(performance.now()-start)/25000))),"Reading screenshot",true);
      update();
      progressTimer=setInterval(update,400);
    });
    request.addEventListener("loadend",()=>clearInterval(progressTimer));
    request.addEventListener("load",()=>{
      if(request.status===404||request.status===405){
        reject(Error("Automatic extraction requires a local Pocket Ledger server with OCR configured."));
        return;
      }
      const result=request.response;
      if(request.status<200||request.status>=300||!Array.isArray(result?.words)){
        reject(Object.assign(Error(result?.error||"Could not read this screenshot."),{
          canRetryWithWindows:result?.canRetryWithWindows,
        }));
        return;
      }
      resolve(result);
    });
    request.addEventListener("error",()=>reject(Error("Could not reach the local OCR server.")));
    request.addEventListener("timeout",()=>reject(Error("Screenshot reading timed out.")));
    request.send(image);
  });
}

function sampleAmountColor(pixels){
  let green=0,dark=0;
  for(let index=0;index<pixels.length;index+=4){
    const [red,g,b]=[pixels[index],pixels[index+1],pixels[index+2]];
    if(g-red>=32&&g-b>=27)green++;
    else if(Math.max(red,g,b)<150&&Math.max(red,g,b)-Math.min(red,g,b)<32)dark++;
  }
  if(green>=5&&green>=dark)return "green";
  if(dark>=5&&green===0)return "dark";
  return null;
}

function separatedCurrencyGlyph({data,width,height}){
  const ink=new Array(width).fill(false);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=(y*width+x)*4;
    if(data[p+3]>128&&Math.min(data[p],data[p+1],data[p+2])<145)ink[x]=true;
  }
  const first=ink.indexOf(true);
  const gap=first<0?-1:ink.indexOf(false,first);
  const next=gap<0?-1:ink.indexOf(true,gap);
  return next>=0&&gap-first>=Math.max(2,height*.23)&&next-gap>=Math.max(4,height*.30);
}

async function addScreenshotColors(image,words){
  const swiggy=words.some(word=>/\b(?:swiggy|instamart)/i.test(word.text));
  const rupeeStatement=swiggy||words.some(word=>word.text.includes("₹"));
  if(!rupeeStatement)return;
  const candidates=words.filter(word=>word.width>0&&/\d\s*\.\s*\d{2}\b/.test(word.text)&&
    (swiggy||/^2\d/.test(word.text)));
  if(!candidates.length)return;
  const bitmap=await createImageBitmap(image);
  try{
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,3200/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext("2d",{willReadFrequently:true});
    if(!context)return;
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const scaleX=canvas.width/bitmap.width,scaleY=canvas.height/bitmap.height;
    for(const word of candidates){
      if(word.width>bitmap.width*.45)continue;
      const x=Math.max(0,Math.floor(word.x*scaleX)),y=Math.max(0,Math.floor(word.y*scaleY));
      const right=Math.min(canvas.width,Math.ceil((word.x+word.width)*scaleX));
      const bottom=Math.min(canvas.height,Math.ceil((word.y+word.height)*scaleY));
      if(right<=x||bottom<=y)continue;
      const pixels=context.getImageData(x,y,right-x,bottom-y);
      if(swiggy)word.amountColor=sampleAmountColor(pixels.data);
      if(/^2\d/.test(word.text))word.separatedCurrencyGlyph=separatedCurrencyGlyph(pixels);
    }
  }finally{bitmap.close();}
}

async function readScreenshot(file,engine) {
  if (!["127.0.0.1", "localhost"].includes(location.hostname)) {
    throw Error("Automatic extraction requires the local Pocket Ledger app. You can add rows manually.");
  }
  let image = file;
  if (file.type === "image/webp") {
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      image = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (!image) throw Error("Could not convert the screenshot. Try a PNG or JPEG.");
    } finally { bitmap.close(); }
  }
  if (image.size > 10_000_000) throw Error("Choose a screenshot under 10 MB.");
  const result=await uploadScreenshot(image,engine);
  try{await addScreenshotColors(image,result.words);}
  catch{/* Preserve OCR text if image color sampling is unavailable. */}
  return result;
}

async function processImportQueue(engine="auto"){
  if(state.reading||state.busy||!state.importQueue?.[state.importIndex])return;
  state.reading=true;
  state.ocrError="";
  state.canRetryWithWindows=false;
  state.importInfo="";
  try{
    while(state.importIndex<state.importQueue.length){
      const item=state.importQueue[state.importIndex];
      const {file,url}=item;
      state.name=file.name;
      if(url)state.image=url;
      state.ocrEngine=engine;
      updateOcrProgress(0,url?"Preparing screenshot":"Reading CSV");
      render();
      let data;
      let used="CSV import";
      if(url){
        const result=await readScreenshot(file,engine);
        used=result.engine||"OCR";
        state.canRetryWithWindows=Boolean(result.canRetryWithWindows);
        data=importScreenshot(result.words,state.account,file.name);
      }else{
        data=importCsv(await file.text(),file.name,item.directionRule);
        item.directionMapping=data.directionMapping||null;
        item.directionBasis=data.directionBasis;
      }
      updateOcrProgress(94,"Checking transaction rows");
      const {rows,skipped,assumed}=data;
      if(!rows.length){
        state.ocrError=data.directionMapping?.reason||data.issues?.[0]||`${used} found no transaction rows.`;
        break;
      }
      const seen=new Set(state.pending.map(row=>row.fingerprint));
      const unique=rows.filter(row=>!seen.has(row.fingerprint));
      state.pending.push(...unique);
      const duplicates=rows.length-unique.length;
      const flagged=unique.filter(row=>ocrConfidenceReason(row.confidence)).length;
      const issues=[...(data.issues||[])];
      if(duplicates)issues.push(`${duplicates} overlapping rows skipped`);
      if(skipped)issues.push(`${skipped} dated lines skipped`);
      if(flagged)issues.push(`${flagged} low-confidence rows to check`);
      if(assumed)issues.push(`${assumed} amounts without direction treated as purchases`);
      if(issues.length)state.issues.push(file.name+" · "+issues.join(", "));
      item.done=true;
      state.importIndex++;
      state.canRetryWithWindows=false;
      engine="auto";
    }
  }catch(error){
    state.canRetryWithWindows=Boolean(error.canRetryWithWindows);
    state.ocrError=error.message||"Could not read the file.";
  }finally{
    if(state.ocrError)state.ocrProgress=null;
    else if(state.importIndex===state.importQueue.length)finishImportQueue();
    state.reading=false;
    render();
  }
}
function finishImportQueue(){
  state.importInfo=`${state.pending.length} ${state.pending.length===1?"transaction":"transactions"} ready for review.`;
  updateOcrProgress(100,"Statement queue complete");
}

function importQueueView(){
  const queue=state.importQueue||[];
  if(!queue.length)return "";
  const waiting=Math.max(0,queue.length-state.importIndex-(state.reading||state.ocrError?1:0));
  return `<section class="import-queue">
    <div class="sectionhead"><h3>Statement queue</h3><span>${waiting} waiting</span></div>
    <ul>${queue.map((item,index)=>{
      const active=index===state.importIndex&&state.reading;
      const failed=index===state.importIndex&&state.ocrError;
      const status=item.skipped?"Skipped":item.done?"Ready":active?"Processing":failed?"Retry needed":"Queued";
      return `<li ${active?'aria-current="true"':""}><span title="${esc(item.file.name)}">${esc(item.file.name)}</span><strong>${status}</strong></li>`;
    }).join("")}</ul>
  </section>`;
}

async function enqueueStatements(files){
  if(state.busy||state.page!=="import"||!selectedAccount())return;
  if(!files.length)return;
  const queue=state.importQueue??=[];
  state.importIndex??=0;
  for(const file of files){
    const csv=file.name.toLowerCase().endsWith(".csv");
    const screenshot=state.accountType==="card"&&["image/png","image/jpeg","image/webp"].includes(file.type);
    if(!csv&&!screenshot){
      state.issues.push(file.name+" · Choose a CSV, or a PNG, JPEG, or WebP for a credit card.");
      continue;
    }
    if(file.size>(csv?5_000_000:10_000_000)){
      state.issues.push(file.name+` · File exceeds the ${csv?5:10} MB limit.`);
      continue;
    }
    queue.push({file,url:screenshot?URL.createObjectURL(file):""});
  }
  if(!state.reading&&!state.ocrError&&state.importIndex<queue.length)await processImportQueue();
  else render();
}
const localISO = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const cycleDay = (year,month,day) => new Date(year,month,Math.min(day,new Date(year,month+1,0).getDate()));
const cycleDateLabel = date => date.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});
function cycleGap(end,nextStart){
  const first=new Date(end);
  const last=new Date(nextStart);
  first.setDate(first.getDate()+1);
  last.setDate(last.getDate()-1);
  if(first>last)return null;
  const start=localISO(first),finish=localISO(last);
  return {start,end:finish,label:start===finish?cycleDateLabel(first):cycleDateLabel(first)+" – "+cycleDateLabel(last)};
}
function cycle(now=new Date(),offset=state.offset){
  const active=state.cycles.find(item=>item.active);
  const day=active?.start_day??25;
  const startOf=month=>cycleDay(now.getFullYear(),month,day);
  const month=now.getMonth()-(now.getDate()<startOf(now.getMonth()).getDate()?1:0)+offset;
  const start=startOf(month);
  const nextStart=startOf(month+1);
  const end=active?.end_day
    ?cycleDay(now.getFullYear(),month+active.end_month,active.end_day)
    :new Date(nextStart.getFullYear(),nextStart.getMonth(),nextStart.getDate()-1);
  return {start:localISO(start),end:localISO(end),gap:cycleGap(end,nextStart),label:cycleDateLabel(start)+" – "+cycleDateLabel(end),name:active?.name||"Default 25th–24th"};
}

function cycleGapNotice(gap){
  const count=state.rows.filter(t=>t.status==="approved"&&t.date>=gap.start&&t.date<=gap.end).length;
  return `<div class="notice warn ledger-spacing"><strong>Dates outside the cycle</strong>
    <p>${gap.label} · ${count} approved ${count===1?"transaction":"transactions"} in this gap</p>
    <button class="btn" data-page="transactions">View all dates</button></div>`;
}
const nice=s=>new Date(s+"T12:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});
function notify(s){let t=document.querySelector(".toast");if(t)t.remove();t=document.createElement("div");t.className="toast";t.role="status";t.textContent=s;document.body.append(t);setTimeout(()=>t.remove(),4500);}
async function refresh(nextReviewIds=[]){
  try{
    const asOf=localISO(new Date());
    const response=await fetch("/api/transactions?asOf="+asOf,{cache:"no-store",signal:AbortSignal.timeout(15000)});
    const data=await response.json();
    state.needsSignIn=response.status===401;
    if(!response.ok)throw Error(data.error);
    const reviewIds=new Set(data.transactions.filter(item=>item.status==="review").map(item=>item.id));
    state.selected=new Set([...state.selected].filter(id=>reviewIds.has(id)));
    Object.assign(state,{rows:data.transactions,trash:data.trash||[],settings:data.settings||[],merchants:data.merchants||[],cycles:data.cycles||[],recurringBills:data.recurringBills||[],
      balances:data.balances||[],outstandingEntries:data.outstandingEntries||[],asOf,error:""});
    state.trashSelection=new Set(state.trash.filter(item=>state.trashSelection.has(item.id)).map(item=>item.id));
    if(state.page==="review"&&nextReviewIds.length){
      const remaining=new Map(visibleTransactions(cycle()).map(row=>[row.id,row]));
      state.edit=nextReviewIds.map(id=>remaining.get(id)).find(Boolean)||null;
    }
  }catch(error){state.error=error.name==="TimeoutError"?"The ledger took too long to load.":error.message||"Could not load ledger";}
  if(openingDeadline&&root.querySelector("[data-ledger-loading]")){
    const remaining=openingDeadline-performance.now();
    if(remaining>0)await new Promise(resolve=>setTimeout(resolve,Math.ceil(remaining)));
  }
  render();
}
function remainingReviewOrder(id){
  const ids=visibleTransactions(cycle()).map(row=>row.id);
  const index=ids.indexOf(id);
  return index<0?ids:[...ids.slice(index+1),...ids.slice(0,index)];
}
const statementAccounts=()=>state.settings.filter(item=>item.kind==="payment"&&["bank","card"].includes(item.account_type));
const selectedAccount=()=>statementAccounts().find(item=>item.name===state.account&&item.account_type===state.accountType);
function resetImport(){
  state.pending=[];state.issues=[];state.importInfo="";state.name="";
  for(const item of state.importQueue||[])if(item.url)URL.revokeObjectURL(item.url);
  state.importQueue=[];state.importIndex=0;state.ocrProgress=null;state.ocrError="";state.canRetryWithWindows=false;state.image="";
  state.screenshotDraft={};
}
function previewAmount(row,index){
  if(!row.confidence?.startsWith("ocr")&&row.confidence!=="manual")return `${fmt(Math.abs(row.amount))} ${row.amount<0?"credit":"debit"}`;
  return `<label class="preview-amount">
    <input aria-label="Amount for row ${index+1} in rupees" data-preview-amount="${index}" inputmode="decimal"
      value="${(Math.abs(row.amount)/100).toFixed(2)}" ${state.busy||state.reading?"disabled":""}>
    <span>${row.amount<0?"credit":"debit"}</span>
  </label>`;
}

function visibleTransactions(period){
  const reviewing=state.page==="review";
  const search=(state.search||"").trim().toLowerCase();
  const matchesKind=transactionFilters[state.filter];
  const sortNewest=(a,b)=>b.date.localeCompare(a.date)||b.created_at-a.created_at;
  const sort=reviewing?({
    oldest:(a,b)=>sortNewest(b,a),largest:(a,b)=>Math.abs(b.amount)-Math.abs(a.amount)||sortNewest(a,b),
    smallest:(a,b)=>Math.abs(a.amount)-Math.abs(b.amount)||sortNewest(a,b),
  })[state.reviewSort]||sortNewest:sortNewest;
  if(reviewing)return reviewCandidates(period).filter(matchesKind).sort(sort);
  return state.rows.filter(t=>matchesKind(t)&&(!search||[t.description,t.account,t.merchant,t.category,transactionEvent(t),t.reference,t.bill_id]
    .some(value=>String(value||"").toLowerCase().includes(search)))&&
    t.status==="approved"&&
    (!state.eventFilter||spendingGroup(t)===state.eventFilter)&&
    (state.allDates||t.date>=period.start&&t.date<=period.end))
    .sort(sort);
}
function rowView(rows,{compact=false}={}){
  if(!rows.length)return '<div class="empty"><h3>Nothing here yet</h3><p>Import a statement to start building your ledger.</p><button class="btn primary" data-page="import">Import a statement</button></div>';
  return '<div class="list">'+rows.map(t=>{
    const category=t.allocations?.map(item=>item.category).join(", ")||t.category||"Uncategorized";
    const title=compact?category:t.description;
    const merchant=t.merchant&&!t.merchant_is_placeholder?t.merchant:t.description;
    const secondary=compact?[nice(t.date),t.account,transactionEvent(t),merchant].filter(Boolean).map(esc).join(" · "):`${nice(t.date)} · ${esc(t.account)} · ${t.merchant?esc(t.merchant)+" · ":""}${esc(category)}${transactionEvent(t)?" · "+esc(transactionEvent(t)):""}${t.recurring_bill_name?" · Recurring: "+esc(t.recurring_bill_name):""}`;
    const icon={investment:"investments",reward:"reward",refund:"inflow",transfer:"balances"}[t.kind]||"transactions";
    const categoryIcon=!t.allocations?.length||t.allocations.length===1
      ?categoryTypeIcon(category):"tag";
    const avatar=compact?ledgerIcon(t.kind==="expense"?categoryIcon:icon):esc((t.description.replace(/^UPI[_-]?/i,"").trim()[0]||"•").toUpperCase());
    const flag=ocrConfidenceFlag(t.confidence);
    const [kind,,tone]=kindTag(t);
    const detail=flag||transactionTag(t.kind==="expense"&&t.personal_amount!==t.amount?"Split expense":kind,tone);
    return `<button class="item${flag?" ocr-low":""}" data-edit="${esc(t.id)}">
      <span class="avatar${compact?" activity-"+esc(icon):""}" aria-hidden="true">${avatar}</span>
      <span class="details"><strong title="${esc(title)}">${esc(title)}</strong><small title="${esc(t.description)}">${secondary}</small></span>
      <span class="right"><strong class="${t.amount<0?"positive":""}">${t.amount<0?"+":"−"}${fmt(Math.abs(t.amount))}</strong>${!compact||flag?`<small>${detail}</small>`:""}</span>
    </button>`;
  }).join("")+"</div>";
}
const nav=[["overview","Overview"],["analytics","Analytics"],["review","Review inbox"],["transactions","Transactions"],["import","Import statements"],["balances","Outstandings"],["settings","Settings"],["trash","Trash"]];
function cycleControls(period){
  return `<div class="cycle-controls" role="group" aria-label="Selected cycle"><button class="btn" data-offset="-1" aria-label="Previous cycle">${ledgerIcon("previous")}</button><span class="period">${period.label}</span><button class="btn" data-offset="1" aria-label="Next cycle">${ledgerIcon("next")}</button></div>`;
}
function updateShell(html){
  const current=root.querySelector?.(".main");
  if(!current){
    const starting=root.querySelector?.("[data-ledger-loading]");
    root.innerHTML=html;
    if(starting)root.querySelector(".main")?.classList.add("view-enter");
    return;
  }
  const template=document.createElement("template");
  template.innerHTML=html;
  const next=template.content.querySelector(".main");
  const routeChanged=current.dataset.view!==next.dataset.view;
  const periodChanged=current.dataset.period!==next.dataset.period;
  const active=document.activeElement;
  const focusId=current.contains(active)?active.id:"";
  const caret=focusId&&typeof active.selectionStart==="number"?[active.selectionStart,active.selectionEnd]:null;
  const nextLinks=template.content.querySelectorAll(".nav button,.mobilebar button");
  for(const [index,button] of [...root.querySelectorAll(".nav button,.mobilebar button")].entries()){
    const replacement=nextLinks[index];
    button.className=replacement.className;
    if(replacement.classList.contains("active"))button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
    if(button.innerHTML!==replacement.innerHTML)button.innerHTML=replacement.innerHTML;
  }
  current.dataset.view=next.dataset.view;
  current.dataset.period=next.dataset.period;
  current.tabIndex=-1;
  const previousAnimation=current.querySelector(".account-animation");
  if(previousAnimation)next.querySelector(".account-animation")?.replaceWith(previousAnimation);
  current.replaceChildren(...next.childNodes);
  current.classList.toggle("view-enter",routeChanged);
  current.classList.toggle("cycle-enter",periodChanged&&!routeChanged);
  if(routeChanged){window.scrollTo(0,0);current.focus({preventScroll:true});}
  else if(focusId){
    const field=document.getElementById(focusId);
    field?.focus({preventScroll:true});
    if(caret&&field?.setSelectionRange)field.setSelectionRange(...caret);
  }
}
function render(){
  const p=cycle(),inCycle=state.rows.filter(t=>t.date>=p.start&&t.date<=p.end);
  const reviewCount=state.rows.filter(t=>t.status==="review").length;
  const visible=visibleTransactions(p);
  const isDashboard=["overview","analytics"].includes(state.page);
  const showCycle=isDashboard||state.page==="review"||state.page==="transactions"&&!state.allDates;
  const title={overview:"Overview",analytics:"Analytics",review:"Review inbox",transactions:"All transactions",import:"Import statements",balances:"Loans & outstandings",settings:"Settings",trash:"Trash"};
  const sub={overview:`${esc(p.name)} cycle at a glance.`,analytics:`Spending trends and forecast for your ${esc(p.name)} cycle.`,review:"Review imported entries before they count toward spending.",transactions:"Approved transactions across your ledger.",import:"Choose a registered account to import a statement, or record an entry manually.",balances:"See what you owe and what is owed to you.",settings:"Manage payment methods, balances, spending categories, and cycles.",trash:"Restore entries or delete them permanently."};
  updateShell(`<div class="shell"><a class="skip-link" href="#ledger-main">Skip to content</a><aside class="side"><div class="brand"><span class="brandmark">${ledgerIcon("brand")}</span>Pocket Ledger</div><nav class="nav" aria-label="Ledger">${nav.map(([id,label])=>`<button class="${state.page===id?"active":""}" ${state.page===id?'aria-current="page"':""} data-page="${id}">${ledgerIcon(id)}${label}${id==="review"&&reviewCount?'<span class="count">'+reviewCount+"</span>":""}</button>`).join("")}</nav><div class="sidebottom">Local ledger</div></aside>
    <main class="main" id="ledger-main" data-view="${state.page}" data-period="${p.start}" tabindex="-1"><header class="top"><div><h1>${title[state.page]}</h1><p class="sub">${sub[state.page]}</p></div><div class="topactions">
    ${(isDashboard||state.page==="review")&&state.asOf&&!state.error?`
      ${state.page==="review"?`<span class="inbox-status review-status ${reviewCount?"inbox-pending":"inbox-clear"}" role="status">${ledgerIcon(reviewCount?"review":"check")} ${reviewCount?`${reviewCount} awaiting review`:"Inbox clear"}</span>`:
      `<button class="btn inbox-status ${reviewCount?"inbox-pending":"inbox-clear"}" data-page="review">${ledgerIcon(reviewCount?"review":"check")} ${reviewCount?`${reviewCount} awaiting review`:"Inbox clear"}</button>`}`:""}
    ${state.page==="transactions"?`<button class="btn" data-export>${ledgerIcon("export")} Export visible</button>`:""}
    ${state.page==="trash"?`<span class="trash-count numeric">${state.trash.length} ${state.trash.length===1?"entry":"entries"}</span><button class="btn reset-danger" data-empty-trash ${state.trashBusy||!state.trash.length?"disabled":""}>${ledgerIcon("trash")} Empty trash</button>`:""}
    ${state.page==="import"?`<button class="btn" data-page="settings" data-open-accounts>${ledgerIcon("bank")} Manage accounts</button>`:""}
    ${state.page==="settings"?settingsHeaderAction():state.page==="balances"?`<button class="btn primary" data-balance-action="owed-to-you">${ledgerIcon("add")} Add a balance</button>`:!["import","trash"].includes(state.page)?`<button class="btn primary" data-page="import">${ledgerIcon("add")} Import</button>`:""}
    ${showCycle&&state.page!=="transactions"?cycleControls(p):""}</div></header>
    ${state.error?`<div class="notice warn load-error" role="alert"><span>${esc(state.error)}</span>
      ${state.needsSignIn?'<a href="/signin-with-chatgpt?return_to=%2F">Sign in</a>':'<button class="btn" data-retry-ledger>Try again</button>'}</div>`:""}
    ${showCycle&&state.page!=="review"&&p.gap?cycleGapNotice(p.gap):""}
    ${state.page==="overview"?dashboardView(p):""}
    ${state.page==="analytics"?analyticsView(p):""}
    ${state.page==="review"?reviewView(p,visible,reviewCount):""}
    ${state.page==="transactions"?transactionsView(p,visible,state.allDates?state.rows:inCycle):""}
    ${state.page==="settings"?settingsView():""}
    ${state.page==="trash"?trashView():""}
    ${state.page==="balances"?balancesView():""}
    ${state.page==="import"?importView():""}
    ${ledgerFooter}
    </main><nav class="mobilebar" aria-label="Ledger">${nav.map(([id,label])=>`<button class="${state.page===id?"active":""}" ${state.page===id?'aria-current="page"':""} data-page="${id}" aria-label="${label}">${ledgerIcon(id)}${id==="transactions"?"Activity":id==="balances"?"Owed":label.split(" ")[0]}${id==="review"&&reviewCount?" ("+reviewCount+")":""}</button>`).join("")}</nav></div>`);
  syncAccountAnimation();
  if(state.edit)renderEdit();
}
root.addEventListener("click",async e=>{
  const settingsTab=e.target.closest("[data-settings-tab]");
  if(settingsTab){state.settingsTab=settingsTab.dataset.settingsTab;render();return;}
  const settingsItem=e.target.closest("[data-settings-item],[data-settings-new],[data-settings-default]");
  if(settingsItem){
    const tab=selectedSettingsTab();
    (state.settingsSelection??={})[tab]=settingsItem.hasAttribute("data-settings-default")?null:settingsItem.dataset.settingsItem??"";
    render();
    root.querySelector('#settings-editor-name,#settings-editor form[data-settings="rename-merchant"] input[name="name"]')?.focus();
    return;
  }
  const colorChoice=e.target.closest("[data-pick-color]");
  if(colorChoice){
    const color=colorChoice.form.elements.color;
    color.value=colorChoice.dataset.pickColor;
    color.dispatchEvent(new Event("input",{bubbles:true}));
    return;
  }
  const removePayment=e.target.closest("[data-remove-payment]");
  if(removePayment){
    const name=removePayment.dataset.removePayment;
    if(removePayment.form.dataset.saving)return;
    if((state.account===name&&(state.busy||state.reading||state.pending.length||state.ocrError))||
      (state.manualSaving&&state.manualDraft?.account===name)){
      notify("This payment method has an import or entry in progress.");
      return;
    }
    if(!await confirmLedgerAction({title:`Remove ${name}?`,message:"This removes the payment method and its saved settings.",
      action:"Remove account",danger:true,irreversible:true}))return;
    removePayment.disabled=true;
    try{
      await ledgerRequest("/api/settings","POST",{kind:"remove-payment",name,confirmation:"REMOVE"});
      if(state.account===name){resetImport();state.account="";state.accountType="";}
      if(state.manualDraft?.account===name)delete state.manualDraft.account;
      (state.settingsSelection??={}).accounts=undefined;
      await refresh();
      notify("Payment method removed");
    }catch(error){notify(error.message);}
    finally{removePayment.disabled=false;}
    return;
  }
  const balanceAction=e.target.closest("[data-balance-action]");
  if(balanceAction){
    const form=root.querySelector("[data-balance-form]");
    const {action,person,amount}=form.elements;
    const name=balanceAction.dataset.balancePerson||"";
    const next=balanceAction.dataset.balanceAction;
    if(name!==person.value||next!==action.value)amount.value="";
    action.value=next;
    person.value=name;
    form.querySelector("[data-submit-balance]").textContent=balanceActions[next].button;
    form.closest("section").scrollIntoView({block:"nearest"});
    (name?amount:action).focus({preventScroll:true});
    return;
  }
  if(e.target.id==="trash-clear-filters"){
    state.trashFilters={...emptyTrashFilters};
    state.trashSelection.clear();
    state.trashPage=0;
    render();
    root.querySelector("#trash-search")?.focus();
    return;
  }
  const trashPageButton=e.target.closest("[data-trash-page]");
  if(trashPageButton&&!state.trashBusy){
    const lastPage=lastTrashPage(visibleTrash().length);
    state.trashPage=Math.min(lastPage,Math.max(0,Math.min(state.trashPage||0,lastPage)+Number(trashPageButton.dataset.trashPage)));
    render();
    return;
  }
  if(e.target.id==="trash-select-all"||e.target.id==="trash-clear-selection"){
    state.trashSelection=new Set(e.target.id==="trash-select-all"?visibleTrash().map(item=>item.id):[]);
    render();
    root.querySelector(e.target.id==="trash-select-all"?"#trash-clear-selection":"#trash-select-all")?.focus();
    return;
  }
  const restore=e.target.closest("[data-restore-entry],[data-restore-selected]");
  const purge=e.target.closest("[data-purge-entry],[data-purge-selected],[data-empty-trash]");
  if((restore||purge)&&!state.trashBusy){
    const empty=purge?.hasAttribute("data-empty-trash");
    const id=restore?.dataset.restoreEntry||purge?.dataset.purgeEntry;
    const ids=id?[id]:(empty?state.trash:visibleTrash().filter(item=>state.trashSelection.has(item.id))).map(item=>item.id);
    if(!ids.length)return;
    if(purge&&!await confirmLedgerAction({
      title:empty?"Empty Trash permanently?":ids.length===1?"Delete this entry permanently?":`Delete ${ids.length} entries permanently?`,
      message:empty?`This will permanently delete all ${ids.length} entries in Trash, including entries outside the current filters.`:ids.length===1?"The transaction and its Trash reason will be removed.":"The selected transactions and their Trash reasons will be removed.",
      action:empty?"Empty trash":"Delete permanently",danger:true,irreversible:true,
    }))return;
    state.trashBusy=true;
    render();
    try{
      const selection=id?{id}:{ids};
      const result=await ledgerRequest("/api/transactions",purge?"DELETE":"POST",
        purge?{...selection,action:"purge-trashed",confirmation:"DELETE"}:{...selection,action:"restore-trashed"});
      const changedIds=id?[id]:result.changedIds;
      for(const changedId of changedIds)state.trashSelection.delete(changedId);
      await refresh();
      const count=changedIds.length, skipped=ids.length-count;
      const success=`${count} ${count===1?"entry":"entries"} ${purge?"permanently deleted":"restored"}`;
      const hint=purge?"Resolve linked refunds before deleting their purchases.":"Restore linked purchases first and check their refundable amounts.";
      notify(skipped?`${success}. ${skipped} skipped. ${hint}`:success);
    }catch(error){notify(error.message);}
    finally{state.trashBusy=false;render();}
    return;
  }
  if(e.target.closest("[data-skip-ocr]")&&state.ocrError&&!state.reading){
    const item=state.importQueue[state.importIndex];
    item.skipped=true;
    state.issues.push(item.file.name+" · skipped");
    state.ocrError="";state.canRetryWithWindows=false;state.importIndex++;
    if(state.importIndex<state.importQueue.length)await processImportQueue();
    else{finishImportQueue();render();}
    return;
  }
  if(e.target.closest("[data-apply-direction]")&&!state.reading&&!state.busy){
    const item=state.importQueue[state.importIndex];
    const rule=root.querySelector("#csv-direction-rule")?.value;
    if(!item?.directionMapping||!rule)return;
    item.directionRule=rule;
    await processImportQueue();
    root.querySelector("#csv-direction-rule,[data-save]")?.focus();
    return;
  }
  if(e.target.closest("[data-clear-review-filters]")){
    Object.assign(state,{reviewSearch:"",reviewAccount:"",reviewLow:false,reviewCycle:false,filter:"All"});
    state.selected.clear();render();return;
  }
  const retryOcr=e.target.closest("[data-retry-ocr]");
  if(retryOcr){await processImportQueue(retryOcr.dataset.retryOcr);return;}
  if(e.target.closest("[data-retry-ledger]")){
    const retry=e.target.closest("[data-retry-ledger]");
    retry.disabled=true;
    retry.textContent="Loading…";
    await refresh();
    return;
  }
  const chart=e.target.closest("[data-chart-day]");
  if(chart){
    state.chartDay=chart.dataset.chartDay;
    root.querySelector('[data-chart-day][aria-pressed="true"]')?.setAttribute("aria-pressed","false");
    chart.setAttribute("aria-pressed","true");
    root.querySelector("[data-chart-readout]").textContent=nice(state.chartDay)+" · "+fmt(Number(chart.dataset.chartValue));
    return;
  }
  const event=e.target.closest("[data-event-filter]");
  if(event){
    state.eventFilter=event.dataset.eventFilter===state.eventFilter?"":event.dataset.eventFilter;
    if(event.closest("[data-event-spending]"))state.eventSpendingOpen=true;
    if(state.eventFilter)state.filter="All";
    render();
    if(event.id==="transaction-clear-event")root.querySelector("#transaction-events-summary")?.focus();
    return;
  }
  if(e.target.closest("[data-select-visible]")){
    for(const row of visibleTransactions(cycle())){
      if(state.selected.size===100)break;
      state.selected.add(row.id);
    }
    render();return;
  }
  if(e.target.closest("[data-clear-selected]")){state.selected.clear();render();return;}
  if(e.target.closest("#review-select-mode")){
    state.reviewSelecting=!state.reviewSelecting;
    if(!state.reviewSelecting)state.selected.clear();
    render();return;
  }
  if(e.target.closest("#review-cycle-scope")){
    state.reviewCycle=!state.reviewCycle;
    state.selected.clear();
    render();return;
  }
  const reviewAction=e.target.closest("[data-approve-review],[data-trash-review],[data-approve-high],[data-bulk-approve],[data-bulk-discard]");
  if(reviewAction&&!state.bulkBusy){
    const single=reviewAction.dataset.approveReview||reviewAction.dataset.trashReview;
    const discard=reviewAction.matches("[data-trash-review],[data-bulk-discard]");
    const visible=visibleTransactions(cycle());
    const ids=single?[single]:reviewAction.matches("[data-approve-high]")?highConfidenceReview(visible).map(row=>row.id):[...state.selected];
    if(!ids.length)return;
    const next=single?remainingReviewOrder(single):[];
    const reason=discard?await confirmMoveToTrash(ids.length):null;
    if(discard&&!reason)return;
    state.bulkBusy=true;
    render();
    try{
      const payload=discard?(single?{id:single,reason}:{ids,reason}):{action:"approve-selected",ids};
      const result=await ledgerRequest("/api/transactions",discard?"DELETE":"POST",payload);
      if(!discard&&result.approved===ids.length)await animateReviewExit(ids);
      await refresh();
      const total=discard?(single?1:result.discarded):result.approved;
      notify(discard?`${total} moved to Trash${total<ids.length?` · ${ids.length-total} could not be moved`:""}`:
        `${total} ${total===1?"transaction":"transactions"} approved`);
    }catch(error){notify(error.message);}
    finally{
      state.bulkBusy=false;
      render();
      if(state.page==="review"&&single){
        const choices=new Map([...root.querySelectorAll("[data-approve-review]")].map(button=>[button.dataset.approveReview,button]));
        ([single,...next].map(id=>choices.get(id)).find(Boolean)||root.querySelector("#review-search"))?.focus();
      }
    }
    return;
  }
  const page=e.target.closest("[data-page]");if(page){
    if(page.hasAttribute("data-dashboard-review")){
      Object.assign(state,{reviewCycle:true,reviewSearch:"",reviewAccount:"",reviewLow:false});
      state.selected.clear();
    }
    if(page.dataset.page==="settings"&&(page.hasAttribute("data-open-accounts")||state.page==="import"||state.page==="overview"))state.settingsTab="accounts";
    state.page=page.dataset.page;state.filter="All";state.search="";state.eventFilter="";state.allDates=true;state.justApproved=null;render();return;
  }
  if(e.target.closest("[data-cycle-scope]")){state.allDates=!state.allDates;render();return;}
  if(e.target.closest("[data-clear-transaction-filters]")){
    Object.assign(state,{search:"",filter:"All",eventFilter:"",allDates:true});
    render();root.querySelector("#transaction-search")?.focus();return;
  }
  if(e.target.closest("[data-reset-import]")&&!state.busy&&!state.reading){resetImport();render();return;}
  const offset=e.target.closest("[data-offset]");if(offset){
    state.offset+=Number(offset.dataset.offset);
    if(state.page==="review"){state.reviewCycle=true;state.selected.clear();}
    render();return;
  }
  const filter=e.target.closest("[data-filter]");if(filter){state.filter=filter.dataset.filter;if(state.page==="review")state.selected.clear();render();return;}
  const edit=e.target.closest("[data-edit]");if(edit){
    state.edit=state.rows.find(t=>t.id===edit.dataset.edit);
    render();
    if(edit.hasAttribute("data-review-repayment")&&state.edit){
      const form=document.querySelector(".transaction-dialog[open] [data-edit-form]");
      form.elements.kind.value="reimbursement";
      updateEditForm(form);
      form.elements.settlement.focus();
    }
    return;
  }
  const remove=e.target.closest("[data-remove]");
  if(remove&&!state.busy){state.pending.splice(Number(remove.dataset.remove),1);render();return;}
  if(e.target.closest("[data-save]")){
    if(!selectedAccount()||!state.pending.length||state.busy||state.manualSaving||state.reading||(state.importQueue?.length||0)>(state.importIndex||0))return;
    state.busy=true;
    render();
    try {
      let inserted=0,duplicates=0;
      for(let i=0;i<state.pending.length;i+=300){
        const r=await fetch("/api/transactions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({rows:state.pending.slice(i,i+300)})});
        const j=await r.json();
        if(!r.ok)throw Error(j.error);
        inserted+=j.inserted;
        duplicates+=j.duplicates;
      }
      resetImport();
      state.page="review";
      await refresh();
      notify(`${inserted} saved · ${duplicates} duplicates skipped`);
    }catch(err){
      notify(err.message||"Import failed");
    }finally{
      state.busy=false;
      render();
    }
    return;
  }
  if(e.target.closest("[data-export]")){const rs=visibleTransactions(cycle());const csv=[["Date","Account","Description","Debit ID","Bill ID","Merchant","Event","Recurring bill","Linked transaction ID","Reference","Amount","Type","Category","Personal Share","Status","Note"],...rs.map(t=>[t.date,t.account,t.description,t.debit_id||"",t.bill_id||"",t.merchant||"",transactionEvent(t),t.recurring_bill_name||"",t.linked_transaction_id||"",t.reference||"",(t.amount/100).toFixed(2),t.kind,t.category,(t.personal_amount/100).toFixed(2),t.status,t.note])].map(row=>row.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(",")).join("\r\n");const u=URL.createObjectURL(new Blob([csv],{type:"text/csv"})),a=document.createElement("a");a.href=u;a.download="pocket-ledger-export.csv";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
});
root.addEventListener("input",e=>{
  const key=e.target.form?.dataset.importDraft;
  if(key){
    const draft=state[key]??={};
    draft[e.target.name]=e.target.value;
    delete draft.submissionId;
  }
  if(e.target.id==="trash-search"){
    state.trashFilters.search=e.target.value;
    state.trashSelection.clear();
    state.trashPage=0;
    render();
  }
  if(e.target.id==="transaction-search"){state.search=e.target.value;render();}
  if(e.target.id==="review-search"){state.reviewSearch=e.target.value;state.selected.clear();render();}
  if(e.target.id==="settings-merchant-search"){state.settingsMerchantSearch=e.target.value;render();}
});
root.addEventListener("dragover",e=>{
  const zone=e.target.closest("label.upload");
  if(!zone||!e.dataTransfer.types.includes("Files"))return;
  e.preventDefault();
  e.dataTransfer.dropEffect=state.busy?"none":"copy";
  zone.classList.toggle("dragging",!state.busy);
});
root.addEventListener("dragleave",e=>{
  const zone=e.target.closest("label.upload");
  if(zone&&!zone.contains(e.relatedTarget))zone.classList.remove("dragging");
});
root.addEventListener("drop",e=>{
  const zone=e.target.closest("label.upload");
  if(!zone||!e.dataTransfer.types.includes("Files"))return;
  e.preventDefault();
  zone.classList.remove("dragging");
  enqueueStatements([...e.dataTransfer.files]);
});
root.addEventListener("submit",async e=>{
  const form=e.target;
  const manual=form.id==="manual-entry-form";
  if(!manual&&form.id!=="screenshot-entry-form")return;
  e.preventDefault();
  if(state.busy||(manual?state.manualSaving:state.reading||!state.image||!selectedAccount()))return;
  const fields=form.elements;
  const draft=Object.assign(state[form.dataset.importDraft]??={},{
    date:fields.date.value,description:fields.description.value,amount:fields.amount.value,
    reference:fields.reference.value,direction:fields.direction.value,
  });
  const date=isoDate(draft.date),description=draft.description.trim(),value=amount(draft.amount),reference=draft.reference.trim();
  const error=form.querySelector(manual?"[data-manual-error]":"[data-screenshot-error]");
  if(!date||!description||!Number.isSafeInteger(value)||value<=0){
    const message="Enter a valid date, description, and positive amount.";
    if(manual)state.manualError=message;
    error.textContent=message;error.hidden=false;
    return;
  }
  const credit=draft.direction==="C",signed=credit?-value:value;
  if(!manual){
    const source=state.importQueue.find(item=>item.url===state.image)?.file.name||state.name;
    const key=screenshotKey(state.account,date,signed,description).slice(0,175);
    const existing=new Set(state.pending.map(row=>row.fingerprint));
    let occurrence=1;
    while(existing.has(key+"|"+occurrence))occurrence++;
    state.pending.push({account:state.account,accountType:state.accountType,source,sourceRow:state.pending.length+1,
      fingerprint:key+"|"+occurrence,date,description,reference,amount:signed,kind:credit?"income":"expense",
      category:credit?"Income or refund":"Uncategorized",status:"review",personalAmount:credit?0:value,confidence:"manual"});
    state.screenshotDraft={date,direction:draft.direction};
    render();notify("Added to statement preview");return;
  }
  draft.account=fields.account.value;
  draft.submissionId??=crypto.randomUUID();
  state.manualSaving=true;
  state.manualError="";
  render();
  try{
    await ledgerRequest("/api/transactions","POST",{action:"record-manual",submissionId:draft.submissionId,account:draft.account,date,description,reference,amount:signed});
    state.manualDraft={account:draft.account,date,direction:draft.direction};
    await refresh();
    notify("Transaction added to Review inbox");
  }catch(error){
    state.manualError=error.message;
  }finally{
    state.manualSaving=false;
    render();
  }
});
root.addEventListener("toggle",e=>{
  if(!root.contains(e.target))return;
  if(e.target.matches("[data-dashboard-entries]")&&e.target.open){
    const list=e.target.querySelector("[data-dashboard-entry-list]");
    if(!list.firstChild)list.innerHTML=dashboardEntries(cycle(),e.target.dataset.dashboardEntries);
  }
  if(e.target.matches("[data-event-spending]"))state.eventSpendingOpen=e.target.open;
  if(e.target.matches("[data-top-merchants]"))state.topMerchantsOpen=e.target.open;
  if(e.target.matches("[data-balance-history]")){
    const open=state.openBalanceHistories??=new Set();
    const key=e.target.dataset.balanceHistory;
    if(e.target.open)open.add(key);
    else open.delete(key);
  }
},true);
root.addEventListener("change",async e=>{
  if(e.target.id==="ledger-theme"){window.setLedgerTheme(e.target.value);return;}
  if(e.target.id==="csv-direction-rule"){
    root.querySelector("[data-apply-direction]").disabled=!e.target.value;
    return;
  }
  if(e.target.id==="file"){
    const files=[...e.target.files];
    e.target.value="";
    await enqueueStatements(files);
    return;
  }
  if(e.target.matches("[data-trash-filter]")){
    state.trashFilters[e.target.dataset.trashFilter]=e.target.value;
    state.trashSelection.clear();
    state.trashPage=0;
    render();
    return;
  }
  if(e.target.matches("[data-select-trash]")){
    const id=e.target.dataset.selectTrash;
    if(e.target.checked)state.trashSelection.add(id);
    else state.trashSelection.delete(id);
    render();
    return;
  }
  if(e.target.matches("[data-preview-amount]")){
    const row=state.pending[Number(e.target.dataset.previewAmount)];
    if(!row||state.busy||state.reading)return;
    const entered=amount(e.target.value);
    if(!Number.isSafeInteger(entered)||entered<=0){
      notify("Enter a valid amount greater than zero.");
    }else{
      const corrected=Math.sign(row.amount)*entered;
      if(corrected!==row.amount){
        if(row.confidence?.startsWith("ocr")){
          const occurrence=row.fingerprint.match(/\|(\d+)$/)?.[1]||"1";
          const fingerprint=screenshotKey(row.account,row.date,corrected,row.description).slice(0,175)+"|"+occurrence;
          if(state.pending.some(item=>item!==row&&item.fingerprint===fingerprint)){
            notify("That amount matches another preview row.");
            e.target.value=(Math.abs(row.amount)/100).toFixed(2);
            return;
          }
          row.fingerprint=fingerprint;
          row.confidence="ocr-corrected";
          const badge=e.target.closest("tr")?.querySelector(".ocr-confidence");
          if(badge)badge.replaceWith(document.createTextNode("review"));
          e.target.closest("tr")?.classList.remove("ocr-low");
        }
        row.amount=corrected;
        row.personalAmount=row.kind==="expense"?corrected:0;
      }
    }
    e.target.value=(Math.abs(row.amount)/100).toFixed(2);
    return;
  }
  if(e.target.id==="review-account"||e.target.id==="review-low"||e.target.id==="review-sort"){
    if(e.target.id==="review-sort")state.reviewSort=e.target.value;
    else{
      if(e.target.id==="review-account")state.reviewAccount=e.target.value;
      else state.reviewLow=e.target.checked;
      state.selected.clear();
    }
    render();return;
  }
  if(e.target.id==="screenshot-preview"){
    const image=state.importQueue?.[Number(e.target.value)];
    if(image){state.image=image.url;render();}
    return;
  }
  if(e.target.matches("[data-select-review]")){
    const id=e.target.dataset.selectReview;
    if(!e.target.checked)state.selected.delete(id);
    else if(state.selected.size<100)state.selected.add(id);
    else notify("Select up to 100 transactions at a time.");
    render();
    return;
  }
  if(e.target.id==="savedPayment"){
    if(state.busy||state.reading||state.pending.length||state.ocrError)return;
    const payment=statementAccounts().find(item=>item.name===e.target.value);
    resetImport();
    state.account=payment?.name||"";
    state.accountType=payment?.account_type||"";
    render();
    return;
  }
});
bindLedgerControls();
refresh();
