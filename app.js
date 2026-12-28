(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {parse, services, searchUrl} = window.MalDive;
  const recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const storageKey = 'maldive:' + new URL('./', location.href).pathname + ':tasks2';
  const isPreview = location.protocol === 'file:';
  const defaultHint = '한 번 말하면 조회부터 메모까지 이어서 해요';
  const main = $('input');
  let state = null, hearing = null, installOffer = null, busy = false, speechTimer;
  let notice = '', draftState = '';
  function clearDraftState() {notice='';draftState='';}
  const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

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
  // Only the current run can change this tab. A navigation ticket belongs to
  // one entry of browser history, not to every focus/visibility event.
  const {canCheck,lookup,sourceUrl}=window.MalDive;
  const pendingMarks=['waiting','opened','checking'];
  let activeRequest=null, resumeTimer=0, leaving=false, resuming=false, backPending=false;
  const index=()=>state.marks.findIndex(m=>pendingMarks.includes(m));
  const nextTask=()=>state?.tasks[index()];
  function persist() {
    try {
      if (state) {
        const {text,marks,results,automatic,ticket}=state;
        sessionStorage.setItem(storageKey, JSON.stringify({text,marks,results,automatic,ticket}));
      } else sessionStorage.removeItem(storageKey);
      return true;
    } catch {return false;}
  }
  function restore() {
    if (state) return;
    try {
      const data=JSON.parse(sessionStorage.getItem(storageKey));
      if (!data) return;
      const tasks=parse(data.text);
      if (!Array.isArray(data.marks) || tasks.length!==data.marks.length ||
          !Array.isArray(data.results)||tasks.length!==data.results.length) return;
      if (data.results.some(x=>x!==null && (!x||typeof x.text!=='string'||x.text.length>12000))) return;
      if (data.marks.some(m=>!Object.hasOwn(statusName,m))) return;
      const marks=data.marks.map(m=>m==='checking'?'waiting':m);
      state={text:data.text,tasks,marks,results:data.results,automatic:data.automatic===true,ticket:data.ticket};
    } catch {}
  }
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
    $('sessionTitle').scrollIntoView({block:window.innerWidth<850?'start':'nearest'});
  }
  const typeName={calc:'계산',note:'임시 메모',record:'결과 메모',share:'공유할 문구',gpt:'ChatGPT에 보낼 질문'};
  const statusName={waiting:'대기',checking:'조회 중',verified:'조회 결과 확인',related:'관련 문서만 발견',empty:'결과 없음',failed:'확인 실패',blocked:'입력 보류',opened:'열기 요청',unknown:'외부 결과 미확인',local:'완료',skipped:'건너뜀',handed:'공유창에 전달',copied:'복사함'};
  const glyph={naver:'N',map:'지도',google:'G',youtube:'▶',wiki:'W',dictionary:'가',weather:'☀',share:'↗',gpt:'AI',note:'✎',record:'✎',calc:'='};
  function evidence(i) {
    const t=state.tasks[i], r=state.results[i],mark=state.marks[i];
    if (mark==='local' && t.type==='calc') return t.query+' = '+t.answer;
    if (mark!=='verified'||!r?.text) return '';
    const source=sourceUrl(t,r);
    if(!source) return '';
    return r.text+'\n'+(t.service==='weather'?'Open-Meteo':services[t.service].name)+' · '+source;
  }
  const draft=t=>t.from===undefined?t.query:evidence(t.from);
  function draw() {
    $('session').hidden=!state;
    $('examples').hidden=!!state && index()!==-1;
    $('clear').disabled=busy;
    $('steps').replaceChildren(); $('actions').replaceChildren(); $('current').textContent='';
    if (!state) return;
    const ix=index(), {tasks,marks,results}=state;
    $('sessionTitle').textContent=ix<0?'작업 결과':'진행 상황  '+(ix+1)+' / '+tasks.length;
    const summarized=ix<0&&tasks.some((t,i)=>t.type==='record'&&marks[i]==='local');
    tasks.forEach((task,n)=>{
      const k=task.service||task.type,mark=marks[n],r=results[n];
      const row=document.createElement('li');row.dataset.status=mark;
      if (n===ix) row.setAttribute('aria-current','step');
      const detail=document.createElement('div');
      const label=services[k]?.name||typeName[k];
      detail.append(element('small',label+' · '+statusName[mark]));
      const memo=mark==='local'&&['note','record'].includes(task.type);
      if (memo) {
        const field=element('textarea','');
        field.className='memo';field.setAttribute('aria-label','임시 메모 '+(n+1));
        field.maxLength=12000;field.spellcheck=false;
        const expected=r?.text??task.query;
        field.value=expected;field.rows=Math.min(7,Math.max(2,expected.split('\n').length+1));
        detail.append(field);
        if(field.value===expected){
          const label=detail.querySelector('small');
          label.textContent=typeName[task.type]+' · 입력 확인';
          const owner=state;
          field.addEventListener('input',()=>{
            if(owner!==state)return;
            state.results[n]={text:field.value};
            label.textContent=typeName[task.type]+(persist()?' · 수정됨':' · 이 화면에서만 유지');
          });
        } else {
          marks[n]='failed';row.dataset.status='failed';detail.querySelector('small').textContent='메모 입력 실패';
          persist();
        }
      } else if (task.type!=='record' || !r) detail.append(element('b',(task.type==='share'?draft(task):task.query)+(mark==='local'&&task.answer?' = '+task.answer:'')));
      if (!memo&&r?.text) {
        const answer=element('p',r.text,'answer');
        let body=detail;
        if (summarized&&mark==='verified') {
          body=document.createElement('details');
          body.append(element('summary','내용과 출처 보기'));
          detail.append(body);
        }
        body.append(answer);
        if (mark==='verified'||mark==='related') {
          const source=sourceUrl(task,r);
          if (source) {
            const a=element('a',task.service==='weather'?'날씨 자료 · Open-Meteo':'원문 · '+label+' ↗');
            a.href=source; a.rel='noreferrer noopener';body.append(a);
            if (task.service!=='weather') {
              const cc=element('a','발췌 · CC BY-SA 4.0');
              cc.href='https://creativecommons.org/licenses/by-sa/4.0/deed.ko';cc.rel='noreferrer noopener';
              body.append(element('span',' · '),cc);
            }
          }
        }
      }
      if (mark==='unknown') {
        const a=element('a','다시 열기 ↗');a.href=searchUrl(k,task.query);a.rel='noreferrer noopener';detail.append(a);
      }
      row.append(element('span',glyph[k],'badge '+k),detail);
      $('steps').append(row);
    });
    const focusRow=$('steps').children[ix<0&&!summarized?tasks.length-1:ix<0?0:ix];
    if (focusRow) {
      const list=$('steps'), rect=focusRow.getBoundingClientRect();
      list.scrollTop+=Math.min(rect.top-list.getBoundingClientRect().top,rect.bottom-list.getBoundingClientRect().bottom);
    }
    const say=msg=>{$('current').textContent=[notice,msg].filter(Boolean).join('\n');};
    if (ix<0) {
      const summary=[],count=m=>marks.filter(x=>x===m).length;
      if (count('verified')) summary.push('조회 결과 확인 '+count('verified')+'건');
      if (count('related')) summary.push('정확한 문서명 미확인 '+count('related')+'건');
      if (count('unknown')) summary.push('외부 검색 '+count('unknown')+'건은 화면을 읽을 수 없어 결과를 확인하지 못했어요.');
      if (count('empty')||count('failed')||count('blocked')) summary.push('결과 없음 '+count('empty')+'건 · 확인 실패 '+count('failed')+'건 · 보류 '+count('blocked')+'건');
      if (count('skipped')) summary.push('건너뛴 작업 '+count('skipped')+'건');
      if (count('handed')||count('copied')) summary.push('공유 준비 후 실제 전송 여부는 확인할 수 없어요.');
      if (tasks.some((t,i)=>['note','record'].includes(t.type)&&marks[i]==='local')) summary.push('임시 메모는 작업을 닫거나 새 명령을 실행하면 사라져요.');
      say(summary.join('\n') || '계산 결과를 확인하세요.');
      action('새 명령',clearSession,true); return;
    }
    const t=tasks[ix];
    if (resuming || marks[ix]==='checking') {
      say(resuming?'곧 다음 작업을 시작해요.':services[t.service].name+'에서 결과를 찾고 있어요.');
      action('중지',pause,true);return;
    }
    if (t.type==='search' && !canCheck(t)) {
      const name=services[t.service].name;
      if (marks[ix]==='opened') {
        say('다른 앱의 화면을 읽을 수 없어 결과는 미확인으로 남겨요. 자동으로 넘어가지 않으면 이어서 실행하세요.');
        action('다시 열기',openSearch);action('결과 미확인으로 계속',()=>finish('unknown'),true);
      } else {
        say(navigator.onLine?'검색 결과를 보고 뒤로 가기 또는 말다이브로 돌아오세요.':'인터넷에 연결한 뒤 검색을 열어 주세요.');
        action(name+' 검색 결과 열기',openSearch,true);
      }
    } else if (t.type==='share'||t.type==='gpt') {
      say(t.type==='gpt'?'질문을 복사한 뒤 ChatGPT에 직접 붙여 넣으세요. 계정과 자동 연결되지 않아요.':
        '공유창에서 원하는 앱과 상대를 직접 선택하세요.'+(t.from===undefined&&t.query.includes('\nhttps://')?' 링크는 검색 결과 페이지 주소예요.':''));
      if (t.type==='share' && navigator.share) action('공유창 열기',shareDraft,true);
      action(t.type==='gpt'?'질문 복사':'내용 복사',copyDraft,t.type==='gpt'||!navigator.share);
      if (t.type==='gpt') action('ChatGPT 열기',()=>{if(persist())location.assign('https://chatgpt.com/');else error('먼저 질문을 복사해 주세요.');});
      if (draftState==='copied') action('질문 복사로 마치기',()=>finish('copied'));
      if (draftState==='manual') {
        const field=element('textarea','');
        field.readOnly=true;field.value=draft(t);field.setAttribute('aria-label','직접 복사할 내용');
        $('actions').prepend(field);
      }
    } else {
      say('진행을 멈췄어요.');action('이어서 실행',()=>process(true),true);
    }
    action('건너뛰기',()=>finish('skipped'));
  }
  function stopRun() {
    clearTimeout(resumeTimer);resuming=false;
    const request=activeRequest;activeRequest=null;request?.abort();
    if (state) {
      state.ticket=null;
      if (state.marks[index()]==='checking') state.marks[index()]='waiting';
    }
  }
  function pause() {stopRun();persist();draw();}
  function clearSession() {
    if (busy) return;
    cancelSpeech();stopRun();state=null;clearDraftState();persist();draw();error();
    updateInput('');$('hint').textContent=defaultHint;
    $('talk').focus({preventScroll:true});window.scrollTo(0,0);
  }
  async function process(auto) {
    if (!state||busy||activeRequest||resuming) return;
    const run=state;
    while (nextTask()) {
      const i=index(),t=nextTask();
      if (document.hidden || leaving) break;
      if (canCheck(t)) {
        if (!navigator.onLine || isPreview) {
          run.results[i]={text:isPreview?'파일 미리보기에서는 실시간 조회를 지원하지 않아요.':'인터넷에 연결되지 않았어요.'};run.marks[i]='failed';continue;
        }
        const request=new AbortController();activeRequest=request;
        const timer=setTimeout(()=>request.abort(),10000);
        run.marks[i]='checking';persist();draw();
        let r;
        try {r=await lookup(t,request.signal);}
        catch {r={mark:'failed',text:request.signal.aborted?'조회 시간이 초과됐어요.':'응답을 확인할 수 없어요.'};}
        finally {clearTimeout(timer);}
        if (activeRequest!==request||run!==state) return;
        activeRequest=null;
        run.results[i]=r;run.marks[i]=r.mark;
      } else if (t.type==='record') {
        const lines=t.refs.map(evidence);
        if (!lines.every(Boolean) || lines.join('\n\n').length>12000) {
          run.marks[i]='blocked';run.results[i]={text:'모든 결과를 확인하지 못했거나 내용이 너무 길어 메모를 만들지 않았어요.'};
        } else {
          run.results[i]={text:lines.join('\n\n')};run.marks[i]='local';
        }
      } else if (t.type==='share' && !draft(t)) {
        run.marks[i]='blocked';run.results[i]={text:'조회 결과를 확인하지 못해 공유를 준비하지 않았어요.'};
      } else if (['share','gpt','search'].includes(t.type)) break;
      else run.marks[i]='local';
    }
    persist();draw();
    if (document.hidden || leaving) return;
    reveal();
    if (auto && nextTask()?.type==='search' && !canCheck(nextTask()) && run.marks[index()]==='waiting') openSearch();
  }
  function finish(mark) {
    if (!state || index()<0) return;
    state.ticket=null;state.marks[index()]=mark;
    error();clearDraftState();process(state.automatic);
  }
  function openSearch() {
    const t=nextTask();
    if (t?.type!=='search'||canCheck(t)||busy||document.hidden||leaving) return;
    if (!navigator.onLine) {error('인터넷 연결 후 다시 열어 주세요.');return;}
    const ix=index(),before=state.marks[ix];
    const ticket={id:crypto.randomUUID(),ix,at:Date.now(),left:''};
    state.marks[ix]='opened';state.ticket=ticket;
    try {
      history.replaceState({maldive:ticket.id},'');
      if(!persist()&&state.tasks.length>1) throw Error('storage');
      error();draw();
      location.assign(searchUrl(t.service,t.query));
    } catch {
      state.ticket=null;state.marks[ix]=before;persist();draw();
      error('다음 작업을 기억하거나 페이지를 열 수 없어요. 일반 Chrome에서 열어 주세요.');
    }
  }
  function returned(kind) {
    const ticket=state?.ticket;
    if (!ticket||document.hidden||leaving||busy||resuming) return;
    const age=Date.now()-ticket.at;
    if (ticket.id!==history.state?.maldive||ticket.ix!==index()||state.marks[index()]!=='opened'||
        ticket.left!==kind||age<0||age>600000) return;
    state.ticket=null;state.marks[index()]='unknown';
    const next=nextTask();
    const brief=kind==='app'&&(!ticket.hiddenAt||Date.now()-ticket.hiddenAt<1200);
    if (!state.automatic||!next||!navigator.onLine||!$('instant').checked||brief) {persist();draw();reveal();return;}
    resuming=true;persist();draw();reveal();
    const run=state;
    resumeTimer=setTimeout(()=>{
      if(state!==run||!resuming)return;
      resuming=false;
      if(document.hidden||leaving||!navigator.onLine||!$('instant').checked||hearing){draw();return;}
      process(true);
    },850);
  }
  // A cancelled, slow or missing platform callback must not complete a later run.
  let transfer=0;
  async function transferDraft(mode) {
    const t=nextTask();
    if (busy||!['share','gpt'].includes(t?.type)||!draft(t)) return;
    const serial=++transfer, value=draft(t);
    busy=true;error();draw();
    const timer=setTimeout(()=>{
      if(serial!==transfer)return;
      transfer++;busy=false;draftState='manual';notice='응답이 없어요. 전송 여부를 직접 확인하고 필요하면 문구를 복사하세요.';draw();
    },45000);
    try {
      if(mode==='share') await navigator.share({text:value});
      else await navigator.clipboard.writeText(value);
      if(serial!==transfer)return;
      busy=false;
      if (t.type==='gpt') {
        draftState='copied';notice='질문을 복사했어요.';draw();
      } else finish(mode==='share'?'handed':'copied');
    } catch(e) {
      if(serial!==transfer)return;
      busy=false;
      if (e?.name==='AbortError') {draw();return;}
      draftState='manual';notice='';draw();
      $('actions').querySelector('textarea')?.select();
      error(mode==='share'?'공유창을 열 수 없어요. 내용을 복사해서 사용하세요.':'자동 복사가 안 돼요. 선택된 글을 직접 복사해 주세요.');
    } finally {clearTimeout(timer);}
  }
  function shareDraft() {return transferDraft('share');}
  function copyDraft() {return transferDraft('copy');}
  function run(auto) {
    if (busy||hearing) return;
    error();
    try {
      const text=main.value.trim(), tasks=parse(text);
      stopRun();clearDraftState();
      state={text,tasks,automatic:$('instant').checked,ticket:null,marks:tasks.map(()=>'waiting'),results:tasks.map(()=>null)};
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
    $('talkLabel').textContent=on?'멈추고 문장 보기':'눌러서 말하기';
    $('mini').querySelector('span').textContent=on?'멈추기':'말하기';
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
      try {hearing.review=true;hearing.stop();} catch {cancelSpeech();}
      return;
    }
    if (!recognition || !window.isSecureContext || isPreview) {
      guide('글로 명령해 주세요',isPreview?'파일 미리보기에서는 직접 입력만 지원해요. 설치된 웹앱이나 HTTPS 주소에서 마이크를 사용할 수 있어요.':'이 환경에서는 음성 인식을 쓸 수 없어요. 휴대폰 Chrome에서 보안 연결로 열거나 직접 입력하세요.');return;
    }
    if (resuming || activeRequest || state?.ticket) pause();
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
        if (auto && !rec.review && $('instant').checked) run(true);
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
    if (!$('instant').checked && state) {
      state.automatic=false;
      if (resuming||activeRequest) pause();
      persist();
    }
    $('hint').textContent=$('instant').checked?'말한 검색어를 해당 사이트에 바로 보내요.':'말한 내용을 먼저 보여 드려요.';
  });
  try {$('instant').checked=sessionStorage.getItem(storageKey+':instant')!=='off';}catch{}
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) {
      cancelSpeech();
      if(resuming||activeRequest) pause();
      if(state?.ticket&&!leaving&&Date.now()-state.ticket.at<4000){
        state.ticket.left='app';state.ticket.hiddenAt=Date.now();persist();
      }
    } else if(!leaving) {returned(backPending?'back':'app');backPending=false;}
  });
  window.addEventListener('pagehide',()=>{
    leaving=true;cancelSpeech();
    if(resuming||activeRequest) pause();
    if(state?.ticket && Date.now()-state.ticket.at<15000) {state.ticket.left='back';persist();}
  });
  new IntersectionObserver(([entry])=>{$('mini').hidden=entry.isIntersecting;},{rootMargin:'-60px 0px 0px 0px'}).observe($('talk'));
  $('dismiss').onclick=$('okay').onclick=()=>$('dialog').close();
  $('info').onclick=()=>{
    cancelSpeech();
    guide('말다이브 사용 방법','“서울 날씨 알려주고 위키백과에서 한강 찾아서 전체 결과 메모해 줘”\n\n한국 도시의 현재 날씨, 위키백과와 위키낱말사전은 조회 응답을 읽어요. 계산이나 확인된 결과는 말다이브 안의 임시 메모에 넣을 수 있어요. 날씨는 Open-Meteo가 예측한 값이에요.\n\n네이버·유튜브·구글·네이버 지도는 검색 결과 화면으로 이동해요. 10분 안에 뒤로 가거나 앱에서 돌아오면 자동으로 이어가요. 다른 앱 안의 버튼을 누르거나 결과를 읽을 수 없어 미확인으로 남겨요.\n\n공유창, 상대 선택과 전송은 직접 해요. ChatGPT는 복사할 질문만 준비하고 계정과 연동하지 않아요.\n\n버튼을 눌러 말하면 음성은 브라우저의 인식 서버로, 검색어는 요청한 서비스로 전달될 수 있어요. 명령과 결과는 탭에 임시 저장돼요. 작업 닫기로 지울 수 있어요. 민감한 정보는 입력하지 마세요.');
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
  window.addEventListener('pageshow',event=>{
    leaving=false;restore();network();
    const back=event.persisted||performance.getEntriesByType('navigation')[0]?.type==='back_forward';
    backPending=!!(back&&document.hidden&&state?.ticket);
    if (back && state?.ticket) returned('back');
    else if (state?.ticket) {state.ticket=null;persist();draw();}
    if (state && state.marks[index()]==='opened') reveal();
  });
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
