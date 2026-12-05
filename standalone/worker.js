const HTML = __HTML__;
const CSS = __CSS__;
const JS = __JS__;
const LEGAL_HTML = __LEGAL_HTML__;
const kinds = new Set(["expense","income","transfer","refund","reward","investment","reimbursement"]);
const statuses = new Set(["review","approved"]);
const accountTypes = new Set(["bank","card","cash","wallet"]);
const ledgerTables = ["transactions","merchant_aliases","merchants","outstanding_entries","recurring_bills","ledger_cycles","ledger_settings"];
const trashReasons = new Set(["Duplicate entry","OCR or import error","Wrong account","Non-transaction row","Other"]);
const bankKinds = new Set(["","savings","current","other"]);
const outstandingSigns=new Map([["owed-to-you",1],["you-owe",-1],["received",-1],["paid",1]]);
const reply = (data, status=200) => new Response(JSON.stringify(data), { status, headers:{ "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" } });
const file = (body,type,cache="public, max-age=300")=>new Response(body,{headers:{
  "Content-Type":type,"Cache-Control":cache,"X-Content-Type-Options":"nosniff",
}});
const num = x => typeof x === "number" && Number.isSafeInteger(x) ? x : null;
const label = (value, max = 80) => typeof value === "string" && value.trim().length <= max ? value.trim() : "";
const validDate = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
};
const utcToday = () => new Date().toISOString().slice(0,10);
const merchantPattern = description => description.normalize("NFKC").toLowerCase()
  .replace(/^(?:upi|pos|ecom)[\s/-]+/,"")
  .replace(/\b(?:ref(?:erence)?|rrn|txn|utr)\s*(?:no\.?\s*)?[:#-]?\s*[a-z0-9-]*\d[a-z0-9-]*/g," ")
  .replace(/\b\d{5,}\b/g," ").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const billId = (merchantId,transactionId) => `BILL-${merchantId.slice(0,8).toUpperCase()}-${transactionId}`;
const placeholderName = id => `Merchant ${id.slice(0,8).toUpperCase()}`;
const merchantStem = pattern => pattern.replace(/(?<=\p{L}{5})\s*\d{3,}$/u,"").trim();

function merchantSimilarity(left,right) {
  const a=merchantStem(left);
  const b=merchantStem(right);
  if(a===b&&a.length>=5)return 97;
  const length=Math.max(a.length,b.length);
  if(length<10||length>120||Math.abs(a.length-b.length)>1||/\d/.test(a+b)||
      a.split(" ").length!==b.split(" ").length)return 0;
  const shorter=a.length<=b.length?a:b;
  const longer=a.length<=b.length?b:a;
  let differences=0;
  for(let i=0,j=0;i<shorter.length;i++,j++){
    if(shorter[i]===longer[j])continue;
    if(++differences>1)return 0;
    if(shorter.length<longer.length)i--;
  }
  return Math.round((1-1/length)*100);
}

async function bestMerchantMatch(db,userId,pattern) {
  const {results}=await db.prepare(`SELECT a.merchant_id AS id,a.pattern FROM merchant_aliases a
    WHERE a.user_id=? AND a.inferred=0
    UNION ALL SELECT id,name AS pattern FROM merchants WHERE user_id=?`).bind(userId,userId).all();
  const scores=new Map();
  for(const candidate of results){
    if(candidate.pattern===placeholderName(candidate.id))continue;
    const score=merchantSimilarity(pattern,merchantPattern(candidate.pattern));
    if(score>=90&&score>(scores.get(candidate.id)||0))scores.set(candidate.id,score);
  }
  const [first,second]=[...scores].sort((a,b)=>b[1]-a[1]);
  if(!first||(second&&first[1]-second[1]<5))return null;
  return {id:first[0],score:first[1]};
}

async function resolveMerchant(db,userId,description,tag,explicit=false) {
  const pattern=merchantPattern(description)||description.trim().toLowerCase();
  const match=await db.prepare(`SELECT m.id,m.name,a.inferred FROM merchant_aliases a
    JOIN merchants m ON m.id=a.merchant_id AND m.user_id=a.user_id WHERE a.user_id=? AND a.pattern=?`)
    .bind(userId,pattern).first();
  const guessed=match&&match.name===placeholderName(match.id);
  if(match&&(!tag||match.name.toLowerCase()===tag.toLowerCase()||(!explicit&&(!guessed||match.inferred)))) {
    return {id:match.id,score:explicit?null:(match.inferred||100)};
  }
  if(guessed&&tag){
    const renamed=await db.prepare("UPDATE OR IGNORE merchants SET name=? WHERE user_id=? AND id=? AND name=?")
      .bind(tag,userId,match.id,match.name).run();
    if(renamed.meta.changes)return {id:match.id,score:null};
  }
  const named=tag&&await db.prepare("SELECT id FROM merchants WHERE user_id=? AND name=?").bind(userId,tag).first();
  if(!match&&!named&&!explicit){
    const similar=await bestMerchantMatch(db,userId,pattern);
    if(similar){
      await db.prepare("INSERT OR IGNORE INTO merchant_aliases (user_id,pattern,merchant_id,inferred) VALUES (?,?,?,?)")
        .bind(userId,pattern,similar.id,similar.score).run();
      const saved=await db.prepare("SELECT merchant_id,inferred FROM merchant_aliases WHERE user_id=? AND pattern=?").bind(userId,pattern).first();
      return {id:saved.merchant_id,score:saved.inferred||100};
    }
  }
  const proposedId=crypto.randomUUID();
  const name=tag||placeholderName(proposedId);
  await db.prepare("INSERT OR IGNORE INTO merchants (id,user_id,name) VALUES (?,?,?)").bind(proposedId,userId,name).run();
  const merchant=await db.prepare("SELECT id FROM merchants WHERE user_id=? AND name=?").bind(userId,name).first();
  await db.prepare(`INSERT INTO merchant_aliases (user_id,pattern,merchant_id) VALUES (?,?,?)
    ON CONFLICT(user_id,pattern) DO UPDATE SET merchant_id=excluded.merchant_id,inferred=0 WHERE ?`)
    .bind(userId,pattern,merchant.id,explicit||guessed?1:0).run();
  return {id:(await db.prepare("SELECT merchant_id FROM merchant_aliases WHERE user_id=? AND pattern=?").bind(userId,pattern).first()).merchant_id,score:null};
}

async function approveSelected(db,userId,ids) {
  if(!Array.isArray(ids)||ids.length<1||ids.length>100||ids.some(id=>typeof id!=="string"||!id||id.length>100)) {
    return reply({error:"Select up to 100 transactions to approve at once."},400);
  }
  const {results}=await db.prepare(`SELECT id,amount,description,merchant,merchant_id FROM transactions
    WHERE user_id=? AND status='review' AND id IN (SELECT value FROM json_each(?))`).bind(userId,JSON.stringify(ids)).all();
  const updates=[];
  for(const row of results){
    const match=row.amount>0&&!row.merchant_id?await resolveMerchant(db,userId,row.description,label(row.merchant)):null;
    const merchant=row.merchant_id||match?.id||null;
    updates.push({id:row.id,merchant,bill:merchant?billId(merchant,row.id):null,score:match?.score??null});
  }
  const result=await db.prepare(`WITH selected AS (
    SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.merchant') AS merchant,json_extract(value,'$.bill') AS bill,json_extract(value,'$.score') AS score
    FROM json_each(?)
  ) UPDATE transactions SET status='approved',merchant_id=COALESCE(merchant_id,(SELECT merchant FROM selected WHERE selected.id=transactions.id)),
    bill_id=COALESCE(bill_id,(SELECT bill FROM selected WHERE selected.id=transactions.id)),
    merchant_match_score=COALESCE(merchant_match_score,(SELECT score FROM selected WHERE selected.id=transactions.id))
    WHERE user_id=? AND status='review' AND id IN (SELECT id FROM selected)`).bind(JSON.stringify(updates),userId).run();
  return reply({approved:result.meta.changes});
}

function restoreTrashedStatement(db,userId,id){
  return db.prepare(`UPDATE transactions SET status=COALESCE(pre_trash_status,'review'),
    pre_trash_status=NULL,trash_reason=NULL,trashed_at=NULL
    WHERE user_id=? AND id=? AND status='discarded' AND (linked_transaction_id IS NULL OR EXISTS (
      SELECT 1 FROM transactions purchase WHERE purchase.user_id=transactions.user_id
        AND purchase.id=transactions.linked_transaction_id AND purchase.status='approved'
        AND purchase.amount>=ABS(transactions.amount)+COALESCE((
          SELECT SUM(ABS(refund.amount)) FROM transactions refund
          WHERE refund.user_id=transactions.user_id AND refund.linked_transaction_id=purchase.id
            AND refund.status<>'discarded'
        ),0)
    ))`).bind(userId,id);
}

function purgeTrashedStatement(db,userId,id){
  return db.prepare(`DELETE FROM transactions WHERE user_id=? AND id=? AND status='discarded'
      AND NOT EXISTS (SELECT 1 FROM transactions linked WHERE linked.user_id=transactions.user_id AND linked.linked_transaction_id=transactions.id)`)
    .bind(userId,id);
}

async function updateTrashedTransactions(db,userId,input){
  const purge=input.action==="purge-trashed";
  if(purge&&input.confirmation!=="DELETE")return reply({error:"Confirm permanent deletion."},400);
  const bulk=input.ids!==undefined;
  const ids=bulk?input.ids:[input.id];
  if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=="string"||!id||id.length>100)){
    return reply({error:"Select valid Trash entries."},400);
  }
  const statement=purge?purgeTrashedStatement:restoreTrashedStatement;
  if(!bulk){
    const result=await statement(db,userId,input.id).run();
    return result.meta.changes?reply({ok:true}):reply({error:purge
      ?"This entry is unavailable or still has linked refunds. Remove those links or delete the trashed refunds first."
      :"Could not restore the entry. For a linked refund, restore the purchase first and check its remaining refundable amount."},409);
  }
  // Restore purchases before their refunds. Purge refunds before their purchases.
  const selected=await db.prepare(`SELECT id FROM transactions WHERE user_id=? AND status='discarded'
    AND id IN (SELECT value FROM json_each(?))
    ORDER BY (linked_transaction_id IS NULL)=? DESC,created_at,id`).bind(userId,JSON.stringify(ids),purge?0:1).all();
  const rows=selected.results;
  const results=rows.length?await db.batch(rows.map(({id})=>statement(db,userId,id))):[];
  return reply({changedIds:rows.filter((_,index)=>results[index].meta.changes).map(({id})=>id)});
}

