/* 말다이브의 명령 해석기. 음성도 직접 입력과 같은 규칙을 거친다. */
(function (root) {
  'use strict';
  const services = Object.freeze({
    naver: { name: '네이버', base: 'https://m.search.naver.com/search.naver?query=' },
    youtube: { name: '유튜브', base: 'https://www.youtube.com/results?search_query=' },
    google: { name: '구글', base: 'https://www.google.com/search?q=' },
    map: { name: '네이버 지도', base: 'https://map.naver.com/p/search/' },
    dictionary: { name: '위키낱말사전', base: 'https://ko.wiktionary.org/w/index.php?search=' },
    weather: { name: '현재 날씨' },
    wiki: { name: '위키백과', base: 'https://ko.wikipedia.org/w/index.php?search=' }
  });
  const serviceWord = /^(네이버\s*지도|지도|네이버|유튜브|구글|크롬|위키낱말사전|낱말사전|위키백과|백과사전|위키|naver|youtube|google|chrome)(에서(?:도)?|으로|로|에도|에|도|이랑|랑|와|과|하고|[,，]|\s|$)/i;
  const ask = /^(?:챗\s*지피티|chat\s*gpt|지피티|gpt)(?:에게|한테|에|로|랑)?\s*/i;
  const share = /^(?:카카오\s*톡|카톡)(?:으로도|으로는|으로|에서|에다|에|로)?\s*/;
  const endSearch = /\s*(?:검색(?:을)?|찾아|알아봐|보여)(?:\s*(?:해|봐|하기))?(?:\s*(?:줘요?|주세요|주라|줘봐|주실래요))?$/;
  const endShare = /\s*(?:공유|보내|전달)(?:\s*(?:해|기))?(?:\s*(?:줘요?|주세요|주기))?$/;
  const nextProvider = /(?:^|\s)(네이버\s*지도|지도|네이버|유튜브|구글|크롬|위키낱말사전|낱말사전|위키백과|백과사전|위키)(?:에서(?:도)?|로|으로|에도|에)$/;
  function provider(str) {
    if (/지도/.test(str)) return 'map';
    if (/네이버|naver/i.test(str)) return 'naver';
    if (/유튜브|youtube/i.test(str)) return 'youtube';
    if (/낱말사전/.test(str)) return 'dictionary';
    if (/위키|백과사전/.test(str)) return 'wiki';
    return 'google';
  }
  function searchUrl(id, query) {
    if (!Object.hasOwn(services, id) || !services[id].base || typeof query !== 'string' || !query.trim()) throw new Error('검색어를 확인해 주세요.');
    if (id === 'map' && /^\.{1,2}$/.test(query.trim())) throw new Error('장소 이름을 말해 주세요.');
    return services[id].base + encodeURIComponent(query);
  }
  function calculate(src) {
    const input = src.replace(/^(?:계산기?로?\s*)/, '').replace(/\s*계산(?:해)?\s*(?:줘|주세요|해줘|해주세요|하기)?$/, '')
      .replace(/더하기|플러스/g, '+').replace(/빼기|마이너스/g, '-')
      .replace(/곱하기|[xX×]/g, '*').replace(/나누기|÷/g, '/').trim();
    const m = input.match(/^(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const a = Number(m[1]), b = Number(m[3]);
    if (m[2] === '/' && !b) throw new Error('0으로 나눌 수 없어요.');
    const v = ({'+':a+b, '-':a-b, '*':a*b, '/':a/b})[m[2]];
    if (Math.max(Math.abs(a), Math.abs(b), Math.abs(v)) > Number.MAX_SAFE_INTEGER || !Number.isFinite(v))
      throw new Error('계산할 숫자가 너무 커요.');
    const answer = String(Number.isInteger(v) ? v : Number(v.toPrecision(14)));
    return { type:'calc', query: m[1] + ' ' + ({'*':'×', '/':'÷'}[m[2]] || m[2]) + ' ' + m[3], answer };
  }
  function parse(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('하고 싶은 일을 입력해 주세요.');
    if (text.length > 500) throw new Error('명령을 500자 이내로 줄여 주세요.');
    const clean = text.replace(/\s+/gu, ' ').trim().replace(/[.!?。]+$/u,'').trim();
    if (!clean || /[\u0000-\u001f\u007f\u200b-\u200f\ufeff\u202a-\u202e\u2066-\u2069]/u.test(clean))
      throw new Error('명령에 읽을 수 없는 문자가 있어요.');
    const dense=clean.normalize('NFKC').replace(/[\s.\-·‐‑‒–—_]/gu,'');
    if ((/\d{11,}/.test(dense)&&!calculate(clean)) || /비번|일회용암호|일회용번호|otp|보안코드|체크카드번호|비밀번호|인증\s*(?:번호|코드)|주민\s*번호|계좌\s*번호|카드\s*번호|송금|결제해|삭제해|자동\s*전송|로그인해|이체해|입금해|출금해/i.test(dense))
      throw new Error('민감한 정보나 계정·결제 명령은 처리하지 않아요.');
    // Keep coordinated providers together. Only a verb or a clear boundary starts a new task.
    const parts = clean
      .replace(/(날씨|기온)(?:하고|랑|와|과)\s*(?=[가-힣]{2,10}\s*(?:날씨|기온))/g,'$1\n')
      .replace(/(날씨|기온)(?:를|을)?\s*조회(?:하고|해서|해\s*주고)\s*/g,'$1\n')
      .replace(/(검색|계산|확인|메모)\s*한\s*(?:다음|후)(?:에)?\s*/g,'$1\n')
      .replace(/(알려|보여|찾아)\s*(?:준\s*(?:다음|후)(?:에)?|주고)\s*/g,'$1\n')
      .replace(/(날씨|기온|결과)\s*확인(?:해\s*주고|하고|해서)\s*/g,'$1 확인\n')
      .replace(/(네이버\s*지도|지도|네이버|유튜브|구글|크롬|위키낱말사전|낱말사전|위키백과|백과사전|위키)\s+그리고\s+(?=네이버|지도|유튜브|구글|크롬|위키)/g,'$1,')
      .replace(/(검색|계산|공유|질문|메모)\s*(?:하고(?!\s*싶)|해\s*주고|해서)(?:\s*나서)?\s*/g, '$1\n')
      .replace(/찾아\s*(?:보고|주고|서)\s*/g, '찾아\n')
      .replace(/(?:\s+그리고\s+|\s*그다음(?:에)?\s+|\s*다음으로\s+|[;；]\s*)/g, '\n')
      .replace(/(검색해\s*줘|찾아\s*줘|검색|찾아)\s*[,，.。!?]\s*/g, '$1\n')
      .split('\n').map(s=>s.trim().replace(/^[,，]\s*/, '')).filter(Boolean);
    const tasks = [];
    let lastTopic = '', lastSearch = null;
    for (let part of parts) {
      part=part.replace(/^한국어\s*(?=위키)/,'');
      const input=part.match(/^메모장?에\s+(.+?)\s+(?:입력|적어|써|저장)(?:해)?\s*(?:줘|주세요)?$/);
      if (input && !/결과/.test(input[1])) {tasks.push({type:'note',query:input[1]});continue;}
      if (tasks.length && /^(?:메모(?:장)?(?:에|로)?\s*(?:입력|저장|남겨|적어|써)?)(?:\s*해)?(?:\s*(?:줘|주세요|줘요))?$/.test(part))
        part=(tasks.filter(t=>['search','calc'].includes(t.type)).length>1?'전체 결과 ':'결과 ')+part;
      const memo = part.match(/^((?:(?:그|전체|모든|두|검색|계산|조회|앞의|이전|방금|위키백과|위키낱말사전|사전|날씨|기온|네이버 지도|네이버|유튜브|구글|지도|위키)\s*){0,2}결과(?:들)?(?:를|도|만|는|은)?(?:\s*(?:다|전부|모두))?)\s*(?:메모(?:장)?(?:에|로)?\s*(?:입력|저장|남겨|적어|써)?)(?:\s*해)?(?:\s*(?:줘|주세요|줘요))?$/);
      if (memo) {
        const target=memo[1].match(/날씨|기온|계산|위키낱말사전|사전|네이버 지도|네이버|유튜브|구글|지도|위키/);
        const source=target&&(/날씨|기온/.test(target[0])?'weather':/사전/.test(target[0])?'dictionary':target[0]==='계산'?'calc':provider(target[0]));
        const refs=tasks.map((t,i)=>['search','calc'].includes(t.type)&&(!source||source===(t.service||t.type))?i:-1).filter(i=>i>=0);
        if (!refs.length) throw new Error('메모에 넣을 검색이나 계산을 먼저 말해 주세요.');
        tasks.push({type:'record',query:memo[1],refs:/전체|모든|다$|전부|모두/.test(memo[1])?refs:refs.slice(memo[1].startsWith('두')?-2:-1)});
        continue;
      }
      if (tasks.length && /결과.*메모/.test(part)) throw new Error('어떤 결과인지 확인할 수 없어요. “전체 결과 메모해 줘”처럼 말해 주세요.');
      if (tasks.at(-1)?.type==='search' && /^(?:그\s*)?(?:검색\s*)?결과(?:를|까지|도)?\s*확인(?:해)?\s*(?:줘|주세요)?$/.test(part)) continue;
      const weather=part.match(/^(?:(?:현재|지금|오늘)\s*)?([가-힣]{2,10}?)(?:의)?\s*(?:(?:지금|현재|오늘)\s*)?(?:날씨|기온)(?:를|가|을|는|이)?\s*(?:알려|보여|어때|확인|어떻게\s*돼|조회|검색|찾아)?(?:\s*해)?\s*(?:줘|주세요|줘요|요)?$/);
      if (weather && !serviceWord.test(part) && !/내일|모레|어제|주말|예보|다음주/.test(part) && !share.test(part) && !ask.test(part)) {
        lastTopic=weather[1]+' 날씨';
        lastSearch={type:'search',service:'weather',query:weather[1]};
        tasks.push(lastSearch);continue;
      }
      const calc = calculate(part);
      if (calc) { tasks.push(calc); continue; }
      if (/^메모\s+/.test(part) || /\s*메모(?:해\s*(?:줘|주세요)|하기)?$/.test(part)) {
        const query = part.replace(/^메모\s+/, '').replace(/\s*메모(?:해\s*(?:줘|주세요)|하기)?$/, '').trim();
        if (!query) throw new Error('메모할 내용을 함께 말해 주세요.');
        tasks.push({type:'note',query}); continue;
      }
      if (ask.test(part)) {
        const query = part.replace(ask,'').replace(/\s*(?:물어봐|질문)(?:\s*해)?\s*(?:줘|주세요)?$/,'').trim();
        if (!query) throw new Error('ChatGPT에 보낼 질문을 말해 주세요.');
        tasks.push({type:'gpt',query}); continue;
      }
      if (endShare.test(part) && !share.test(part) && !/(?:카톡|카카오\s*톡)(?:으로|에|로)/.test(part) && !/공유/.test(part))
        throw new Error('자동 전송은 하지 않아요. 공유할 문구와 앱을 알려 주세요.');
      if (share.test(part) || endShare.test(part)) {
        if (/검색|찾아/.test(part) && !/^(?:검색\s*)?결과/.test(part.replace(share,'')))
          throw new Error('카톡 안의 검색은 지원하지 않아요. 공유할 문구를 말해 주세요.');
        const value = part.replace(share,'').replace(endShare,'').replace(/\s*(?:카카오\s*톡|카톡)(?:으로|에|로)?$/, '').trim();
        let query = value;
        if (/^(?:(?:그|이|검색|마지막)\s*)?(?:결과|주소|링크|결과\s*링크|검색\s*결과)?(?:를|을|도)?$/.test(value)) {
          if (!lastSearch) throw new Error('먼저 검색하거나 공유할 문구를 함께 말해 주세요.');
          if (['wiki','dictionary','weather'].includes(lastSearch.service)) {
            tasks.push({type:'share',query:'조회 결과 공유',from:tasks.lastIndexOf(lastSearch)});continue;
          }
          query = lastSearch.query + '\n' + searchUrl(lastSearch.service,lastSearch.query);
        }
        if (!endShare.test(part) || !query) throw new Error('“카톡으로 곧 도착해 공유해 줘”처럼 말해 주세요.');
        tasks.push({type:'share',query}); continue;
      }
      if (/(?:카톡|카카오\s*톡)(?:으로|에|에서|으로도)\s*.*(?:보내|공유|전달)/.test(part))
        throw new Error('검색과 공유를 나눠서 말해 주세요.');
      const ids = [];
      for (;;) {
        const m = part.match(serviceWord);
        if (!m) break;
        ids.push(provider(m[1]));
        part = part.slice(m[0].length).trim();
        // A location particle ends the provider list. "유튜브에서 크롬" searches for 크롬.
        if (/^(?:에서(?:도)?|으로|로|에도|에|도)$/.test(m[2])) break;
        if (/^(?:이랑|랑|와|과|하고|,|，)$/.test(m[2])) continue;
        const link=part.match(/^(?:,|，|그리고\s+|및\s+|이랑\s+|랑\s+|와\s+|하고\s+)\s*/);
        if (!link) break;
        part=part.slice(link[0].length);
      }
      part=part.replace(/\s*결과(?:까지|를|도)?\s*확인(?:해)?\s*(?:줘|주세요)?$/,'').trim();
      const explicit = endSearch.test(part);
      part = part.replace(endSearch,'').trim();
      const tail = part.match(nextProvider);
      if (tail && !ids.length) { ids.push(provider(tail[1])); part = part.slice(0,tail.index).trim(); }
      // Strip a plausible object particle only after at least two Hangul syllables.
      if (explicit && /[가-힣]{2}[을를]$/.test(part)) {
        const hasFinal=(part.charCodeAt(part.length-2)-0xac00)%28!==0;
        if (part.endsWith(hasFinal?'을':'를')) part=part.slice(0,-1);
      }
      if (!ids.length && !explicit) throw new Error('검색할 곳과 검색어를 말해 주세요. 예를 들어 “네이버에서 부산 날씨 검색해 줘”');
      if (!ids.length) ids.push('naver');
      if (!part || /^(?:같은\s*(?:주제|내용|거|것|검색어)|그거|그것|그걸|그대로|똑같이|똑같은\s*걸|동일한\s*내용)(?:로|으로|를|을|도)?$/.test(part)) part=lastTopic;
      if (!part || /^(?:열어|켜|실행)(?:\s*줘)?$/.test(part)) throw new Error('찾을 내용을 함께 말해 주세요.');
      if (/보내\s*줘|눌러\s*줘|예약해|주문해|설치해|접속해|열어\s*줘|실행해|켜\s*줘|재생해/.test(part))
        throw new Error('다른 앱의 버튼 조작은 할 수 없어요. 검색할 내용만 말해 주세요.');
      lastTopic=part;
      for (const service of new Set(ids)) {
        searchUrl(service,part);
        lastSearch={type:'search',service,query:part};
        tasks.push(lastSearch);
      }
    }
    if (!tasks.length) throw new Error('다시 말해 주세요.');
    return tasks;
  }
  const wikiHosts = {wiki:'ko.wikipedia.org',dictionary:'ko.wiktionary.org'};
  const canCheck = t=>t.type==='search' && ['wiki','dictionary','weather'].includes(t.service);
  const compact = str=>typeof str==='string' ? str.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,260) : '';
  const towns = {
    서울:[37.57,126.98],부산:[35.18,129.08],대구:[35.87,128.60],인천:[37.46,126.71],
    대전:[36.35,127.38],울산:[35.54,129.31],세종:[36.48,127.29],제주:[33.50,126.53],
    광주광역시:[35.16,126.85],경기광주:[37.41,127.26],수원:[37.26,127.03],춘천:[37.88,127.73],
    강릉:[37.75,128.88],전주:[35.82,127.15],여수:[34.76,127.66],성남:[37.42,127.13],
    청주:[36.64,127.49],포항:[36.02,129.34],창원:[35.23,128.68],천안:[36.82,127.15],
    서귀포:[33.25,126.56],용인:[37.24,127.18],고양:[37.66,126.83],부천:[37.50,126.77]
  };
  function sourceUrl(t,r) {
    if (t.service==='weather') return 'https://open-meteo.com/';
    if (Object.hasOwn(wikiHosts,t.service) && Number.isSafeInteger(r?.page) && r.page>0)
      return 'https://'+wikiHosts[t.service]+'/?curid='+r.page;
    return '';
  }
  async function getData(host,path,params,signal) {
    const url=new URL('https://'+host+path);
    url.search=new URLSearchParams(params);
    const response=await fetch(url,{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal});
    if(!response.ok || !/^application\/json\b/i.test(response.headers.get('content-type')||'')) throw Error('response');
    const data=await response.json();
    if (!data || data.error) throw Error('payload');
    return data;
  }
  async function checkWiki(t,signal) {
    const data=await getData(wikiHosts[t.service],'/w/api.php',{origin:'*',action:'query',format:'json',formatversion:'2',generator:'search',gsrnamespace:'0',gsrsearch:t.query,gsrlimit:'3',prop:'extracts',exlimit:'3',exintro:'1',explaintext:'1',exchars:'180'},signal);
    if (!data.query && data.batchcomplete===true) return {mark:'empty',text:'일치하는 문서가 없어요.'};
    const pages=data.query?.pages;
    if (!Array.isArray(pages)) throw Error('pages');
    if (!pages.length) return {mark:'empty',text:'검색 결과가 없어요.'};
    const norm=s=>compact(s).normalize('NFKC').replace(/\s/g,'').toLowerCase();
    const matches=pages.filter(p=>Number.isSafeInteger(p?.pageid)&&p.pageid>0&&p.ns===0&&compact(p.title))
      .sort((a,b)=>a.index-b.index);
    if (!matches.length) throw Error('invalid');
    const match=matches.find(p=>norm(p.title)===norm(t.query))||matches[0];
    const intro=compact(match.extract);
    const title=compact(match.title);
    const text=(norm(title)===norm(t.query)?'':'관련 문서 · ')+title+
      (intro?'\n'+intro:'\n문서 제목을 확인했어요. 본문은 원문에서 볼 수 있어요.');
    const relevant=norm(title).includes(norm(t.query));
    return {mark:relevant?'verified':'related',page:match.pageid,text};
  }
  async function checkWeather(t,signal) {
    const name=t.query==='광주광역시'?t.query:t.query.replace(/(?:특별시|광역시|특별자치시|시)$/,'');
    if (!name || name==='광주') return {mark:'empty',text:'광주광역시 또는 경기광주처럼 지역을 구분해 주세요.'};
    let point=towns[name];
    if (!point) {
      const geo=await getData('geocoding-api.open-meteo.com','/v1/search',{name,count:8,language:'ko',countryCode:'KR'},signal);
      if (!Array.isArray(geo.results)&&typeof geo.generationtime_ms!=='number') throw Error('geo');
      const locations=(geo.results||[]).filter(x=>x?.country_code==='KR' && compact(x.name).replace(/시$/,'')===name);
      if(locations.length!==1) return {mark:'empty',text:'지역을 한 곳으로 확인할 수 없어요. 가까운 도시 이름을 말해 주세요.'};
      point=[locations[0].latitude,locations[0].longitude];
    }
    const [lat,lon]=point;
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<33||lat>39||lon<124||lon>132) throw Error('coordinates');
    const data=await getData('api.open-meteo.com','/v1/forecast',{latitude:lat,longitude:lon,current:'temperature_2m,precipitation,weather_code',timezone:'Asia/Seoul',timeformat:'unixtime'},signal);
    const now=data.current, units=data.current_units;
    if (!Number.isFinite(data.latitude)||!Number.isFinite(data.longitude)||Math.abs(data.latitude-lat)>0.3||Math.abs(data.longitude-lon)>0.3||
        !Number.isSafeInteger(now?.time)||Math.abs(Date.now()/1000-now.time)>3600||
        !Number.isFinite(now.temperature_2m)||Math.abs(now.temperature_2m)>90||units?.temperature_2m!=='°C'||!Number.isInteger(now.weather_code)) throw Error('weather');
    const code=now.weather_code;
    const sky=({0:'맑음',1:'대체로 맑음',2:'구름 조금',3:'흐림',45:'안개',48:'안개'})[code]||
      (code>=95?'뇌우':code>=85?'눈 소나기':code>=80?'소나기':code>=71?'눈':code>=61?'비':code>=51?'이슬비':'');
    const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now.time*1000);
    return {mark:'verified',text:t.query+' '+now.temperature_2m+'°C '+sky+' · '+time+' 기준 (예측)'};
  }
  async function lookup(t,signal) {
    if (!canCheck(t)) throw Error('provider');
    return t.service==='weather'?checkWeather(t,signal):checkWiki(t,signal);
  }
  const api = Object.freeze({parse, searchUrl, services, canCheck, sourceUrl, lookup});
  if (typeof module !== 'undefined') module.exports=api;
  else root.MalDive=api;
})(globalThis);
