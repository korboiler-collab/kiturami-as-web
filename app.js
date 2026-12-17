'use strict';
let bootstrap = null;
let state = null;
let tab = '접수';
let query = '';
let logDate = null;
let logView = localStorage.getItem('kasLogView') || (window.innerWidth>=960?'표':'카드');
let workerFilter='';
let unpaidOnly=false;
let showDone = false;
let events = null;
let refreshTimer = null;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won = v => Number(v || 0).toLocaleString('ko-KR') + '원';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
function toast(msg) { const t=$('toast'); t.textContent=msg; t.hidden=false; clearTimeout(t._h); t._h=setTimeout(()=>t.hidden=true,3200); }
// 실시간 연동 상태불: 불러오는 중 노랑, 최근 동기화 성공 녹색, 실패 빨강
let liveState='loading';
let lastSyncAt=null;
function setLive(next){
  liveState=next;
  if(next==='ok') lastSyncAt=new Date();
  const badge=$('liveBadge');
  if(badge){
    badge.textContent = next==='ok' ? '● 실시간 연동' : next==='err' ? '● 연결 끊김' : '● 불러오는 중';
    badge.className='live '+next;
    badge.title = lastSyncAt ? '마지막 동기화 '+lastSyncAt.toLocaleTimeString('ko-KR') : '';
  }
  const dot=document.querySelector('.syncbar .dot');
  if(dot) dot.className='dot '+next;
}
setLive('loading');
// Supabase 전용 프로젝트 (보일러팜 원본과 별개). anon 키는 공개 키이며,
// 자료 보호는 DB RLS 차단 + kas_api RPC의 세션 토큰 검사가 담당한다.
const SUPABASE_URL = 'https://mifkqopinytfrkkcwoow.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1pZmtxb3Bpbnl0ZnJra2N3b293Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczODEzOTksImV4cCI6MjExMjk1NzM5OX0.mt-SJVuJwc4bJ22Ksvz4AAwUr6Iks3X1qwYeUtqwlZg';
let kasToken = sessionStorage.getItem('kasToken') || '';
function translateApi(path, options={}) {
  const method = options.method || 'GET';
  const body = {...(options.body || {})};
  let action;
  if (path === '/api/bootstrap') action = 'bootstrap';
  else if (path === '/api/setup/office') action = 'setup_office';
  else if (path === '/api/login') action = 'login';
  else if (path === '/api/logout') action = 'logout';
  else if (path === '/api/state') action = 'state';
  else if (path === '/api/revision') action = 'revision';
  else if (path === '/api/cases') action = 'cases_create';
  else if (path === '/api/work-logs') action = 'work_logs_create';
  else if (path === '/api/parts') action = 'parts_create';
  else if (path === '/api/part-moves') action = 'part_moves_create';
  else if (path === '/api/tech-status') action = 'tech_status';
  else if (path === '/api/settings') action = 'settings';
  else if (path === '/api/photos') action = 'photos_create';
  else if (path === '/api/backup') action = 'backup';
  else if (/^\/api\/cases\/[^/]+\/convert-install$/.test(path)) {
    action = 'cases_convert'; body.newId = body.id;
    body.id = decodeURIComponent(path.split('/')[3]);
  } else if (path.startsWith('/api/cases/')) {
    action = method === 'PATCH' ? 'cases_patch' : 'cases_delete';
    body.id = decodeURIComponent(path.slice('/api/cases/'.length));
  } else if (path.startsWith('/api/work-logs/')) {
    action = 'work_logs_delete'; body.id = decodeURIComponent(path.slice('/api/work-logs/'.length));
  } else if (path.startsWith('/api/part-moves/')) {
    action = 'part_moves_delete'; body.id = decodeURIComponent(path.slice('/api/part-moves/'.length));
  } else if (path.startsWith('/api/parts/')) {
    action = 'parts_delete'; body.id = decodeURIComponent(path.slice('/api/parts/'.length));
  } else action = 'unknown';
  return {action, body};
}
async function api(path, options={}) {
  const {action, body} = translateApi(path, options);
  if (action !== 'revision') setLive('loading');
  let res;
  try {
    res = await fetch(SUPABASE_URL + '/rest/v1/rpc/kas_api', {
      method: 'POST',
      headers: {'Content-Type':'application/json', apikey: SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + SUPABASE_ANON_KEY},
      body: JSON.stringify({p_token: kasToken, p_action: action, p_body: body})});
  } catch(e) { setLive('err'); throw e; }
  const data = await res.json().catch(()=>({}));
  if (!res.ok) { setLive('err'); throw new Error('서버 오류 (' + res.status + ')' +
    (res.status === 404 ? ' · Supabase SQL이 아직 적용되지 않았을 수 있습니다' : '')); }
  setLive('ok');
  if (data.token) { kasToken = data.token; sessionStorage.setItem('kasToken', kasToken); }
  if (action === 'logout') { kasToken = ''; sessionStorage.removeItem('kasToken'); }
  if (data.status >= 400) throw new Error(data.error || '요청에 실패했습니다');
  return data;
}
async function rpc(name, body){
  setLive('loading');
  let res;
  try {
    res = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method:'POST', headers:{'Content-Type':'application/json', apikey:SUPABASE_ANON_KEY,
        Authorization:'Bearer ' + SUPABASE_ANON_KEY},
      body: JSON.stringify({p_token: kasToken, p_body: body})});
  } catch(e) { setLive('err'); throw e; }
  const data = await res.json().catch(()=>({}));
  if(!res.ok){ setLive('err'); throw new Error('서버 오류 ('+res.status+')'); }
  setLive('ok');
  if(data.status>=400) throw new Error(data.error||'요청에 실패했습니다');
  return data;
}
function openModal(html){ $('modalBox').innerHTML=html; $('modal').hidden=false; }
function closeModal(){ $('modal').hidden=true; $('modalBox').innerHTML=''; }
$('modal').addEventListener('click', e=>{ if(e.target===$('modal')) closeModal(); });