async function trashTransactions(db,userId,input){
  if(input.action==="purge-trashed")return await updateTrashedTransactions(db,userId,input);
  const bulk=input.ids!==undefined;
  const ids=bulk?input.ids:[input.id];
  if(!Array.isArray(ids)||ids.length<1||ids.length>100||ids.some(id=>typeof id!=="string"||!id||id.length>100)){
    return reply({error:"Select up to 100 entries to move to Trash."},400);
  }
  if(input.reason!==undefined&&!trashReasons.has(input.reason))return reply({error:"Choose a preset reason."},400);
  const result=await db.prepare(`UPDATE transactions SET pre_trash_status=status,status='discarded',trash_reason=?,trashed_at=?
    WHERE user_id=? AND (status='review' OR (?=0 AND status='approved'))
    AND id IN (SELECT value FROM json_each(?))
    AND NOT EXISTS (SELECT 1 FROM transactions linked WHERE linked.user_id=transactions.user_id
      AND linked.linked_transaction_id=transactions.id AND linked.status<>'discarded')`)
    .bind(input.reason||null,Date.now(),userId,bulk||input.reason===undefined?1:0,JSON.stringify(ids)).run();
  if(bulk)return reply({discarded:result.meta.changes});
  return result.meta.changes?reply({ok:true}):reply({error:"The entry is unavailable or has linked refunds. Remove those links or move the refunds to Trash first."},409);
}
const accountBalanceSql = `CASE WHEN s.opening_date <= ? THEN s.opening_balance +
  (CASE WHEN s.account_type='card' THEN 1 ELSE -1 END) * COALESCE((
    SELECT SUM(t.amount) FROM transactions t
    WHERE t.user_id=s.user_id AND t.account COLLATE NOCASE=s.name AND t.account_type=s.account_type
      AND t.status IN ('review','approved') AND t.date BETWEEN s.opening_date AND ?
  ),0) END`;

