// بسيط: تحميل quran.db عبر sql.js وتنفيذ استعلامات بحث ونمذجة نتائج.
// يتوقع وجود sql-wasm.js و quran.db في نفس المجلد.
let db = null;
let SQL = null;
let mapping = [];

initSqlJs({ locateFile: file => file }).then(SQLlib => {
  SQL = SQLlib;
  fetch('quran.db').then(r=>r.arrayBuffer()).then(buf=>{
    db = new SQL.Database(new Uint8Array(buf));
    loadOverview();
  }).catch(err=>{
    document.getElementById('summary').innerText = "ضع quran.db في نفس المجلد أو شغّل خادماً محلياً.";
    console.error(err);
  });
});

function q(sql, params=[]){
  if(!db) return [];
  try{
    const stmt = db.prepare(sql, params);
    const rows = [];
    while(stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }catch(e){
    console.error("SQL Error:", e, sql);
    return [];
  }
}

function normalizeForSearch(text){
  return text.replace(/[\u064B-\u0652\u0670\u0653\u0654\u0655]/g,'')
             .replace(/\u0640/g,'')
             .replace(/[إأآ]/g,'ا').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/ة/g,'ه');
}

document.getElementById('btnSearchText').addEventListener('click', ()=> {
  const qv = document.getElementById('textQuery').value.trim();
  if(!qv) return alert("أدخل نص للبحث");
  searchText(qv);
});
document.getElementById('btnSearchNum').addEventListener('click', ()=> {
  const nv = document.getElementById('numQuery').value.trim();
  const scope = document.getElementById('numScope').value;
  if(!nv || isNaN(Number(nv))) return alert("أدخل رقماً صحيحاً");
  searchNumber(Number(nv), scope);
});
document.getElementById('mappingFile').addEventListener('change', (ev)=>{
  const f = ev.target.files[0];
  if(!f) return;
  const reader = new FileReader();
  reader.onload = e=>{
    parseMappingCSV(e.target.result);
  };
  reader.readAsText(f,'utf-8');
});

function parseMappingCSV(text){
  mapping = [];
  const lines = text.split(/\r?\n/).map(l=>l.trim()).filter(l=>l && !l.startsWith('#'));
  for(const ln of lines){
    const cols = ln.split(',');
    mapping.push({ key: cols[0]||'', type: cols[1]||'', part: cols[2]||'', region: cols[3]||'', weight: cols[4]||'', note: cols[5]||''});
  }
  document.getElementById('mappingPreview').innerText = `تم تحميل ${mapping.length} صفاً`;
}

function loadOverview(){
  const topLetters = q("SELECT letter, SUM(cnt) as total FROM letter_freq GROUP BY letter ORDER BY total DESC LIMIT 12");
  const labels = topLetters.map(r=>r.letter);
  const values = topLetters.map(r=>r.total);
  Plotly.newPlot('plot',[{labels:labels,values:values,type:'pie'}],{title:'أكثر الحروف في المصحف'});
}

function renderVerses(rows, highlight=null){
  const list = document.getElementById('list');
  list.innerHTML = '';
  document.getElementById('summary').innerHTML = `<div>عدد النتائج: ${rows.length}</div>`;
  rows.forEach(r=>{
    const div = document.createElement('div'); div.className='verse';
    const meta = document.createElement('div'); meta.className='meta';
    meta.innerHTML = `سورة ${r.surah} آية ${r.ayah} — أحرف:${r.letters_count} كلمات:${r.words_count} <span class="badge-digit">Abjad:${r.abjad_total}</span>`;
    const textDiv = document.createElement('div'); textDiv.className='text';
    let original = r.text_uthmani || '';
    if(highlight){
      textDiv.innerHTML = highlightTextWithNormalized(original, highlight, 'highlight-word');
    }else textDiv.innerText = original;
    div.appendChild(meta); div.appendChild(textDiv);
    list.appendChild(div);
  });
}

function highlightTextWithNormalized(original, query, cls){
  const normOrig = normalizeForSearch(original);
  const qnorm = normalizeForSearch(query);
  if(!qnorm) return original;
  let resHtml = '', i = 0;
  while(true){
    const idx = normOrig.indexOf(qnorm, i);
    if(idx === -1){ resHtml += escapeHtml(original.substr(i)); break; }
    // approximate mapping to original positions
    let j=0, normCount=0;
    while(j < original.length && normCount < idx){
      if(original[j].match(/[\u0621-\u064A\u0671\u0670\u0679\u06A9\u06AB\u06AF\u06BE\u06CC]/)) normCount++;
      j++;
    }
    const startOrig = j;
    normCount = 0; let k = startOrig;
    while(k < original.length && normCount < qnorm.length){
      if(original[k].match(/[\u0621-\u064A\u0671\u0670\u0679\u06A9\u06AB\u06AF\u06BE\u06CC]/)) normCount++;
      k++;
    }
    const endOrig = k;
    resHtml += escapeHtml(original.substring(i,startOrig));
    resHtml += `<span class="${cls}">${escapeHtml(original.substring(startOrig,endOrig))}</span>`;
    i = endOrig;
  }
  return resHtml;
}

function escapeHtml(s){ return s.replace(/[&<>"']/g, function(m){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m]; }); }

function searchText(qstr){
  const norm = normalizeForSearch(qstr);
  const rows = q("SELECT * FROM verses WHERE text_plain LIKE '%' || ? || '%' ORDER BY surah, ayah", [norm]);
  renderVerses(rows, qstr);
}

function searchNumber(num, scope){
  let rows = [];
  if(scope === 'any'){
    rows = q("SELECT * FROM verses WHERE abjad_total=? OR dots_total=? OR harakat_count=? OR letters_count=? OR words_count=? ORDER BY surah, ayah", [num,num,num,num,num]);
  } else {
    const col = scope === 'abjad' ? 'abjad_total' : scope === 'dots' ? 'dots_total' : scope === 'harakat' ? 'harakat_count' : scope === 'letters' ? 'letters_count' : 'words_count';
    rows = q(`SELECT * FROM verses WHERE ${col}=? ORDER BY surah, ayah`, [num]);
  }
  renderVerses(rows, null);
  const letters = q("SELECT letter, SUM(cnt) as total FROM letter_freq GROUP BY letter HAVING total=?",[num]);
  if(letters.length){
    const summary = document.getElementById('summary');
    const el = document.createElement('div');
    el.innerHTML = `<strong>حروف تكررت ${num} مرة في المصحف:</strong> ${letters.map(r=>r.letter+'('+r.total+')').join(', ')}`;
    summary.appendChild(el);
  }
}