async function loadBootstrap(){
  bootstrap = await api('/api/bootstrap');
  renderLock();
}
function renderLock(){
  $('lockView').hidden=false; $('appView').hidden=true;
  $('headSub').textContent='로그인해 주세요';
  $('setupBox').innerHTML = bootstrap.officeSet ? '' :
    `<div class="card" style="background:#fff7ed"><b>처음 설정</b><p class="muted">서버를 처음 켠 경우, 사무실 버튼을 눌러 초기 설정 코드와 사무실 비밀번호를 정하세요.</p></div>`;
  const fill=(id,team)=>{
    const g=$(id); g.innerHTML='';
    bootstrap.technicians.filter(t=>t.team===team).forEach(t=>{
      const b=document.createElement('button');
      b.className='btn '+(team==='설치'?'inst':'as');
      b.textContent=t.name+(t.pinSet?' 🔒':t.claimOpen?' · 비밀번호 설정 가능':' · 사무실 설정 필요');
      b.onclick=()=>askLogin(t.name, !t.pinSet && t.claimOpen);
      g.appendChild(b);
    });
  };
  fill('asGrid','A/S'); fill('instGrid','설치');
  $('officeBtn').textContent='사무실로 들어가기'+(bootstrap.officeSet?' 🔒':' · 최초 설정');
  $('officeBtn').onclick=()=> bootstrap.officeSet ? askLogin('사무실',false) : askOfficeSetup();
}
function askOfficeSetup(){
  openModal(`<h2>사무실 최초 설정</h2><p class="muted">서버 실행 화면 또는 data/setup-code.txt에 있는 초기 설정 코드를 입력하세요. 코드는 다른 사람에게 알려주지 마세요.</p>
  <label>초기 설정 코드</label><input id="setupCode" autocomplete="off">
  <label>사무실 비밀번호 (숫자 4~12자리)</label><input id="pin1" type="password" inputmode="numeric">
  <label>비밀번호 확인</label><input id="pin2" type="password" inputmode="numeric">
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="okBtn">설정하고 들어가기</button></div>`);
  $('cancelBtn').onclick=closeModal;
  $('okBtn').onclick=async()=>{
    if($('pin1').value!==$('pin2').value) return toast('비밀번호 확인이 일치하지 않습니다');
    try{ await api('/api/setup/office',{method:'POST',body:{setupCode:$('setupCode').value,pin:$('pin1').value}}); closeModal(); await enter(); }
    catch(e){ toast(e.message); }
  };
}
function askLogin(identity, first){
  openModal(`<h2>${esc(identity)} ${first?'비밀번호 설정':'비밀번호'}</h2>
  <p class="muted">${first?'본인이 쓸 비밀번호를 정하세요. 다음부터 이 비밀번호를 입력해야 본인 자료가 보입니다.':'본인인지 확인합니다.'}</p>
  <label>${first?'새 비밀번호 (숫자 4~12자리)':'비밀번호'}</label><input id="pin1" type="password" inputmode="numeric" autocomplete="current-password">
  ${first?'<label>새 비밀번호 확인</label><input id="pin2" type="password" inputmode="numeric">':''}
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="okBtn">${first?'설정하고 들어가기':'확인'}</button></div>`);
  $('pin1').focus();
  $('cancelBtn').onclick=closeModal;
  const submit=async()=>{
    if(first && $('pin1').value!==$('pin2').value) return toast('비밀번호 확인이 일치하지 않습니다');
    try{ await api('/api/login',{method:'POST',body:{identity,pin:$('pin1').value}}); closeModal(); await enter(); }
    catch(e){ toast(e.message); }
  };
  $('okBtn').onclick=submit;
  $('pin1').onkeydown=e=>{ if(e.key==='Enter') submit(); };
}
async function enter(){
  state = await api('/api/state');
  $('lockView').hidden=true; $('appView').hidden=false;
  $('headSub').textContent = state.me.role==='office' ? '사무실 모드 · 전체 자료' :
    `기사 모드 · ${state.me.name} (${state.me.team}팀) 본인 건만 보입니다`;
  tab = state.me.role==='office' ? '접수' : '내배정';
  connectEvents(); render();
}
let pollTimer = null;
function connectEvents(){
  clearInterval(pollTimer);
  let seen = state ? state.revision : 0;
  pollTimer = setInterval(async()=>{
    try{
      const r = await api('/api/revision');
      if (r.revision !== seen) { seen = r.revision; state = await api('/api/state'); render(false); }
    }catch(e){ setLive('err'); }
  }, 4000);
}
async function refresh(){ state=await api('/api/state'); render(false); }
function render(resetQuery=true){
  if(resetQuery) query='';
  renderTabs(); renderInfo(); renderView();
}
function renderTabs(){
  const tabs = state.me.role==='office' ? ['접수','작업일지','부품재고','무상','설정'] : ['내배정','작업일지','부품재고','무상','설정'];
  const nav=$('tabs'); nav.innerHTML='';
  tabs.forEach(t=>{
    const b=document.createElement('button'); b.textContent=t; b.className=tab===t?'on':'';
    b.onclick=()=>{tab=t;render();}; nav.appendChild(b);
  });
  const lock=document.createElement('button'); lock.textContent='🔒 잠금';
  lock.onclick=async()=>{ await api('/api/logout',{method:'POST',body:{}}).catch(()=>{}); location.reload(); };
  nav.appendChild(lock);
}
function renderInfo(){
  $('infoBar').innerHTML=`<span class="dot ${liveState}"></span><span>사무실·기사 같은 자료를 실시간으로 봅니다 · 자료 번호 ${state.revision}</span><button id="refreshBtn">새로고침</button>`;
  $('refreshBtn').onclick=()=>refresh().catch(e=>toast(e.message));
}
function renderView(){
  if(tab==='접수'||tab==='내배정') renderCases();
  else if(tab==='작업일지') renderLogs(false);
  else if(tab==='무상') renderLogs(true);
  else if(tab==='부품재고') renderParts();
  else renderSettings();
}
function photosFor(caseId, workLogId){
  const list=state.photos.filter(p=>(caseId&&p.caseId===caseId)||(workLogId&&p.workLogId===workLogId));
  if(!list.length) return '';
  return `<div class="photo-row">${list.map(p=>`<a href="${p.dataUrl}" target="_blank" rel="noopener"><img class="thumb" src="${p.dataUrl}" alt="${p.kind==='receipt'?'영수증 사진':'현장 사진'}"></a>`).join('')}</div>`;
}
// 접수 경로 배지: 전화접수(통화비서 이관) / 본사접수(본사 알림톡).
// intakeSource가 있으면 그 값을 쓰고, 없으면 앱과 같은 기준으로 내용으로 판별한다.
function intakeLabel(c){
  if(c.intakeSource==='전화접수'||c.intakeSource==='본사접수') return c.intakeSource;
  const memoAll=[c.memo,c.raw].filter(Boolean).join(' ');
  if(/본사 알림톡|본사 앱 알림|\[본사/.test(memoAll)||String(c.symptom||'').startsWith('본사')) return '본사접수';
  if(c.type!=='설치'&&!String(c.customer||'').trim()&&!String(c.symptom||'').trim()&&String(c.address||'').trim()) return '전화접수';
  return '';
}
function installerStatus(){
  const list=state.technicians.filter(t=>t.team==='설치');
  return `<section class="card"><div class="title">🟠 설치팀 현황</div><div class="row" style="margin-top:8px">${list.map(t=>`<span class="badge inst">${esc(t.name)} · ${esc(t.status)} · 오늘 ${t.todayCount}건</span>`).join('')}</div></section>`;
}
function renderCases(){
  const q=query.trim();
  let cases=state.cases.filter(c=>showDone || c.status!=='완료');
  if(q) cases=cases.filter(c=>[c.customer,c.phone,c.address,c.model,c.symptom,c.assignee,c.type,intakeLabel(c)].join(' ').includes(q));
  const todayCount=state.cases.filter(c=>c.status!=='완료' && (String(c.scheduledAt||'').startsWith(today())||String(c.createdAt||'').startsWith(today()))).length;
  let html=`<section class="card"><div class="row"><div class="grow"><div class="muted small">오늘 일정</div><div class="title">📅 ${todayCount}건</div></div>
  <button class="btn inst" id="newCaseBtn">+ ${state.me.role==='office'?'접수 등록':'현장접수'}</button></div></section>${installerStatus()}
  <input class="search" id="caseSearch" placeholder="🔍 고객·주소·전화·담당 검색" value="${esc(query)}">
  <label class="hidden-done"><input type="checkbox" id="showDone" ${showDone?'checked':''} style="width:auto"> 완료 건 보기</label>`;
  if(!cases.length) html+='<section class="card"><p class="muted">보이는 접수 건이 없습니다.</p></section>';
  cases.forEach(c=>{
    const done=c.status==='완료';
    html+=`<section class="card ${done?'done':''}">
      <div class="row"><span class="badge ${c.type==='설치'?'inst':''}">${esc(c.type)}</span>
      <span class="badge status">${esc(c.status)}</span>${intakeLabel(c)?`<span class="badge ${intakeLabel(c)==='본사접수'?'hq-intake':'phone-intake'}">${intakeLabel(c)}</span>`:''}${c.recall?'<span class="badge recall">🔁 재콜</span>':''}
      <span class="title grow">${esc(c.customer||'(이름 없음)')}</span><span class="muted">담당 ${esc(c.assignee||'미배정')}</span></div>
      <div style="margin-top:8px">${esc(c.address)}</div>
      <div class="muted">${esc([c.phone,c.model,c.scheduledAt?('예정 '+c.scheduledAt.replace('T',' ')):''].filter(Boolean).join(' · '))}</div>
      <div class="muted">${esc(c.symptom||'')}</div>
      ${c.claimAmount?`<div>💰 청구금액 ${won(c.claimAmount)}</div>`:''}
      ${c.materialMemo?`<div class="muted">자재 메모: ${esc(c.materialMemo)}</div>`:''}
      ${c.recall?`<div class="muted">이전 작업 ${c.recall.count}건 · 최근 ${esc(c.recall.lastDate)} ${esc(c.recall.lastWorker)}</div>`:''}
      ${photosFor(c.id,'')}
      <div class="case-actions${state.me.role!=='office'?' tech':''}">
        ${c.phone?`<a class="mini" href="tel:${esc(c.phone)}">전화</a>`:''}
        ${state.me.role==='office'?`<a class="mini" target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(c.address)}">길찾기</a>`:''}
        ${state.me.role!=='office'?`<button data-act="contact" data-id="${c.id}">수정</button>`:''}
        ${!done?`${state.me.role==='office'?`<button data-act="status" data-id="${c.id}">상태 변경</button>`:''}
        <button class="primary" data-act="complete" data-id="${c.id}">완료 처리·작업 등록</button>
        ${c.type==='A/S'?`<button class="orange" data-act="convert" data-id="${c.id}">설치전환</button>`:''}
        <label class="mini">사진<input type="file" accept="image/*" capture="environment" data-photo="${c.id}" hidden></label>`:''}
      </div></section>`;
  });
  $('view').innerHTML=html;
  $('newCaseBtn').onclick=()=>caseForm();
  $('showDone').onchange=e=>{showDone=e.target.checked;render(false);};
  $('caseSearch').oninput=e=>{query=e.target.value;const pos=e.target.selectionStart;renderCases();const el=$('caseSearch');el.focus();el.setSelectionRange(pos,pos);};
  document.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>{
    const c=state.cases.find(x=>x.id===b.dataset.id);
    if(b.dataset.act==='contact') caseContactForm(c);
    if(b.dataset.act==='status') statusForm(c);
    if(b.dataset.act==='complete') workLogForm(c);
    if(b.dataset.act==='convert') convertForm(c);
  });
  document.querySelectorAll('[data-photo]').forEach(input=>input.onchange=()=>uploadPhoto(input.files[0],{caseId:input.dataset.photo,kind:'field'}));
}
function techOptions(team, selected=''){
  return state.technicians.filter(t=>!team||t.team===team).map(t=>`<option value="${esc(t.name)}" ${t.name===selected?'selected':''}>${esc(t.name)} (${esc(t.team)}팀 · ${esc(t.status)} · 오늘 ${t.todayCount}건)</option>`).join('');
}
// 통화비서 메모가 붙여넣어지면 주소·전화번호만 뽑고 통화 내용은 버린다.
function cleanCallMemo(fields){
  const all=[fields.address,fields.symptom,fields.materialMemo,fields.customer].join(' ');
  if(!/여보세요|음성메모|통화비서/.test(all)) return fields;
  const phone=(all.match(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/)||[''])[0].replace(/\s/g,'');
  let text=all.replace(/\[?귀뚜라미서비스센터\]?/g,' ').replace(/음성메모가 등록되었습니다\.?:?/g,' ')
    .replace(/여보세요|안녕하세요|감사합니다|수고하세요|네|예/g,' ')
    .replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g,' ').replace(/전화번호는|전화번호|연락처/g,' ');
  const m=text.match(/((?:인천|미추홀구|남동구|연수구|부평구|계양구|서구|동구|중구|옹진군|강화군)[^,]*?(?:로|길|동)\s*\d+(?:-\d+)?(?:\s*\d+동\s*\d+호)?)/);
  return {...fields,address:m?m[1].trim().replace(/\s+/g,' '):fields.address,phone:phone||fields.phone,customer:'',symptom:'',materialMemo:'',intakeSource:'전화접수'};
}
function caseForm(){
  const office=state.me.role==='office';
  openModal(`<h2>${office?'접수 등록':'현장접수'}</h2>
  <label>종류</label><select id="fType"><option>A/S</option><option>설치</option></select>
  <div class="cols"><div><label>고객명</label><input id="fCustomer"></div><div><label>전화번호</label><input id="fPhone" inputmode="tel"></div></div>
  <label>주소 *</label><input id="fAddress" placeholder="예: 미추홀구 주안동 ...">
  <button class="btn ghost wide" id="voiceBtn" type="button">🎤 음성으로 주소 입력</button>
  <div class="cols"><div><label>보일러 모델</label><input id="fModel"></div><div><label>방문·설치 예정</label><input id="fScheduled" type="datetime-local"></div></div>
  <label>접수 내용</label><textarea id="fSymptom" rows="3"></textarea>
  <label>자재 메모</label><input id="fMaterial">
  ${office?'<label>담당자 (비우면 자동 배정)</label><select id="fAssignee"><option value="">자동 배정</option>'+techOptions('')+'</select>':'<p class="muted">담당자는 본인으로 고정됩니다.</p>'}
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">등록</button></div>`);
  if(!office) $('fType').value=state.me.team==='설치'?'설치':'A/S';
  $('cancelBtn').onclick=closeModal;
  $('voiceBtn').onclick=()=>{
    const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Rec) return toast('이 브라우저는 음성 입력을 지원하지 않습니다');
    const r=new Rec(); r.lang='ko-KR'; r.onresult=e=>{$('fAddress').value=e.results[0][0].transcript;}; r.onerror=()=>toast('음성을 알아듣지 못했습니다'); r.start();
  };
  $('saveBtn').onclick=async()=>{
    try{
      const clean=cleanCallMemo({customer:$('fCustomer').value,phone:$('fPhone').value,address:$('fAddress').value,symptom:$('fSymptom').value,materialMemo:$('fMaterial').value});
      await api('/api/cases',{method:'POST',body:{id:crypto.randomUUID(),type:$('fType').value,...clean,model:$('fModel').value,scheduledAt:$('fScheduled').value,assignee:office?$('fAssignee').value:''}});
      closeModal(); toast('접수했습니다'); await refresh();
    }catch(e){toast(e.message);}
  };
}
function caseContactForm(c){
  openModal(`<h2>주소·전화번호 수정</h2><p class="muted">접수 내용과 다르면 고쳐 주세요. 저장하면 사무실에도 바뀐 내용으로 보입니다.</p>
  <label>주소 *</label><input id="fAddress" value="${esc(c.address||'')}">
  <label>전화번호</label><input id="fPhone" inputmode="tel" autocomplete="tel" value="${esc(c.phone||'')}">
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">저장</button></div>`);
  $('cancelBtn').onclick=closeModal;
  $('saveBtn').onclick=async()=>{
    const address=$('fAddress').value.trim();
    const phone=$('fPhone').value.trim();
    if(!address) return toast('주소는 비울 수 없습니다');
    try{
      await rpc('kas_update_case_contact',{id:c.id,address,phone});
      closeModal(); toast('주소·전화번호를 수정했습니다'); await refresh();
    }catch(e){ toast(/404/.test(e.message)?'서버 수정 패치가 아직 적용되지 않았습니다':e.message); }
  };
}
function statusForm(c){
  openModal(`<h2>상태 변경</h2><p class="muted">${esc(c.customer||'')} · ${esc(c.address)}</p>
  <label>상태</label><select id="fStatus">${['접수','배정완료','방문예정','작업중','완료','이관완료'].map(s=>`<option ${s===c.status?'selected':''}>${s}</option>`).join('')}</select>
  <label>방문·설치 예정</label><input id="fScheduled" type="datetime-local" value="${esc(c.scheduledAt||'')}">
  ${state.me.role==='office'?'<label>담당자</label><select id="fAssignee"><option value="">미배정</option>'+techOptions(c.type==='설치'?'설치':'A/S',c.assignee)+'</select>':''}
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">저장</button></div>`);
  $('cancelBtn').onclick=closeModal;
  $('saveBtn').onclick=async()=>{
    const body={status:$('fStatus').value,scheduledAt:$('fScheduled').value};
    if(state.me.role==='office') body.assignee=$('fAssignee').value;
    try{await api('/api/cases/'+encodeURIComponent(c.id),{method:'PATCH',body});closeModal();await refresh();}catch(e){toast(e.message);}
  };
}
function convertForm(c){
  openModal(`<h2>설치전환</h2><p class="muted">${esc(c.customer||'')} · ${esc(c.address)}</p>
  <label>설치 모델</label><input id="fModel" value="${esc(c.model||'')}">
  <label>설치 예정</label><input id="fScheduled" type="datetime-local">
  <label>청구금액</label><input id="fClaim" type="number" inputmode="numeric" min="0">
  <label>설치팀 담당자</label><select id="fAssignee">${techOptions('설치')}</select>
  <p class="muted small">영업비는 설치전환이 아니라 작업일지에서 체크합니다.</p>
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">설치전환</button></div>`);
  $('cancelBtn').onclick=closeModal;
  $('saveBtn').onclick=async()=>{
    try{await api('/api/cases/'+encodeURIComponent(c.id)+'/convert-install',{method:'POST',body:{id:crypto.randomUUID(),model:$('fModel').value,scheduledAt:$('fScheduled').value,claimAmount:$('fClaim').value,assignee:$('fAssignee').value}});closeModal();toast('설치팀에 이관했습니다');await refresh();}catch(e){toast(e.message);}
  };
}
function fmtDate(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function shiftDate(ds,n){const d=new Date(ds+'T00:00:00');d.setDate(d.getDate()+n);return fmtDate(d);}
function dateLabel(ds){const d=new Date(ds+'T00:00:00');return d.getFullYear()+'년 '+(d.getMonth()+1)+'월 '+d.getDate()+'일 ('+'일월화수목금토'[d.getDay()]+')';}
function logCard(l){
  const used=(l.used_parts||[]).map(u=>`${u.name} ×${u.qty}`).join(', ');
  const chips=[];
  if(l.is_free) chips.push('<span class="chip free-chip">무상 - 수납 없음</span>');
  else{
    if(l.cash) chips.push(`<span class="chip cash">현금 ${Number(l.cash).toLocaleString()}</span>`);
    if(l.account) chips.push(`<span class="chip account">계좌 ${Number(l.account).toLocaleString()}${l.depositor?' ('+esc(l.depositor)+')':''}</span>`);
    if(l.card) chips.push(`<span class="chip cardpay">카드 ${Number(l.card).toLocaleString()}</span>`);
    if(l.unpaid) chips.push(`<span class="chip unpaid">미수 ${Number(l.unpaid).toLocaleString()}</span>`);
  }
  const allow=(l.allowance||0)+(l.install_fee||0)+(l.sales_fee||0);
  return `<section class="log-card${l.is_free?' free':''}">
    <div class="row"><span class="worker-badge">${esc(l.worker)}</span><span class="muted">${esc(String(l.date||'').slice(5))}</span>
    ${l.is_free?'<span class="badge free">무상 A/S</span>':''}<span class="grow"></span>${l.customer?`<span class="muted">${esc(l.customer)}</span>`:''}</div>
    <div class="log-addr">📍 ${esc(l.address)}</div>
    <div class="row">${l.phone?`<a class="mini phone-btn" href="tel:${esc(l.phone)}">📞 ${esc(l.phone)}</a>`:''}
    <a class="mini" target="_blank" rel="noopener" href="https://map.naver.com/p/search/${encodeURIComponent(l.address||'')}">🗺 지도</a></div>
    <div class="log-box">
      <div><span class="log-label">접수</span><b>${esc(l.reason||'-')}</b></div>
      <div><span class="log-label">조치</span><b class="action-text">${esc(l.action||'')}</b></div>
      ${l.model?`<div><span class="log-label">모델</span>${esc(l.model)}</div>`:''}
      ${used?`<div><span class="log-label">부품</span>${esc(used)}</div>`:''}
    </div>
    <div class="row">${chips.join('')}</div>
    ${photosFor('',l.id)}
    <div class="row log-foot"><span class="muted">부속 ${Number(l.parts_price||0).toLocaleString()}원</span>
    <span class="allow-chip">수당 ${Number(allow).toLocaleString()}원</span><span class="grow"></span>
    ${l.unpaid?`<button class="mini collect" data-edit="${l.id}">수금</button>`:''}
    <button class="icon-btn" data-edit="${l.id}" title="수정">✏️</button>
    <button class="icon-btn" data-del="${l.id}" title="삭제">🗑</button></div>
    <label class="mini receipt-label">🧾 영수증 사진<input type="file" accept="image/*" capture="environment" data-receipt="${l.id}" hidden></label>
  </section>`;
}
function renderLogs(freeOnly){
  const office=state.me.role==='office';
  const all=state.workLogs.filter(l=>!freeOnly||l.is_free);
  if(logDate===null && all.length) logDate=all.map(l=>l.date).sort().slice(-1)[0];
  const q=query.trim().toLowerCase();
  let logs=all.filter(l=>(!logDate||l.date===logDate)&&(!workerFilter||l.worker===workerFilter)&&(!unpaidOnly||(l.unpaid||0)>0));
  if(q) logs=logs.filter(l=>[l.date,l.worker,l.customer,l.address,l.phone,l.model,l.reason,l.action,l.depositor].join(' ').toLowerCase().includes(q));
  const sum=k=>logs.reduce((s,l)=>s+(l[k]||0),0);
  let html=`<div class="date-bar"><button class="date-arrow" id="prevDay">◀</button>
    <button class="date-center" id="dateCenter">📅 ${logDate?dateLabel(logDate):'전체 기간 · 날짜 선택'}</button>
    <button class="date-arrow" id="nextDay">▶</button>
    ${logDate?'<button class="mini" id="allPeriod">전체</button>':''}
    <input type="date" id="datePick" value="${logDate||today()}" style="position:absolute;opacity:0;pointer-events:none;width:1px;height:1px"></div>
  <div class="row"><button class="btn inst" id="newLogBtn">+ 작업 등록</button><button class="mini" id="printBtn">인쇄</button>
  ${workerFilter?`<button class="mini" id="clearWorker">${esc(workerFilter)} ✕</button>`:''}</div>
  <input class="search" id="logSearch" placeholder="🔍 날짜·기사·주소·전화·모델 검색" value="${esc(query)}">`;
  if(office){
    const base=all.filter(l=>(!logDate||l.date===logDate)&&(!unpaidOnly||(l.unpaid||0)>0)
      &&(!q||[l.date,l.worker,l.customer,l.address,l.phone,l.model,l.reason,l.action,l.depositor].join(' ').toLowerCase().includes(q)));
    const roleOf=n=>n==='박은조'?'사장':n==='최태영'?'관리자':n==='양지만'?'LH설치'
      :((state.technicians.find(t=>t.name===n)||{}).team==='설치'?'설치팀':'A/S팀');
    const names=[...new Set(['박은조',...state.technicians.map(t=>t.name),...base.map(l=>l.worker).filter(Boolean)])]
      .filter(n=>n!=='최태영'&&n!=='양지만');
    html+='<div class="worker-chips"><button class="worker-chip'+(!workerFilter?' on':'')+'" data-worker-chip="">전체 <b>'+base.length+'</b></button>'
      +names.map(n=>'<button class="worker-chip'+(workerFilter===n?' on':'')+'" data-worker-chip="'+esc(n)+'">'
        +esc(n)+' <span>'+roleOf(n)+'</span> <b>'+base.filter(l=>l.worker===n).length+'</b></button>').join('')+'</div>';
  }
  if(office){
    html+=`<section class="card"><div class="row">
      <span class="chip cash">현금 ${Number(sum('cash')).toLocaleString()}</span>
      <span class="chip account">계좌 ${Number(sum('account')).toLocaleString()}</span>
      <span class="chip cardpay">카드 ${Number(sum('card')).toLocaleString()}</span></div>
      ${sum('unpaid')?`<button class="unpaid-alert" id="unpaidBtn">⚠️ 미수금 ${won(sum('unpaid'))} · ${unpaidOnly?'전체 보기':'미수 건만 보기'}</button>`:''}
      <h3 style="margin:14px 0 6px">기사별 정산</h3><div class="table-wrap"><table><thead><tr>
      <th>기사</th><th>건수</th><th>수납</th><th>부속</th><th>수당</th><th>미수</th></tr></thead><tbody>`;
    const by={};
    logs.forEach(l=>{const b=by[l.worker]||(by[l.worker]={n:0,pay:0,parts:0,allow:0,unpaid:0});
      b.n++;b.pay+=(l.cash||0)+(l.account||0)+(l.card||0);b.parts+=l.parts_price||0;
      b.allow+=(l.allowance||0)+(l.install_fee||0)+(l.sales_fee||0);b.unpaid+=l.unpaid||0;});
    Object.entries(by).forEach(([name,b])=>{html+=`<tr><td><button class="link-btn" data-worker="${esc(name)}">${esc(name)}</button></td>
      <td>${b.n}</td><td>${Number(b.pay).toLocaleString()}</td><td>${Number(b.parts).toLocaleString()}</td>
      <td>${Number(b.allow).toLocaleString()}</td><td>${Number(b.unpaid).toLocaleString()}</td></tr>`;});
    html+=`<tr class="total-row"><td>합계</td><td>${logs.length}</td><td>${Number(sum('cash')+sum('account')+sum('card')).toLocaleString()}</td>
      <td>${Number(sum('parts_price')).toLocaleString()}</td>
      <td>${Number(sum('allowance')+sum('install_fee')+sum('sales_fee')).toLocaleString()}</td>
      <td>${Number(sum('unpaid')).toLocaleString()}</td></tr></tbody></table></div></section>`;
  }
  html+=`<div class="row view-toggle"><span class="toggle">
    <button data-view="카드" class="${logView==='카드'?'on':''}">카드</button><button data-view="표" class="${logView==='표'?'on':''}">표</button></span>
    <span class="grow"></span><b>${logs.length}건 표시</b></div>`;
  if(!logs.length) html+='<section class="card"><p class="muted">작업일지가 없습니다.</p></section>';
  else if(logView==='카드'){
    html+='<div class="log-grid">'+logs.slice(0,200).map(logCard).join('')+'</div>';
  }else{
    html+=`<div class="table-wrap card" style="padding:6px"><table class="log-table"><thead><tr>
      <th>기사</th><th>일자</th><th>주소</th><th>고객명</th><th>전화</th><th>접수</th><th>조치</th><th>모델</th>
      <th>설치·영업비</th><th>무상</th><th>현금</th><th>계좌</th><th>카드</th><th>미수</th><th>입금자</th><th>부속</th><th>수당</th><th>관리</th></tr></thead><tbody>`;
    logs.slice(0,300).forEach(l=>{const n=v=>v?Number(v).toLocaleString():'';
      html+=`<tr><td>${esc(l.worker)}</td><td>${esc(l.date)}</td><td>${esc(l.address)}</td><td>${esc(l.customer||'')}</td>
      <td>${esc(l.phone||'')}</td><td>${esc(l.reason||'')}</td><td>${esc(l.action||'')}</td><td>${esc(l.model||'')}</td>
      <td>${n((l.install_fee||0)+(l.sales_fee||0))}</td><td>${l.is_free?'무상':''}</td><td>${n(l.cash)}</td><td>${n(l.account)}</td>
      <td>${n(l.card)}</td><td>${n(l.unpaid)}</td><td>${esc(l.depositor||'')}</td><td>${n(l.parts_price)}</td>
      <td>${n((l.allowance||0)+(l.install_fee||0)+(l.sales_fee||0))}</td>
      <td class="nowrap">${l.unpaid?`<button class="mini" data-edit="${l.id}">수금</button> `:''}<button class="icon-btn" data-edit="${l.id}">✏️</button><button class="icon-btn" data-del="${l.id}">🗑</button></td></tr>`;});
    html+='</tbody></table></div>';
  }
  $('view').innerHTML=html;
  const move=n=>{logDate=shiftDate(logDate||today(),n);renderLogs(freeOnly);};
  $('prevDay').onclick=()=>move(-1); $('nextDay').onclick=()=>move(1);
  $('dateCenter').onclick=()=>{const p=$('datePick'); if(p.showPicker)p.showPicker(); else p.click();};
  $('datePick').onchange=e=>{if(e.target.value){logDate=e.target.value;renderLogs(freeOnly);}};
  const ap=$('allPeriod'); if(ap)ap.onclick=()=>{logDate='';renderLogs(freeOnly);};
  $('newLogBtn').onclick=()=>workLogForm(null);
  $('printBtn').onclick=()=>window.print();
  const ub=$('unpaidBtn'); if(ub)ub.onclick=()=>{unpaidOnly=!unpaidOnly;renderLogs(freeOnly);};
  const cw=$('clearWorker'); if(cw)cw.onclick=()=>{workerFilter='';renderLogs(freeOnly);};
  document.querySelectorAll('[data-worker]').forEach(b=>b.onclick=()=>{workerFilter=b.dataset.worker;renderLogs(freeOnly);});
  document.querySelectorAll('[data-worker-chip]').forEach(b=>b.onclick=()=>{workerFilter=b.dataset.workerChip;renderLogs(freeOnly);});
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{logView=b.dataset.view;localStorage.setItem('kasLogView',logView);renderLogs(freeOnly);});
  document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>workLogForm(null,state.workLogs.find(x=>x.id===b.dataset.edit)));
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
    if(!confirm('이 작업일지를 삭제할까요?'))return;
    try{await api('/api/work-logs/'+encodeURIComponent(b.dataset.del),{method:'DELETE',body:{}});toast('삭제했습니다');await refresh();}
    catch(e){toast(e.message);}
  });
  $('logSearch').oninput=e=>{query=e.target.value;const pos=e.target.selectionStart;renderLogs(freeOnly);const el=$('logSearch');el.focus();el.setSelectionRange(pos,pos);};
  document.querySelectorAll('[data-receipt]').forEach(input=>input.onchange=()=>uploadPhoto(input.files[0],{workLogId:input.dataset.receipt,kind:'receipt'}));
}
function calcAllowance(worker,free,sales,install,cash,account,card,parts,extraCash,extraCard,mat){
  if(free) return null;
  if(sales) return 0;
  if(install){
    const vat=worker==='장용건'?1:0.9;
    const extra=extraCash+extraCard;
    return 90000+(extra>0?Math.max(0,Math.round((extraCash+extraCard*vat-mat)/2)):0);
  }
  if(cash+account+card<=0) return 0;
  return Math.max(0,Math.round((cash+(account+card)*0.9-parts)/2));
}
function workLogForm(c, edit){
  const office=state.me.role==='office';
  const worker=edit?.worker||c?.assignee||(office?'박병학':state.me.name);
  const v=(k,d='')=>esc(edit?(edit[k]??d):d);
  openModal(`<h2>${edit?'작업일지 수정':c?'완료 처리 · 작업 등록':'작업 등록'}</h2>
  ${office?'<label>담당 기사</label><select id="fWorker">'+techOptions('',worker)+'<option value="최태영"'+(worker==='최태영'?' selected':'')+'>최태영 (관리자)</option><option value="양지만"'+(worker==='양지만'?' selected':'')+'>양지만 (LH설치)</option></select>':`<p class="muted">담당: ${esc(state.me.name)}</p>`}
  <div class="cols"><div><label>작업일자</label><input id="fDate" type="date" value="${edit?esc(edit.date):today()}"></div>
  <div><label>고객명</label><input id="fCustomer" value="${v('customer',c?.customer||'')}"></div></div>
  <label><input id="fFree" type="checkbox" style="width:auto" ${edit?.is_free?'checked':''}> 무상 A/S</label>
  <label>현장 주소 *</label><input id="fAddress" value="${v('address',c?.address||'')}">
  <div class="cols"><div><label>고객 전화</label><input id="fPhone" value="${v('phone',c?.phone||'')}"></div>
  <div><label>보일러 모델</label><input id="fModel" value="${v('model',c?.model||'')}"></div></div>
  <label>접수 내용</label><input id="fReason" value="${v('reason',c?.symptom||'')}">
  <label>조치 내역 *</label><textarea id="fAction" rows="3">${edit?esc(edit.action||''):c&&c.type==='설치'?'설치':'수리 완료'}</textarea>
  <label>사용 부품 (고르면 재고에서 차감)</label>
  <div class="part-row"><input id="partSearch" class="grow" placeholder="부품 코드·이름 검색" autocomplete="off">
  <input id="partQty" class="qty" type="number" min="1" value="1"><button class="btn as" id="addPartBtn" type="button">추가</button></div>
  <div id="partResults"></div><div id="usedParts" style="margin:8px 0"></div>
  <button class="mini" id="tripBtn" type="button">＋ 기본출장비</button>
  <div class="cols">
    <div><label>현금</label><input id="fCash" type="number" min="0" inputmode="numeric" value="${v('cash')}"></div>
    <div><label>계좌이체</label><input id="fAccount" type="number" min="0" inputmode="numeric" value="${v('account')}"></div>
    <div><label>카드</label><input id="fCard" type="number" min="0" inputmode="numeric" value="${v('card')}"></div>
    <div><label>미수금</label><input id="fUnpaid" type="number" min="0" inputmode="numeric" value="${v('unpaid')}"></div>
  </div>
  <label>입금자명</label><input id="fDepositor" value="${v('depositor')}">
  <label><input id="fInstall" type="checkbox" style="width:auto" ${edit?.installChecked?'checked':''}> 설치 건 (설치 수당)</label>
  <div id="installBox" ${edit?.installChecked?'':'hidden'}><div class="cols">
    <div><label>추가금 현금</label><input id="fExtraCash" type="number" min="0" value="${v('extraCash')}"></div>
    <div><label>추가금 카드·계좌</label><input id="fExtraCard" type="number" min="0" value="${v('extraCardAcct')}"></div>
    <div><label>자재비</label><input id="fMat" type="number" min="0" value="${v('matCost')}"></div></div></div>
  <div class="cols"><div><label>부속원가</label><input id="fPartsPrice" type="number" min="0" value="${v('parts_price')}"></div>
  <div><label>기사수당 *</label><input id="fAllowance" type="number" min="0" value="${v('allowance')}"></div></div>
  <p class="muted small" id="allowHint"></p>
  <label><input id="fSalesFee" type="checkbox" style="width:auto" ${edit?.sales_fee?'checked':''}> 영업비 50,000원</label>
  <div class="save-bar"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">${edit?'수정 저장':c?'완료 저장':'저장'}</button></div>`);
  const used=edit?JSON.parse(JSON.stringify(edit.used_parts||[])):[];
  let picked=null, partsManual=false, allowManual=false;
  const num=id=>Number($(id).value)||0;
  const partsSum=()=>used.reduce((s,u)=>s+(u.price||0)*u.qty,0);
  const curWorker=()=>office?$('fWorker').value:state.me.name;
  const recalc=()=>{
    if(!allowManual){
      const a=calcAllowance(curWorker(),$('fFree').checked,$('fSalesFee').checked,$('fInstall').checked,
        num('fCash'),num('fAccount'),num('fCard'),num('fPartsPrice'),num('fExtraCash'),num('fExtraCard'),num('fMat'));
      if(a!==null) $('fAllowance').value=a;
    }
    $('allowHint').textContent=$('fFree').checked?'무상 A/S는 수당을 직접 입력합니다.'
      :$('fSalesFee').checked?'영업비 50,000원이 따로 기록됩니다.'
      :$('fInstall').checked?'설치 수당 90,000원 + 추가금 계산'
      :'자동 계산 · (현금 + (계좌+카드)×0.9 − 부속원가) ÷ 2';
  };
  const drawUsed=()=>{
    $('usedParts').innerHTML=used.length?used.map((u,i)=>`<span class="chip part-chip">${esc(u.name)} ×${u.qty} <button data-rm="${i}">✕</button></span>`).join(' '):'<span class="muted">선택한 부품이 없습니다.</span>';
    document.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{const old=partsSum();used.splice(Number(b.dataset.rm),1);
      $('fPartsPrice').value=partsManual?Math.max(0,num('fPartsPrice')-(old-partsSum())):partsSum();allowManual=false;drawUsed();recalc();});
  };
  if(edit && !(edit.parts_price>0) && partsSum()>0) $('fPartsPrice').value=partsSum();
  drawUsed(); recalc();
  const drawResults=()=>{
    const q=$('partSearch').value.trim().toLowerCase();
    if(!q){$('partResults').innerHTML='';return;}
    const list=state.parts.filter(p=>p.name.toLowerCase().includes(q)).slice(0,30);
    $('partResults').innerHTML=list.map(p=>`<button class="part-result" data-part="${esc(p.id)}">${esc(p.name)} · 사무실 ${p.count}개${state.me.role==='tech'?' · 내 보유 '+(p.myHolding||0)+'개':''} · ${won(p.price)}</button>`).join('')
      ||'<p class="muted small">찾는 부품이 없습니다.</p>';
    document.querySelectorAll('[data-part]').forEach(b=>b.onclick=()=>{
      picked=state.parts.find(x=>x.id===b.dataset.part);
      $('partSearch').value=picked.name; $('partResults').innerHTML=''; $('partQty').focus();
    });
  };
  $('partSearch').oninput=()=>{picked=null;drawResults();};
  const addUsed=(p,qty)=>{
    const oldSum=partsSum();
    const old=used.find(u=>u.id===p.id); if(old)old.qty+=qty; else used.push({id:p.id,name:p.name,qty,price:p.price||0});
    $('fPartsPrice').value=partsManual?num('fPartsPrice')+(partsSum()-oldSum):partsSum();
    allowManual=false; drawUsed(); recalc();
  };
  $('addPartBtn').onclick=()=>{
    const p=picked||state.parts.find(x=>x.name===$('partSearch').value.trim());
    if(!p) return toast('검색 결과에서 부품을 고르세요');
    addUsed(p,Math.max(1,Number($('partQty').value)||1));
    $('partSearch').value=''; picked=null; $('partSearch').focus();
  };
  $('tripBtn').onclick=()=>addUsed({id:'trip',name:'기본출장비',price:0},1);
  ['fCash','fAccount','fCard','fUnpaid','fExtraCash','fExtraCard','fMat'].forEach(id=>$(id).oninput=()=>{allowManual=false;recalc();});
  $('fPartsPrice').oninput=()=>{partsManual=true;allowManual=false;recalc();};
  $('fAllowance').oninput=()=>{allowManual=true;};
  ['fFree','fSalesFee'].forEach(id=>$(id).onchange=()=>{allowManual=false;recalc();});
  $('fInstall').onchange=()=>{$('installBox').hidden=!$('fInstall').checked;allowManual=false;recalc();};
  if(office)$('fWorker').onchange=()=>{allowManual=false;recalc();};
  $('cancelBtn').onclick=closeModal;
  $('saveBtn').onclick=async()=>{
    recalc();
    const clean=cleanCallMemo({customer:$('fCustomer').value,address:$('fAddress').value,phone:$('fPhone').value,symptom:$('fReason').value,materialMemo:''});
    const body={id:edit?edit.id:crypto.randomUUID(),caseId:edit?(edit.caseId||''):c?.id||'',
      worker:curWorker(),date:$('fDate').value,is_free:$('fFree').checked,
      customer:clean.customer,address:clean.address,phone:clean.phone,model:$('fModel').value,
      reason:clean.symptom,action:$('fAction').value,used_parts:used,
      cash:num('fCash'),account:num('fAccount'),card:num('fCard'),unpaid:num('fUnpaid'),depositor:$('fDepositor').value,
      parts_price:num('fPartsPrice'),allowance:num('fAllowance'),
      installChecked:$('fInstall').checked,extraCash:num('fExtraCash'),extraCardAcct:num('fExtraCard'),matCost:num('fMat')};
    try{
      if(edit){body.sales_fee=$('fSalesFee').checked&&!body.is_free?50000:0;
        body.install_fee=edit.install_fee||0;
        await rpc('kas_update_work_log',body); toast('수정했습니다');}
      else{body.sales_fee_checked=$('fSalesFee').checked;
        await api('/api/work-logs',{method:'POST',body}); toast('작업일지를 저장했습니다');}
      closeModal(); tab='작업일지'; logDate=body.date; await refresh();
    }catch(e){toast(e.message);}
  };
}
function renderParts(){
  const q=query.trim().toLowerCase();
  const list=state.parts.filter(p=>!q||p.name.toLowerCase().includes(q));
  const office=state.me.role==='office';
  const total=state.parts.reduce((s,p)=>s+p.count,0);
  const zero=state.parts.filter(p=>p.count===0).length;
  const mine=state.parts.filter(p=>(p.myHolding||0)>0);
  const low=state.parts.filter(p=>p.count<=1).length;
  let html=`<input class="search" id="partSearch" placeholder="🔍 부품명 검색" value="${esc(query)}">
  <section class="card"><div class="summary">
    ${office?`<div><div class="muted small">사무실 재고</div><div class="title">${total}개</div></div><div><div class="muted small">부품 종류</div><div class="title">${state.parts.length}종</div></div><div><div class="muted small">품절</div><div class="title">${zero}종</div></div><div><div class="muted small">부족 품목</div><div class="title">${low}종</div></div>`
    :`<div><div class="muted small">내 보유</div><div class="title">${mine.length}종 · ${mine.reduce((s,p)=>s+p.myHolding,0)}개</div></div><div><div class="muted small">부품 종류</div><div class="title">${state.parts.length}종</div></div><div class="muted small">전체 총괄은 사무실만 봅니다</div><div class="muted small">사무실 재고는 가져갈 때 확인합니다</div>`}
  </div></section>`;
  if(office) html+=`<section class="card"><div class="title">새 부품 등록</div><div class="row"><input id="newPartName" class="grow" placeholder="부품 이름" style="margin:0"><input id="newPartCount" type="number" min="0" value="0" style="width:90px;margin:0"><button class="btn inst" id="newPartBtn">추가</button></div></section>`;
  list.slice(0,250).forEach(p=>{
    const holdings=office&&p.holdings?Object.entries(p.holdings).map(([n,q])=>`${n} ${q}`).join(' · '):'';
    html+=`<section class="card"><div class="row"><span class="title grow">${esc(p.name)}</span><span class="badge ${p.count===0?'free':''}">사무실 ${p.count}개</span></div>
    <div class="muted">${won(p.price)}${office?` · 기사 보유 ${p.heldTotal||0}개${holdings?' ('+esc(holdings)+')':''}`:` · 내 보유 ${p.myHolding||0}개`}</div>
    <div class="case-actions">
      <button data-move="take" data-id="${p.id}">가져가기</button>
      <button data-move="return" data-id="${p.id}">반납</button>
      <button data-move="xfer" data-id="${p.id}">기사끼리 이동</button>
      ${office?`<button data-inbound="${p.id}">입고·수량 조정</button>`:''}
    </div></section>`;
  });
  $('view').innerHTML=html;
  $('partSearch').oninput=e=>{query=e.target.value;const pos=e.target.selectionStart;renderParts();const el=$('partSearch');el.focus();el.setSelectionRange(pos,pos);};
  if(office) $('newPartBtn').onclick=async()=>{
    try{await api('/api/parts',{method:'POST',body:{name:$('newPartName').value,count:$('newPartCount').value}});await refresh();}catch(e){toast(e.message);}
  };
  document.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>moveForm(state.parts.find(p=>p.id===b.dataset.id),b.dataset.move));
  document.querySelectorAll('[data-inbound]').forEach(b=>b.onclick=()=>inboundForm(state.parts.find(p=>p.id===b.dataset.inbound)));
}
function moveForm(part,kind){
  const office=state.me.role==='office';
  const title={take:'부품 가져가기',return:'부품 반납',xfer:'기사끼리 이동'}[kind];
  openModal(`<h2>${title}</h2><p class="muted">${esc(part.name)} · 사무실 ${part.count}개${office?'':' · 내 보유 '+(part.myHolding||0)+'개'}</p>
  ${office?'<label>기사</label><select id="fWorker">'+['박병학','신동하','이상민'].map(n=>`<option>${n}</option>`).join('')+'</select>':''}
  ${kind==='xfer'?'<label>받는 기사</label><select id="fTo">'+['박병학','신동하','이상민'].filter(n=>office||n!==state.me.name).map(n=>`<option>${n}</option>`).join('')+'</select>':''}
  <label>수량</label><input id="fQty" type="number" min="1" value="1">
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">저장</button></div>`);
  $('cancelBtn').onclick=closeModal;
  $('saveBtn').onclick=async()=>{
    try{await api('/api/part-moves',{method:'POST',body:{partId:part.id,kind,qty:$('fQty').value,worker:office?$('fWorker').value:'',toWorker:kind==='xfer'?$('fTo').value:''}});closeModal();await refresh();}catch(e){toast(e.message);}
  };
}
function inboundForm(part){
  openModal(`<h2>입고·수량 조정</h2><p class="muted">${esc(part.name)} · 현재 사무실 ${part.count}개</p>
  <label>더하거나 뺄 수량 (입고는 +, 조정 차감은 -)</label><input id="fQty" type="number" value="1">
  <label>단가</label><input id="fPrice" type="number" min="0" value="${part.price||0}">
  <div class="row"><button class="btn ghost grow" id="cancelBtn">취소</button><button class="btn inst grow" id="saveBtn">저장</button></div>`);
  $('cancelBtn').onclick=closeModal;
  $('saveBtn').onclick=async()=>{
    try{await api('/api/parts',{method:'POST',body:{partId:part.id,qty:$('fQty').value,price:$('fPrice').value}});closeModal();await refresh();}catch(e){toast(e.message);}
  };
}
function renderSettings(){
  const office=state.me.role==='office';
  let html=`<section class="card"><h2>내 상태</h2><div class="row">${['대기중','예약중','작업중','휴무'].map(s=>`<button class="mini" data-status="${s}">${s==='대기중'?'🟢':s==='예약중'?'🟡':s==='작업중'?'🔴':'⚫'} ${s}</button>`).join('')}</div>
  <p class="muted">휴무인 기사는 자동 배정에서 빠집니다.</p></section>`;
  if(office){
    html+=`<section class="card"><h2>기사 비밀번호</h2><p class="muted">처음 들어갈 기사에게 비밀번호 설정을 열어주세요. 잊었으면 초기화하면 다시 본인이 정합니다.</p>
    ${state.technicians.map(t=>`<div class="row" style="padding:8px 0;border-bottom:1px solid #e3e8f0"><span class="grow"><b>${esc(t.name)}</b> <span class="muted">${esc(t.team)}팀 · ${t.pinSet?'비밀번호 있음':t.claimOpen?'설정 열림':'설정 닫힘'}</span></span>
    ${t.pinSet?`<button class="mini" data-reset="${esc(t.name)}">초기화</button>`:`<button class="mini" data-open="${esc(t.name)}">설정 열기</button>`}</div>`).join('')}</section>
    <section class="card"><h2>배정 가중치</h2><p class="muted">신동하 기본 120%. 0이면 자동 배정에서 빠집니다.</p>
    ${state.technicians.map(t=>`<div class="row"><span class="grow">${esc(t.name)} (${esc(t.team)}팀)</span><button class="mini" data-weight="${esc(t.name)}" data-delta="-10">−</button><b>${t.weight}%</b><button class="mini" data-weight="${esc(t.name)}" data-delta="10">+</button></div>`).join('')}</section>
    <section class="card"><h2>백업·복원</h2><p class="muted">백업 파일에는 고객 정보가 들어갑니다. 안전한 곳에 보관하세요.</p>
    <div class="row"><button class="btn inst" id="backupBtn">백업 파일 저장</button><label class="btn ghost">백업 불러오기<input id="restoreFile" type="file" accept="application/json" hidden></label></div></section>`;
  } else {
    html+=`<section class="card"><h2>비밀번호</h2><p class="muted">비밀번호를 잊으면 사무실에서 초기화해 달라고 하세요.</p></section>`;
  }
  html+=`<section class="card"><h2>휴대폰에 설치</h2><p class="muted">브라우저 메뉴에서 “홈 화면에 추가”를 누르면 앱처럼 열립니다. 이 페이지를 연 주소를 사용하세요.</p></section>`;
  $('view').innerHTML=html;
  document.querySelectorAll('[data-status]').forEach(b=>b.onclick=async()=>{
    try{await api('/api/tech-status',{method:'POST',body:{status:b.dataset.status}});toast('상태를 바꿨습니다');await refresh();}catch(e){toast(e.message);}
  });
  document.querySelectorAll('[data-reset]').forEach(b=>b.onclick=async()=>{
    if(!confirm(b.dataset.reset+' 비밀번호를 초기화할까요?')) return;
    await api('/api/settings',{method:'POST',body:{resetTech:b.dataset.reset}});await refresh();
  });
  document.querySelectorAll('[data-open]').forEach(b=>b.onclick=async()=>{
    await api('/api/settings',{method:'POST',body:{openClaim:b.dataset.open}});await refresh();
  });
  document.querySelectorAll('[data-weight]').forEach(b=>b.onclick=async()=>{
    const t=state.technicians.find(x=>x.name===b.dataset.weight);
    const weights={}; weights[t.name]=Math.min(300,Math.max(0,t.weight+Number(b.dataset.delta)));
    await api('/api/settings',{method:'POST',body:{weights}});await refresh();
  });
  const backupBtn=$('backupBtn');
  if(backupBtn) backupBtn.onclick=async()=>{
    try{
      const r=await api('/api/backup');
      const blob=new Blob([JSON.stringify(r.backup,null,2)],{type:'application/json'});
      const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
      a.download='kiturami-supabase-backup-'+today()+'.json'; a.click();
      URL.revokeObjectURL(a.href);
    }catch(e){toast(e.message);}
  };
  const restore=$('restoreFile');
  if(restore) restore.onchange=()=>toast('복원은 Supabase 대시보드에서 SQL로 합니다. 백업 파일을 보관해 두세요.');
}
async function uploadPhoto(file, meta){
  if(!file) return;
  try{
    const dataUrl=await compressImage(file);
    await api('/api/photos',{method:'POST',body:{...meta,dataUrl}});
    toast('사진을 올렸습니다'); await refresh();
  }catch(e){toast(e.message);}
}
function compressImage(file){
  return new Promise((resolve,reject)=>{
    const img=new Image(); const url=URL.createObjectURL(file);
    img.onload=()=>{
      const scale=Math.min(1,1600/Math.max(img.width,img.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(img.width*scale); canvas.height=Math.round(img.height*scale);
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg',0.8));
    };
    img.onerror=reject; img.src=url;
  });
}
loadBootstrap().then(async()=>{
  try{ await enter(); }catch(e){ /* 로그인 전 */ }
}).catch(e=>toast(e.message));