async function renameMerchant(db,userId,input,name) {
  if(!name||typeof input.id!=="string")return reply({error:"Enter a merchant name."},400);
  const source=await db.prepare("SELECT name FROM merchants WHERE user_id=? AND id=?").bind(userId,input.id).first();
  if(!source)return reply({error:"Merchant mapping is no longer available."},404);
  const target=await db.prepare("SELECT id,name FROM merchants WHERE user_id=? AND name=? AND id<>?")
    .bind(userId,name,input.id).first();
  if(input.mergeInto!==undefined){
    if(!target||input.mergeInto!==target.id||input.sourceName!==source.name||input.confirmation!=="MERGE"){
      return reply({error:"The merchant mappings changed. Select Save name to review the merge again."},409);
    }
    const guard="EXISTS (SELECT 1 FROM merchants WHERE user_id=? AND id=? AND name=?) AND EXISTS (SELECT 1 FROM merchants WHERE user_id=? AND id=? AND name=?)";
    const guardValues=[userId,target.id,target.name,userId,input.id,source.name];
    const result=await db.batch([
      db.prepare(`UPDATE transactions SET merchant_id=? WHERE user_id=? AND merchant_id=? AND ${guard}`).bind(target.id,userId,input.id,...guardValues),
      db.prepare(`UPDATE merchant_aliases SET merchant_id=? WHERE user_id=? AND merchant_id=? AND ${guard}`).bind(target.id,userId,input.id,...guardValues),
      db.prepare(`UPDATE merchants SET categories=(
        SELECT json_group_array(value) FROM (
          SELECT value COLLATE NOCASE AS value FROM json_each(merchants.categories)
          UNION SELECT value COLLATE NOCASE AS value FROM merchants source, json_each(source.categories)
          WHERE source.user_id=? AND source.id=?
        )
      ) WHERE user_id=? AND id=? AND ${guard}`).bind(userId,input.id,userId,target.id,...guardValues),
      db.prepare(`DELETE FROM merchants WHERE user_id=? AND id=? AND ${guard}`).bind(userId,input.id,...guardValues),
    ]);
    return result.at(-1).meta.changes?reply({ok:true,merged:true},201):reply({error:"The merchant mappings changed. Try again."},409);
  }
  if(target)return reply({
    error:"That name already exists. Merging the merchants cannot be undone.",
    merge:{targetId:target.id,targetName:target.name,sourceName:source.name},
  },409);
  const result=await db.prepare("UPDATE OR IGNORE merchants SET name=? WHERE user_id=? AND id=?").bind(name,userId,input.id).run();
  return result.meta.changes?reply({ok:true},201):reply({error:"The merchant mappings changed. Try again."},409);
}

async function updatePayment(db,userId,input,name){
  const original=label(input.originalName);
  const {date=null,balance=null,color,bankKind=""}=input;
  if(!name||!original||typeof color!=="string"||!/^#[0-9a-f]{6}$/i.test(color)||!bankKinds.has(bankKind)||
    ((date!==null||balance!==null)&&(!validDate(date)||num(balance)===null))){
    return reply({error:"Enter a name and valid color. Provide both an opening date and balance, or leave both blank."},400);
  }
  const account=await db.prepare("SELECT name,account_type,import_key FROM ledger_settings WHERE user_id=? AND kind='payment' AND name=? COLLATE BINARY")
    .bind(userId,original).first();
  if(!account)return reply({error:"This payment method changed or is unavailable."},404);
  const renamed=account.name!==name;
  const importKey=renamed?(account.import_key||account.name):account.import_key;
  const update=db.prepare(`UPDATE OR IGNORE ledger_settings SET name=?,bank_account_kind=?,color=?,opening_date=?,opening_balance=?,import_key=?
    WHERE user_id=? AND kind='payment' AND name=? COLLATE BINARY
    AND NOT EXISTS (SELECT 1 FROM ledger_settings other WHERE other.user_id=? AND other.kind='payment'
      AND other.name<>? COLLATE NOCASE AND other.import_key=? COLLATE NOCASE)
    AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.user_id=? AND t.account=? COLLATE NOCASE AND t.account<>? COLLATE NOCASE)`)
    .bind(name,account.account_type==="bank"?bankKind||null:null,color.toLowerCase(),date,balance,importKey,userId,account.name,
      userId,account.name,name,userId,name,account.name);
  const renameReferences=table=>db.prepare(`UPDATE ${table} SET account=? WHERE user_id=? AND account=? COLLATE NOCASE
    AND EXISTS (SELECT 1 FROM ledger_settings WHERE user_id=? AND kind='payment' AND name=? COLLATE BINARY AND import_key=? COLLATE NOCASE)`)
    .bind(name,userId,account.name,userId,name,importKey);
  const result=renamed?(await db.batch([update,renameReferences("transactions"),renameReferences("recurring_bills")]))[0]:await update.run();
  return result.meta.changes?reply({ok:true}):reply({error:"This name is already in use or reserved by a payment method’s import history."},409);
}

