(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {parse, services, searchUrl} = window.MalDive;
  const recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const storageKey = 'maldive:' + new URL('./', location.href).pathname + ':tasks1';
  const isPreview = location.protocol === 'file:';
  const defaultHint = '한마디로 여러 곳을 검색해 보세요';
  const main = $('input');
  let state = null, hearing = null, installOffer = null, busy = false, speechTimer;
  let notice = '', draftState = '';
  function clearDraftState() {notice='';draftState='';}
  const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isReceipt = t => ['search','share','gpt'].includes(t?.type);
  function error(text = '') {
    $('error').textContent = text; $('error').hidden = !text;
    if (text) $('error').scrollIntoView({block:'nearest'});
  }
  function guide(title, message) {
    $('heading').textContent=title;
    $('guide').textContent=message;
    if (!$('dialog').open) $('dialog').showModal();
  }
  function updateInput(text) {
    main.value=text;
    main.style.height='auto';
    main.style.height=Math.min(144,main.scrollHeight)+'px';
  }
  main.addEventListener('input',()=>{updateInput(main.value); error();});
  main.addEventListener('keydown', ev=>{
    if (ev.key==='Enter' && !ev.shiftKey && !ev.isComposing && ev.keyCode!==229) {
      ev.preventDefault(); $('command').requestSubmit();
    }
  });
  function persist() {
    try {
      if (state) sessionStorage.setItem(storageKey, JSON.stringify({text:state.text, marks:state.marks}));
      else sessionStorage.removeItem(storageKey);
      return true;
    } catch { return false; }
  }
  function restore() {
    if (state) return;
    try {
      const data=JSON.parse(sessionStorage.getItem(storageKey));
      if (!data) return;
      const tasks=parse(data.text);
      if (!Array.isArray(data.marks) || tasks.length!==data.marks.length) return;
      if (!data.marks.every((s,i)=>isReceipt(tasks[i]) ?
        ['waiting','opened','seen','skipped','handed','copied'].includes(s) : ['waiting','local'].includes(s))) return;
      state={text:data.text,tasks,marks:data.marks};
    } catch { /* Some WebViews do not provide temporary storage. */ }
  }
  function index() {return state.marks.findIndex(m=>m==='waiting'||m==='opened');}
  function nextTask() {return state?.tasks[index()];}
  function element(tag,text,cls) {
    const el=document.createElement(tag);
    if (cls) el.className=cls;
    el.textContent=text; return el;
  }
  function action(text,fn,primary=false) {
    const el=element('button',text,primary?'primary':'');
    el.type='button'; el.disabled=busy;
    el.addEventListener('click',()=>{cancelSpeech();fn();});
    $('actions').append(el);
  }
  function reveal() {
    $('sessionTitle').focus({preventScroll:true});
    $('sessionTitle').scrollIntoView({block:'nearest'});
    if (window.innerWidth < 850) $('sessionTitle').scrollIntoView({block:'start'});
  }
  const typeName={calc:'계산',note:'임시 메모',share:'공유할 문구',gpt:'ChatGPT에 보낼 질문'};
  const statusName={waiting:'대기',opened:'직접 확인 필요',seen:'직접 확인함',local:'완료',skipped:'건너뜀',handed:'공유창에 전달',copied:'복사함'};
  const glyph={naver:'N',map:'지도',google:'G',youtube:'▶',wiki:'W',share:'↗',gpt:'AI',note:'✎',calc:'='};
  function draw() {
    $('session').hidden=!state;
    $('examples').hidden=!!state && index()!==-1;
    $('clear').disabled=busy;
    $('steps').replaceChildren(); $('actions').replaceChildren(); $('current').textContent='';
    if (!state) return;
    const ix=index(), {tasks,marks}=state;
    $('sessionTitle').textContent=ix<0?'작업 기록':'진행 상황  '+(ix+1)+' / '+tasks.length;
    tasks.forEach((task,n)=>{
      const k=task.service||task.type;
      const row=document.createElement('li');
      if (n===ix) row.setAttribute('aria-current','step');
      const detail=document.createElement('div');
      const label=services[k]?.name||typeName[k];
      detail.append(element('small',label+' · '+statusName[marks[n]]),
        element('b',task.query+(marks[n]==='local' && task.answer?' = '+task.answer:'')));
      row.append(element('span',glyph[k],'badge '+k),detail);
      $('steps').append(row);
    });
    const focusRow=$('steps').children[ix===-1?tasks.length-1:ix];
    if (focusRow) $('steps').scrollTop+=focusRow.getBoundingClientRect().bottom-$('steps').getBoundingClientRect().bottom;
    const say=msg=>{$('current').textContent=[notice,msg].filter(Boolean).join('\n');};
    if (ix===-1) {
      const summary=[];
      if (marks.includes('seen')) summary.push('직접 확인한 검색 '+marks.filter(m=>m==='seen').length+'건');
      if (marks.includes('skipped')) summary.push('건너뛴 작업 '+marks.filter(m=>m==='skipped').length+'건');
      if (marks.includes('handed')||marks.includes('copied')) summary.push('공유 준비 후 실제 전송 여부는 확인할 수 없어요.');
      if (tasks.some(t=>t.type==='note')) summary.push('메모는 이 작업을 닫거나 새 명령을 실행하면 사라져요.');
      say(summary.join('\n') || '계산 결과를 확인하세요.');
      action('새 명령',clearSession,true); return;
    }
    const t=tasks[ix];
    if (t.type==='search') {
      const name=services[t.service].name;
      if (marks[ix]==='opened') {
        const follow=tasks[ix+1];
        say(name+' 결과를 확인하셨나요? 페이지를 보지 못했다면 다시 열어 보세요.');
        action(follow?.type==='search'?'확인했어요 · '+services[follow.service].name+' 열기':
          follow?'확인했어요 · 다음 작업':'결과를 확인했어요',()=>finish('seen'),true);
        action('다시 열기',openSearch);
      } else {
        say(navigator.onLine?'검색 결과를 보고 뒤로 가기 또는 말다이브로 돌아오세요.':'인터넷에 연결한 뒤 검색을 열어 주세요.');
        action(name+' 검색 결과 열기',openSearch,true);
      }
    } else {
      say(t.type==='gpt'?'질문을 복사한 뒤 ChatGPT에 직접 붙여 넣으세요. 계정과 자동 연결되지 않아요.':
        '공유창에서 카카오톡 등 원하는 앱과 상대를 직접 선택하세요.'+(t.query.includes('\nhttps://')?' 링크는 검색 결과 페이지 주소예요.':''));
      if (t.type==='share' && navigator.share) action('공유창 열기',shareDraft,true);
      action(t.type==='gpt'?'질문 복사':'내용 복사',copyDraft,t.type==='gpt'||!navigator.share);
      if (t.type==='gpt') action('ChatGPT 열기',()=>{if(persist())location.assign('https://chatgpt.com/');else error('먼저 질문을 복사해 주세요.');});
      if (draftState==='copied') action('질문 복사로 마치기',()=>finish('copied'));
      if (draftState==='manual') {
        const field=element('textarea','');
        field.readOnly=true;field.value=t.query;field.setAttribute('aria-label','직접 복사할 내용');
        $('actions').prepend(field);
      }
    }
    action('건너뛰기',()=>finish('skipped'));
  }
  function clearSession() {
    if (busy) return;
    cancelSpeech(); state=null; clearDraftState();persist(); draw(); error();
    updateInput(''); $('hint').textContent=defaultHint;
    $('talk').focus({preventScroll:true}); window.scrollTo(0,0);
  }
  function process(auto) {
    while (nextTask() && !isReceipt(nextTask())) state.marks[index()]='local';
    persist(); draw(); reveal();
    if (auto && nextTask()?.type==='search' && !document.hidden) openSearch();
  }
  function finish(mark) {
    if (!state || index()<0) return;
    state.marks[index()]=mark;
    error();clearDraftState();process(mark==='seen');
  }
  function openSearch() {
    const t=nextTask();
    if (!t || t.type!=='search' || busy) return;
    if (!navigator.onLine) {error('인터넷 연결 후 다시 열어 주세요.'); return;}
    const ix=index(), before=state.marks[ix];
    state.marks[ix]='opened';
    if (!persist() && state.tasks.length>1) {
      state.marks[ix]=before; error('이 브라우저에서 다음 작업을 기억할 수 없어요. 일반 Chrome 창에서 열어 주세요.');return;
    }
    error();draw();
    try {location.assign(searchUrl(t.service,t.query));}
    catch {state.marks[ix]=before;persist();draw();error('페이지를 열 수 없어요. 다시 시도해 주세요.');}
  }
  async function shareDraft() {
    const t=nextTask();
    if (t?.type!=='share' || busy) return;
    busy=true; draw();
    try {
      await navigator.share({text:t.query});
      busy=false;finish('handed');
    } catch(e) {
      busy=false;draw();
      if (e.name!=='AbortError') error('공유창을 열 수 없어요. 내용을 복사해서 사용하세요.');
    }
  }
  async function copyDraft() {
    error();
    const t=nextTask();
    if (!['share','gpt'].includes(t?.type) || busy) return;
    busy=true;draw();
    try {
      await navigator.clipboard.writeText(t.query);
      busy=false;
      if (t.type==='gpt') {
        draftState='copied';notice='질문을 복사했어요.';draw();
      } else finish('copied');
    } catch {
      busy=false;draftState='manual';notice='';draw();
      $('actions').querySelector('textarea').select();
      error('자동 복사가 안 돼요. 선택된 글을 직접 복사해 주세요.');
    }
  }
  function run(auto) {
    if (busy||hearing) return;
    error();
    try {
      const text=main.value.trim(), tasks=parse(text);
      clearDraftState();state={text,tasks,marks:tasks.map(()=>'waiting')};
    } catch(e) {error(e.message);return;}
    updateInput('');main.blur();$('hint').textContent=defaultHint;process(auto);
  }
  $('command').addEventListener('submit',e=>{e.preventDefault();run(true);});
  $('clear').addEventListener('click',clearSession);
  document.querySelectorAll('.examples button').forEach(btn=>btn.addEventListener('click',()=>{
    if (busy) return;
    cancelSpeech();error();updateInput(btn.querySelector('b').textContent);
    main.focus();main.scrollIntoView({block:'center'});main.setSelectionRange(main.value.length,main.value.length);
  }));
  function listening(on) {
    $('sea').classList.toggle('listening',on);
    $('talk').setAttribute('aria-pressed',String(on));
    $('talkLabel').textContent=on?'말하기 끝내기':'눌러서 말하기';
    $('mini').querySelector('span').textContent=on?'끝내기':'말하기';
    $('abort').hidden=!on;main.readOnly=on;$('run').disabled=on;$('instant').disabled=on;
    if (on) $('hint').textContent='듣고 있어요…';
  }
  function cancelSpeech(message) {
    if (!hearing) return;
    const old=hearing;hearing=null;clearTimeout(speechTimer);
    try {old.abort();} catch {}
    listening(false);updateInput(old.original);$('hint').textContent=message||defaultHint;
  }
  function startSpeech() {
    if (busy) return;
    if (hearing) {
      try {hearing.stop();} catch {cancelSpeech();}
      return;
    }
    if (!recognition || !window.isSecureContext || isPreview) {
      guide('글로 명령해 주세요',isPreview?'파일 미리보기에서는 직접 입력만 지원해요. 설치된 웹앱이나 HTTPS 주소에서 마이크를 사용할 수 있어요.':'이 환경에서는 음성 인식을 쓸 수 없어요. 휴대폰 Chrome에서 보안 연결로 열거나 직접 입력하세요.');return;
    }
    error();window.scrollTo(0,0);
    try {
      const rec=new recognition();
      rec.original=main.value;rec.lang='ko-KR';rec.interimResults=true;rec.continuous=false;rec.maxAlternatives=1;
      hearing=rec;listening(true);
      const auto=$('instant').checked;
      rec.onresult=e=>{
        if (hearing!==rec || document.hidden) return;
        const results=Array.from(e.results);
        const words=results.map(r=>r[0].transcript).join(' ').trim();
        updateInput(words);
        if (!results.length || !results.every(r=>r.isFinal) || !words) return;
        hearing=null;clearTimeout(speechTimer);listening(false);
        try {rec.stop();} catch {}
        if (auto && $('instant').checked) run(true);
        else {$('hint').textContent='내용을 확인하고 위쪽 화살표를 누르세요.';main.scrollIntoView({block:'nearest'});}
      };
      rec.onerror=e=>{
        if (hearing!==rec) return;
        cancelSpeech(({'not-allowed':'마이크가 허용되지 않았어요. 직접 입력해 주세요.','network':'음성 인식 연결 실패 · 글로 입력해 주세요.','audio-capture':'마이크를 사용할 수 없어요.'})[e.error]||'잘 듣지 못했어요. 다시 말해 주세요.');
      };
      rec.onend=()=>{if (hearing===rec) cancelSpeech('다시 말하거나 글로 입력해 주세요.');};
      speechTimer=setTimeout(()=>cancelSpeech('듣기를 멈췄어요. 다시 눌러 주세요.'),30000);
      rec.start();
    } catch {cancelSpeech();error('음성 인식을 시작하지 못했어요. 직접 입력해 주세요.');}
  }
  $('talk').addEventListener('click',startSpeech);
  $('mini').addEventListener('click',startSpeech);
  $('abort').addEventListener('click',()=>cancelSpeech());
  $('instant').addEventListener('change',()=>{
    try {sessionStorage.setItem(storageKey+':instant',$('instant').checked?'on':'off');}catch{}
    $('hint').textContent=$('instant').checked?'말한 검색어를 해당 사이트에 바로 보내요.':defaultHint;
  });
  try {$('instant').checked=sessionStorage.getItem(storageKey+':instant')==='on';}catch{}
  document.addEventListener('visibilitychange',()=>{if (document.hidden) cancelSpeech();});
  window.addEventListener('pagehide',()=>cancelSpeech());
  new IntersectionObserver(([entry])=>{$('mini').hidden=entry.isIntersecting;},{rootMargin:'-60px 0px 0px 0px'}).observe($('talk'));
  $('dismiss').onclick=$('okay').onclick=()=>$('dialog').close();
  $('info').onclick=()=>{
    cancelSpeech();
    guide('말다이브 사용 방법','한 문장으로 여러 곳에서 검색해요.\n“네이버에서 부산 날씨 검색하고 유튜브에서 여행 영상 찾아 줘”\n\n네이버·유튜브·구글·네이버 지도·위키백과를 지원해요. 검색 결과를 보고 돌아와 확인을 누르면 다음 작업이 이어져요. 다른 앱의 화면을 읽거나 버튼을 누를 수는 없어요.\n\n“우유 사기 메모해 줘”는 임시 메모를 만들어요. “챗지피티에게 여행 계획 물어봐”는 복사할 질문을 준비해요. 구독 계정에 자동 연결되지 않아요.\n\n명령과 진행 상태는 이 탭에 임시 저장돼요. 작업을 닫으면 지워져요. 검색어는 해당 사이트에 전달되고 기록에 남을 수 있어요. 음성 인식은 브라우저 제공 서버를 이용할 수 있어요. 민감한 정보는 입력하지 마세요.');
  };
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault(); installOffer=e;});
  window.addEventListener('appinstalled',()=>{installOffer=null;$('install').hidden=true;});
  $('install').hidden=isInstalled();
  $('install').onclick=async()=>{
    cancelSpeech();
    if (installOffer) {
      const event=installOffer;installOffer=null;
      try {await event.prompt();await event.userChoice;return;}catch{}
    }
    guide('홈 화면에 설치',isPreview?'이 파일은 화면과 명령을 시험하는 미리보기예요. 설치하려면 말다이브의 HTTPS 주소를 Chrome에서 열어야 해요.':
      '휴대폰 Chrome에서 이 페이지를 열고 오른쪽 위 ⋮ → 설치 및 바로가기 만들기 → 설치를 누르세요. 버전에 따라 ‘홈 화면에 추가’나 ‘앱 설치’로 보일 수 있어요.\n\n설치가 보이지 않으면 주소가 https로 시작하는지 확인하고 일반 Chrome 창에서 다시 열어 보세요.');
  };
  function network() {
    $('offline').hidden=navigator.onLine;
    if(state&&!busy&&($('session').hidden||nextTask()?.type==='search')) draw();
  }
  window.addEventListener('online',network);window.addEventListener('offline',network);
  window.addEventListener('pageshow',()=>{restore();network();if(state&&nextTask()&&state.marks[index()]==='opened') reveal();});
  restore();network();
  if (isPreview) {
    $('install').querySelector('span').textContent='설치 안내';
    $('speechNotice').textContent='파일 미리보기 · 글로 입력해 보세요. 설치와 음성은 HTTPS에서 지원해요.';
  } else if ('serviceWorker' in navigator && window.isSecureContext) {
    function updateBanner(text) {$('update').textContent=text;$('update').hidden=false;}
    const failed=()=>updateBanner('오프라인용 파일을 준비하지 못했어요. 연결된 상태에서 이용하세요.');
    const ready=()=>updateBanner('새 버전이 준비됐어요. 작업을 마치고 말다이브 창을 모두 닫았다가 열어 주세요.');
    navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
      function track() {
        const worker=reg.installing;
        if (!worker) return;
        const check=()=>{
          if (worker.state==='redundant'&&!reg.active) failed();
          if (worker.state==='installed'&&navigator.serviceWorker.controller) ready();
        };
        worker.addEventListener('statechange',check);check();
      }
      if (reg.waiting) ready();
      if (!reg.installing && !reg.waiting && !reg.active) failed();
      reg.addEventListener('updatefound',track);track();
    }).catch(failed);
  }
})();