async function saveSettings(db,userId,input) {
  const name = label(input.name);
  if(["category","category-details"].includes(input.kind)&&input.icon!==undefined&&input.icon!==""&&
    (typeof input.icon!=="string"||!Object.hasOwn(categoryIconPack,input.icon))){
    return reply({error:"Choose an icon from the category icon pack."},400);
  }
  if(input.kind==="update-payment")return await updatePayment(db,userId,input,name);
  if(input.kind==="remove-payment"){
    if(!name||input.confirmation!=="REMOVE")return reply({error:"Confirm removal of the payment method."},400);
    const result=await db.prepare(`DELETE FROM ledger_settings WHERE user_id=? AND kind='payment' AND name=? COLLATE BINARY
      AND NOT EXISTS (SELECT 1 FROM transactions WHERE user_id=? AND account=? COLLATE NOCASE)
      AND NOT EXISTS (SELECT 1 FROM recurring_bills WHERE user_id=? AND account=? COLLATE NOCASE)`).bind(userId,name,userId,name,userId,name).run();
    return result.meta.changes?reply({ok:true}):reply({error:"This account is unavailable or still has transactions or recurring bills."},409);
  }
  if (input.kind === "merchant-categories") {
    if(typeof input.id!=="string"||!Array.isArray(input.categories)||input.categories.length>100||
        input.categories.some(category=>!label(category)))return reply({error:"Choose valid merchant categories."},400);
    const unique=new Map(input.categories.map(category=>[category.trim().toLowerCase(),category.trim()]));
    const result=await db.prepare("UPDATE merchants SET categories=? WHERE user_id=? AND id=?")
      .bind(JSON.stringify([...unique.values()]),userId,input.id).run();
    if(!result.meta.changes)return reply({error:"Merchant mapping is no longer available."},404);
  } else if (input.kind === "bank-account-kind") {
    if(!name||!bankKinds.has(input.bankKind))return reply({error:"Choose a valid bank-account type."},400);
    const result=await db.prepare("UPDATE ledger_settings SET bank_account_kind=? WHERE user_id=? AND name=? AND kind='payment' AND account_type='bank'")
      .bind(input.bankKind||null,userId,name).run();
    if(!result.meta.changes)return reply({error:"Register the bank account first."},404);
  } else if (input.kind === "recurring-bill") {
    const matchText=label(input.matchText,120);
    const account=label(input.account);
    const active=input.active===0||input.active===false?0:1;
    if(!name||!matchText||!merchantPattern(matchText))return reply({error:"Enter a bill name and text to match."},400);
    if(account&&!await db.prepare("SELECT 1 FROM ledger_settings WHERE user_id=? AND kind='payment' AND name=?").bind(userId,account).first()){
      return reply({error:"Select a registered payment method."},400);
    }
    if(input.id){
      const result=await db.prepare("UPDATE OR IGNORE recurring_bills SET name=?,match_text=?,account=?,active=? WHERE user_id=? AND id=?")
        .bind(name,matchText,account||null,active,userId,input.id).run();
      if(!result.meta.changes)return reply({error:"Bill rule unavailable or its name is already in use."},409);
    }else{
      const result=await db.prepare("INSERT OR IGNORE INTO recurring_bills (id,user_id,name,match_text,account,active) VALUES (?,?,?,?,?,?)")
        .bind(crypto.randomUUID(),userId,name,matchText,account||null,active).run();
      if(!result.meta.changes)return reply({error:"A bill rule with that name already exists."},409);
    }
  } else if (input.kind === "category-details") {
    if(!name||typeof input.marker!=="string"||input.marker.trim().length>80||typeof input.color!=="string"||!/^#[0-9a-f]{6}$/i.test(input.color)){
      return reply({error:"Enter a valid category, marker, and color."},400);
    }
    await db.prepare(`INSERT INTO ledger_settings (user_id,kind,name,color,category_marker,category_icon) VALUES (?,'category',?,?,?,?)
      ON CONFLICT(user_id,kind,name) DO UPDATE SET color=excluded.color,category_marker=excluded.category_marker,
        category_icon=CASE WHEN ? THEN excluded.category_icon ELSE ledger_settings.category_icon END`)
      .bind(userId,name,input.color.toLowerCase(),input.marker.trim()||null,input.icon||null,Number(input.icon!==undefined)).run();
  } else if (input.kind === "category-marker") {
    if(!name||typeof input.marker!=="string"||input.marker.trim().length>80)return reply({error:"Enter a category and an optional marker."},400);
    await db.prepare(`INSERT INTO ledger_settings (user_id,kind,name,category_marker) VALUES (?,'category',?,?)
      ON CONFLICT(user_id,kind,name) DO UPDATE SET category_marker=excluded.category_marker`)
      .bind(userId,name,input.marker.trim()||null).run();
  } else if (input.kind === "account-color" || input.kind === "category-color") {
    if(!name||typeof input.color!=="string"||!/^#[0-9a-f]{6}$/i.test(input.color))return reply({error:"Choose a valid color."},400);
    const color=input.color.toLowerCase();
    if(input.kind==="category-color"){
      await db.prepare(`INSERT INTO ledger_settings (user_id,kind,name,color) VALUES (?,'category',?,?)
        ON CONFLICT(user_id,kind,name) DO UPDATE SET color=excluded.color`).bind(userId,name,color).run();
    }else{
      const result=await db.prepare("UPDATE ledger_settings SET color=? WHERE user_id=? AND kind='payment' AND name=?").bind(color,userId,name).run();
      if(!result.meta.changes)return reply({error:"Register this payment method first."},404);
    }
  } else if (input.kind === "rename-merchant") {
    return await renameMerchant(db,userId,input,name);
  } else if (input.kind === "active-cycle") {
    if (input.name !== "" && (!name || !await db.prepare("SELECT 1 FROM ledger_cycles WHERE user_id=? AND name=?").bind(userId,name).first())) {
      return reply({error:"Choose a saved cycle."},400);
    }
    await db.prepare("UPDATE ledger_cycles SET active=(name=?) WHERE user_id=?").bind(name,userId).run();
  } else if (input.kind === "cycle") {
    const {startDay,endDay=null,endMonth=null}=input;
    const validDay=day=>Number.isInteger(day)&&day>=1&&day<=31;
    const legacy=endDay===null&&endMonth===null;
    if(!name||!validDay(startDay)||(!legacy&&(!validDay(endDay)||![0,1].includes(endMonth)||(endMonth===0&&endDay<startDay)))) {
      return reply({error:"Choose start and end days from 1 to 31. The end must be on or after the start."},400);
    }
    await db.prepare(`INSERT INTO ledger_cycles (user_id,name,start_day,end_day,end_month) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id,name) DO UPDATE SET start_day=excluded.start_day,end_day=excluded.end_day,end_month=excluded.end_month`)
      .bind(userId,name,startDay,endDay,endMonth).run();
  } else if (input.kind === "opening-balance") {
    if (!name || !validDate(input.date) || num(input.balance)===null) return reply({error:"Enter a valid date and balance."},400);
    const result = await db.prepare("UPDATE ledger_settings SET opening_date=?,opening_balance=? WHERE user_id=? AND kind='payment' AND name=?")
      .bind(input.date,input.balance,userId,name).run();
    if (!result.meta.changes) return reply({error:"Register this payment method first."},404);
  } else {
    if (!name || !["category","payment"].includes(input.kind) ||
        (input.kind === "payment" && !accountTypes.has(input.accountType))) return reply({error:"Enter a name and valid type."},400);
    const bankKind=input.accountType==="bank"&&bankKinds.has(input.bankKind)?input.bankKind||null:null;
    if(input.color!==undefined&&(typeof input.color!=="string"||!/^#[0-9a-f]{6}$/i.test(input.color)))return reply({error:"Choose a valid color."},400);
    if(input.kind==="category"&&input.marker!==undefined&&(typeof input.marker!=="string"||input.marker.trim().length>80))return reply({error:"Enter a valid category marker."},400);
    const result = await db.prepare(`INSERT OR IGNORE INTO ledger_settings (user_id,kind,name,account_type,bank_account_kind,color,category_marker,category_icon)
      SELECT ?,?,?,?,?,?,?,? WHERE ?<>'payment' OR NOT EXISTS (
        SELECT 1 FROM ledger_settings WHERE user_id=? AND kind='payment' AND import_key=? COLLATE NOCASE)`)
      .bind(userId,input.kind,name,input.kind==="payment"?input.accountType:null,bankKind,input.color?.toLowerCase()||null,
        input.kind==="category"?input.marker?.trim()||null:null,input.kind==="category"?input.icon||null:null,input.kind,userId,name).run();
    if (!result.meta.changes) return reply({error:"That name already exists."},409);
  }
  return reply({ok:true},201);
}

async function addBalanceAdjustment(db,userId,input) {
  const name=label(input.name);
  const {date,actual,expected}=input;
  if (!name || !validDate(date) || num(actual)===null || num(expected)===null ||
      num(actual-expected)===null) return reply({error:"Enter a valid actual balance."},400);
  if (actual===expected) return reply({ok:true,adjusted:false});
  const delta=actual-expected;
  const result=await db.prepare(`WITH snapshot AS (
    SELECT s.name,s.account_type,${accountBalanceSql} AS current_balance
    FROM ledger_settings s WHERE s.user_id=? AND s.kind='payment' AND s.name=?
  ), correction AS (
    SELECT name,account_type,(CASE WHEN account_type='card' THEN 1 ELSE -1 END)*? AS amount
    FROM snapshot WHERE current_balance=?
  )
  INSERT INTO transactions (id,user_id,account,account_type,source,source_row,fingerprint,date,description,amount,category,kind,status,personal_amount,note,confidence,created_at)
  SELECT ?,?,name,account_type,'Balance adjustment',1,?,?,'Balance adjustment',amount,
    CASE WHEN amount>0 THEN 'Miscellaneous expense' ELSE 'Miscellaneous income' END,
    CASE WHEN amount>0 THEN 'expense' ELSE 'income' END,'approved',MAX(0,amount),?,'manual',?
  FROM correction`).bind(date,date,userId,name,delta,expected,crypto.randomUUID(),userId,
    "adjustment:"+crypto.randomUUID(),date,`Calculated ${expected/100}, actual ${actual/100}`,Date.now()).run();
  if (!result.meta.changes) return reply({error:"The calculated balance changed or is unavailable. Refresh and try again."},409);
  return reply({ok:true,adjusted:true},201);
}

function validateAllocations(input, rowAmount, kind) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 25 ||
      !["expense", "refund", "investment"].includes(kind)) throw Error("Invalid categories");
  let total = 0, personal = 0;
  const categories = new Set();
  const allocations = input.map(item => {
    const category = label(item?.category);
    const key = category.toLowerCase();
    if (!category || categories.has(key) || num(item.amount) === null || item.amount <= 0 ||
        !Array.isArray(item.shares) || item.shares.length > 25) throw Error("Use distinct categories and positive amounts.");
    categories.add(key);
    let owed = 0;
    const people = new Set();
    const shares = item.shares.map(share => {
      const person = label(share?.person);
      const personKey = person.toLowerCase();
      if (kind !== "expense" || rowAmount <= 0 || !person || people.has(personKey) ||
          num(share.amount) === null || share.amount <= 0) throw Error("Enter a different person and positive amount for each share in a category.");
      people.add(personKey);
      owed += share.amount;
      return {person, amount:share.amount};
    });
    if (owed > item.amount) throw Error("Amounts owed cannot exceed their category total.");
    total += item.amount;
    personal += item.amount - owed;
    return {category, amount:item.amount, shares};
  });
  if (total !== Math.abs(rowAmount)) throw Error("Category amounts must add up to the transaction total.");
  return {allocations, personal:kind === "investment" ? 0 : Math.sign(rowAmount) * personal};
}

async function ledgerOverview(db, userId, date) {
  const [settings, cycles, entries, linked, merchants, recurringBills] = await Promise.all([
    db.prepare(`SELECT s.kind,s.name,s.account_type,s.bank_account_kind,s.category_marker,s.category_icon,s.color,s.opening_date,s.opening_balance,s.import_key,${accountBalanceSql} AS current_balance
      FROM ledger_settings s WHERE s.user_id=? ORDER BY s.name COLLATE NOCASE`).bind(date,date,userId).all(),
    db.prepare("SELECT name,start_day,end_day,end_month,active FROM ledger_cycles WHERE user_id=? ORDER BY name").bind(userId).all(),
    db.prepare("SELECT id,person,amount,note,created_at,action FROM outstanding_entries WHERE user_id=? ORDER BY created_at DESC").bind(userId).all(),
    db.prepare("SELECT id,date,account,description,note,amount,allocations,settlement_person FROM transactions WHERE user_id=? AND status='approved' AND (settlement_person IS NOT NULL OR allocations IS NOT NULL)").bind(userId).all(),
    db.prepare("SELECT id,name,categories FROM merchants WHERE user_id=? ORDER BY name").bind(userId).all(),
    db.prepare("SELECT id,name,match_text,account,active FROM recurring_bills WHERE user_id=? ORDER BY name").bind(userId).all(),
  ]);
  const byPerson = new Map();
  const add = (person, activity) => {
    const key = person.toLowerCase();
    const current = byPerson.get(key) || {person, amount:0, activity:[]};
    current.amount += activity.amount;
    current.activity.push(activity);
    byPerson.set(key,current);
  };
  for (const {person,...entry} of entries.results) add(person,{...entry,source:"manual"});
  for (const row of linked.results) {
    const transaction={id:row.id,date:row.date,account:row.account,description:row.description,note:row.note};
    if (row.settlement_person) add(row.settlement_person,{...transaction,source:"repayment",amount:row.amount});
    for (const item of JSON.parse(row.allocations || "[]")) {
      for (const share of item.shares) add(share.person,{...transaction,source:"split",category:item.category,amount:share.amount});
    }
  }
  return {
    settings:settings.results,
    cycles:cycles.results,
    merchants:merchants.results.map(item=>({...item,categories:JSON.parse(item.categories)})),
    recurringBills:recurringBills.results,
    outstandingEntries:entries.results,
    balances:[...byPerson.values()].sort((a,b)=>a.person.localeCompare(b.person)),
  };
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") return file(HTML,"text/html; charset=utf-8","no-store");
    if (Object.hasOwn(LEGAL_HTML,url.pathname)&&["GET","HEAD"].includes(request.method)) {
      return file(LEGAL_HTML[url.pathname],"text/html; charset=utf-8","no-cache");
    }
    if (url.pathname === "/style.css") return file(CSS, "text/css; charset=utf-8");
    if (url.pathname === "/app.js") return file(JS, "application/javascript; charset=utf-8");
    if (!["/api/transactions","/api/settings","/api/balances","/api/account-adjustments","/api/reset"].includes(url.pathname)) return new Response("Not found", { status:404 });
    const userId = request.headers.get("oai-authenticated-user-id");
    if (!userId) return reply({error:"Sign in to your private Site"},401);
    if (!env.DB) return reply({error:"Database is not connected"},503);
    try {
      if (url.pathname !== "/api/transactions") {
        if (request.method !== "POST") return reply({error:"Method not allowed"},405);
        if (url.pathname==="/api/reset"&&!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")||"")) {
          return reply({error:"Reset requires a JSON request."},415);
        }
        const input = await request.json().catch(()=>null);
        if (!input) return reply({error:"Invalid JSON"},400);
        if (url.pathname==="/api/reset") {
          if(input.confirmation!=="RESET")return reply({error:"Type RESET to confirm deletion."},400);
          await env.DB.batch(ledgerTables.map(table=>env.DB.prepare(`DELETE FROM ${table} WHERE user_id=?`).bind(userId)));
          return reply({ok:true});
        }
        if (url.pathname === "/api/settings") return await saveSettings(env.DB,userId,input);
        if (url.pathname === "/api/account-adjustments") return await addBalanceAdjustment(env.DB,userId,input);
        const person = label(input.person);
        const id = input.id == null ? crypto.randomUUID() : label(input.id);
        if (!person || num(input.amount) === null || !input.amount ||
            !id || typeof input.note !== "string" || input.note.length > 500) return reply({error:"Enter a person, amount and valid remarks."},400);
        if(input.action!==undefined&&outstandingSigns.get(input.action)!==Math.sign(input.amount)){
          return reply({error:"Choose the matching balance action."},400);
        }
        await env.DB.prepare("INSERT OR IGNORE INTO outstanding_entries (id,user_id,person,amount,note,created_at,action) VALUES (?,?,?,?,?,?,?)")
          .bind(JSON.stringify([userId,id]),userId,person,input.amount,input.note.trim(),Date.now(),input.action??null).run();
        return reply({ok:true},201);
      }
      if (request.method === "GET") {
        const [result, overview, trash] = await Promise.all([
          env.DB.prepare(`SELECT t.*,COALESCE(m.name,t.merchant) AS resolved_merchant,r.name AS recurring_bill_name,
            original.event_name AS linked_event, original.description AS linked_description
            FROM transactions t
            LEFT JOIN merchants m ON m.user_id=t.user_id AND m.id=t.merchant_id
            LEFT JOIN recurring_bills r ON r.user_id=t.user_id AND r.id=t.recurring_bill_id
            LEFT JOIN transactions original ON original.user_id=t.user_id AND original.id=t.linked_transaction_id
            WHERE t.user_id=? AND t.status<>'discarded' ORDER BY t.date DESC,t.created_at DESC LIMIT 10000`).bind(userId).all(),
          ledgerOverview(env.DB,userId,validDate(url.searchParams.get("asOf"))?url.searchParams.get("asOf"):utcToday()),
          env.DB.prepare(`SELECT id,description,date,amount,account,trash_reason,trashed_at,pre_trash_status
            FROM transactions WHERE user_id=? AND status='discarded' ORDER BY trashed_at DESC,created_at DESC`).bind(userId).all(),
        ]);
        return reply({transactions:(result.results || []).map(({resolved_merchant,...row})=>({...row,merchant:resolved_merchant,
          merchant_is_placeholder:!!row.merchant_id&&resolved_merchant===placeholderName(row.merchant_id),
          debit_id:row.amount>0?`DBT-${row.id}`:null,
          allocations:JSON.parse(row.allocations || "null"),
        })),trash:trash.results,...overview});
      }
      let input;
      try { input=await request.json(); } catch { return reply({error:"Invalid JSON"},400); }
      if (!input || typeof input!=="object") return reply({error:"Invalid JSON"},400);
      if (request.method === "POST") {
        if(input.action==="restore-trashed")return await updateTrashedTransactions(env.DB,userId,input);
        if(input.action==="approve-selected")return await approveSelected(env.DB,userId,input.ids);
        const manual=input.action==="record-manual";
        if (!manual&&(!Array.isArray(input.rows) || input.rows.length<1 || input.rows.length>500)) return reply({error:"Submit 1–500 rows"},400);
        let inserted=0;
        const paymentRows=(await env.DB.prepare("SELECT name,account_type FROM ledger_settings WHERE user_id=? AND kind='payment'").bind(userId).all()).results;
        const paymentMethods=new Map(paymentRows.map(item=>[item.name,item.account_type]));
        let rows=input.rows;
        if(manual){
          const {submissionId,account,date,description,reference,amount}=input;
          const accountType=paymentMethods.get(account);
          if(!accountTypes.has(accountType))return reply({error:"Choose a registered payment method."},400);
          if(typeof submissionId!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionId)||
            !validDate(date)||!label(description,500)||num(amount)===null||!amount||
            (reference!=null&&(typeof reference!=="string"||reference.length>180))){
            return reply({error:"Enter a valid date, description, and amount."},400);
          }
          rows=[{date,description,reference:reference?.trim(),amount,account,accountType,source:"Manual entry",sourceRow:1,
            fingerprint:"manual|"+submissionId.toLowerCase(),kind:amount>0?"expense":"income",status:"review",confidence:"manual",
            category:amount>0?"Uncategorized":"Income or refund",personalAmount:amount>0?amount:0}];
        }
        const rules=(await env.DB.prepare("SELECT id,account,match_text FROM recurring_bills WHERE user_id=? AND active=1 ORDER BY account IS NULL,length(match_text) DESC,name").bind(userId).all()).results
          .map(rule=>({...rule,pattern:merchantPattern(rule.match_text)})).filter(rule=>rule.pattern);
        const merchantCategories=new Map();
        for (const [i,row] of rows.entries()) {
          if (!row || !validDate(row.date) || typeof row.description!=="string" || !row.description.trim() || row.description.length>500 || !row.account || !row.source || !row.fingerprint || num(row.amount)===null || !row.amount || num(row.personalAmount)===null || Math.abs(row.personalAmount)>Math.abs(row.amount) || !kinds.has(row.kind) || !statuses.has(row.status)) return reply({error:"Invalid row "+(i+1)},400);
          if (!manual&&(!["bank","card"].includes(row.accountType)||paymentMethods.get(row.account)!==row.accountType)) return reply({error:"Choose a registered bank account or credit card before importing."},400);
        }
        for (const [i,row] of rows.entries()) {
          const id=crypto.randomUUID();
          const match=row.amount>0?await resolveMerchant(env.DB,userId,row.description,label(row.merchant)):null;
          const merchant=match?.id||null;
          if(merchant&&row.kind==="expense"&&!merchantCategories.has(merchant)){
            const configuration=await env.DB.prepare("SELECT categories FROM merchants WHERE user_id=? AND id=?").bind(userId,merchant).first();
            merchantCategories.set(merchant,JSON.parse(configuration?.categories||"[]"));
          }
          const options=row.kind==="expense"?merchantCategories.get(merchant):null;
          const category=options?.length===1?options[0]:String(row.category||"Uncategorized").slice(0,80);
          const description=merchantPattern(row.description);
          const recurring=row.amount>0?rules.find(rule=>(!rule.account||rule.account===row.account)&&` ${description} `.includes(` ${rule.pattern} `)):null;
          const fingerprint=String(row.fingerprint).slice(0,200);
          const result=await env.DB.prepare(`INSERT OR IGNORE INTO transactions (id,user_id,account,account_type,source,source_row,fingerprint,date,value_date,description,reference,amount,balance,category,kind,status,personal_amount,note,confidence,created_at,merchant,merchant_id,bill_id,recurring_bill_id,merchant_match_score)
            SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
            WHERE NOT EXISTS (SELECT 1 FROM transactions WHERE user_id=? AND corrected_fingerprint=?)`)
            .bind(id,userId,String(row.account).slice(0,100),accountTypes.has(row.accountType)?row.accountType:"bank",String(row.source).slice(0,160),Number(row.sourceRow)||i+1,fingerprint,row.date,row.valueDate||null,row.description.trim(),row.reference?String(row.reference).slice(0,180):null,row.amount,num(row.balance),category,row.kind,row.status,row.personalAmount,"",String(row.confidence||"low").slice(0,20),Date.now(),label(row.merchant)||null,merchant,merchant&&row.status==="approved"?billId(merchant,id):null,recurring?.id||null,match?.score??null,userId,fingerprint).run();
          inserted += result.meta.changes || 0;
        }
        return reply({inserted,duplicates:rows.length-inserted},201);
      }
      if (request.method === "DELETE") {
        return await trashTransactions(env.DB,userId,input);
      }
      if (request.method === "PATCH") {
        if (input.merchant!==undefined && (typeof input.merchant!=="string"||input.merchant.trim().length>80)) return reply({error:"Merchant names can have up to 80 characters."},400);
        if (typeof input.id!=="string" || !kinds.has(input.kind) || !statuses.has(input.status) || num(input.personalAmount)===null || typeof input.category!=="string" || input.category.length>80 || typeof input.note!=="string" || input.note.length>500) return reply({error:"Invalid edit"},400);
        const row=await env.DB.prepare(`SELECT t.*,m.name AS mapped_merchant,s.import_key FROM transactions t
          LEFT JOIN merchants m ON m.id=t.merchant_id AND m.user_id=t.user_id
          LEFT JOIN ledger_settings s ON s.user_id=t.user_id AND s.kind='payment' AND s.name=t.account COLLATE NOCASE
          WHERE t.id=? AND t.user_id=? AND t.status<>'discarded'`).bind(input.id,userId).first();
        if(!row)return reply({error:"Transaction is unavailable."},404);
        const updatedAmount=input.amount===undefined?row.amount:input.amount;
        const correcting=updatedAmount!==row.amount;
        if(correcting&&(!row.confidence.startsWith("ocr")||num(updatedAmount)===null||Math.sign(updatedAmount)!==Math.sign(row.amount))){
          return reply({error:"Enter a positive amount for this OCR transaction without changing its debit or credit direction."},400);
        }
        const occurrence=row.fingerprint.match(/\|(\d+)$/)?.[1];
        const correctedFingerprint=correcting&&occurrence
          ? [(row.import_key||row.account).toLowerCase(),row.date,updatedAmount,"",row.description.toLowerCase().replace(/\s+/g," ")].join("|").slice(0,175)+"|"+occurrence
          : row.corrected_fingerprint;
        if(Math.abs(input.personalAmount)>Math.abs(updatedAmount)||updatedAmount>0&&input.personalAmount<0||updatedAmount<0&&input.personalAmount>0) {
          return reply({error:"Invalid personal share"},400);
        }
        let details = null;
        const allocations = input.allocations === undefined ? JSON.parse(row.allocations || "null") : input.allocations;
        if (allocations !== null) {
          try { details = validateAllocations(allocations,updatedAmount,input.kind); }
          catch (error) { return reply({error:error.message},400); }
        }
        const person = input.settlementPerson === undefined ? row.settlement_person : label(input.settlementPerson);
        if (person && (details || !["transfer","reimbursement"].includes(input.kind))) return reply({error:"Link repayments as a transfer or reimbursement."},400);
        const event=input.eventName===undefined?row.event_name:label(input.eventName)||null;
        const linked=input.linkedTransactionId===undefined?row.linked_transaction_id:label(input.linkedTransactionId)||null;
        const recurring=input.recurringBillId===undefined?row.recurring_bill_id:label(input.recurringBillId)||null;
        if(linked&&(input.kind!=="refund"||row.amount>=0))return reply({error:"Only refund credits can be linked to a purchase."},400);
        if(recurring&&!await env.DB.prepare("SELECT 1 FROM recurring_bills WHERE user_id=? AND id=?").bind(userId,recurring).first()) {
          return reply({error:"Choose a saved recurring bill."},400);
        }
        const tag=label(input.merchant===undefined?row.merchant:input.merchant);
        const changed=input.merchant!==undefined&&tag.toLowerCase()!==(row.mapped_merchant||row.merchant||"").toLowerCase();
        const match=row.amount>0
          ? (row.merchant_id&&!changed?{id:row.merchant_id,score:row.merchant_match_score}:await resolveMerchant(env.DB,userId,row.description,tag,changed))
          : null;
        const merchant=match?.id||null;
        const result = await env.DB.prepare(`UPDATE OR IGNORE transactions SET kind=?,status=?,personal_amount=?,category=?,note=?,allocations=?,settlement_person=?,
          merchant=COALESCE(?,merchant),merchant_id=?,bill_id=COALESCE(bill_id,?),event_name=?,recurring_bill_id=?,linked_transaction_id=?,merchant_match_score=?
          ,amount=?,corrected_fingerprint=?,confidence=?
          WHERE id=? AND user_id=? AND status<>'discarded' AND amount=?
          AND (?=0 OR NOT EXISTS (SELECT 1 FROM transactions other WHERE other.user_id=transactions.user_id AND other.id<>transactions.id AND other.fingerprint=?))
          AND (?=0 OR ?>=COALESCE((SELECT SUM(ABS(refund.amount)) FROM transactions refund
            WHERE refund.user_id=transactions.user_id AND refund.linked_transaction_id=transactions.id AND refund.status<>'discarded'),0))
          AND (? IS NULL OR EXISTS (
            SELECT 1 FROM transactions original WHERE original.id=? AND original.user_id=transactions.user_id
            AND original.status='approved' AND original.amount>0 AND original.amount>=ABS(?)+COALESCE((
              SELECT SUM(ABS(refund.amount)) FROM transactions refund WHERE refund.user_id=transactions.user_id
              AND refund.linked_transaction_id=original.id AND refund.status<>'discarded' AND refund.id<>transactions.id
            ),0)
          ))`)
          .bind(input.kind,input.status,person||input.kind==="investment"?0:details?.personal??input.personalAmount,
            details?.allocations[0].category||input.category.trim()||"Uncategorized",input.note.trim(),
            details?JSON.stringify(details.allocations):null,person||null,input.merchant===undefined?null:label(input.merchant),
            merchant,merchant&&input.status==="approved"?billId(merchant,input.id):null,event,recurring,linked,match?.score??null,
            updatedAmount,correctedFingerprint,correcting?"ocr-corrected":row.confidence,input.id,userId,row.amount,
            Number(correcting),correctedFingerprint,Number(correcting&&updatedAmount>0),updatedAmount,linked,linked,updatedAmount).run();
        if (!result.meta.changes) return reply({error:correcting?"The amount could not be changed. Check for a duplicate or linked refunds.":linked?"Choose an approved purchase with enough remaining refundable amount.":"The transaction changed. Refresh and try again."},409);
        return reply({ok:true});
      }
      return reply({error:"Method not allowed"},405);
    } catch(error) { return reply({error:"Ledger request failed: "+(error instanceof Error?error.message:"unknown")},500); }
  }
};
