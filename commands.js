/* 말다이브의 명령 해석기. 음성도 직접 입력과 같은 규칙을 거친다. */
(function (root) {
  'use strict';
  const services = Object.freeze({
    naver: { name: '네이버', base: 'https://m.search.naver.com/search.naver?query=' },
    youtube: { name: '유튜브', base: 'https://www.youtube.com/results?search_query=' },
    google: { name: '구글', base: 'https://www.google.com/search?q=' },
    map: { name: '네이버 지도', base: 'https://map.naver.com/p/search/' },
    wiki: { name: '위키백과', base: 'https://ko.wikipedia.org/w/index.php?search=' }
  });
  const serviceWord = /^(네이버\s*지도|지도|네이버|유튜브|구글|크롬|위키백과|위키|naver|youtube|google|chrome)(에서(?:도)?|으로|로|에도|에|도|이랑|랑|와|과|하고|[,，]|\s|$)/i;
  const ask = /^(?:챗\s*지피티|chat\s*gpt|지피티|gpt)(?:에게|한테|에|로|랑)?\s*/i;
  const share = /^(?:카카오\s*톡|카톡)(?:으로도|으로는|으로|에서|에다|에|로)?\s*/;
  const endSearch = /\s*(?:검색(?:을)?|찾아|알아봐|보여)(?:\s*(?:해|봐|하기))?(?:\s*(?:줘요?|주세요|주라|줘봐|주실래요))?$/;
  const endShare = /\s*(?:공유|보내|전달)(?:\s*(?:해|기))?(?:\s*(?:줘요?|주세요|주기))?$/;
  const nextProvider = /(?:^|\s)(네이버\s*지도|지도|네이버|유튜브|구글|크롬|위키백과|위키)(?:에서(?:도)?|로|으로|에도|에)$/;
  function provider(str) {
    if (/지도/.test(str)) return 'map';
    if (/네이버|naver/i.test(str)) return 'naver';
    if (/유튜브|youtube/i.test(str)) return 'youtube';
    if (/위키/.test(str)) return 'wiki';
    return 'google';
  }
  function searchUrl(id, query) {
    if (!Object.hasOwn(services, id) || typeof query !== 'string' || !query.trim()) throw new Error('검색어를 확인해 주세요.');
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
    if (/비밀번호|인증\s*(?:번호|코드)|주민\s*번호|계좌\s*번호|카드\s*번호|송금|결제해|삭제해|자동\s*전송|로그인해|이체해|입금해|출금해/i.test(clean.normalize('NFKC').replace(/\s/g,'')))
      throw new Error('민감한 정보나 계정·결제 명령은 처리하지 않아요.');
    // Keep coordinated providers together. Only a verb or a clear boundary starts a new task.
    const parts = clean.replace(/(네이버\s*지도|지도|네이버|유튜브|구글|크롬|위키백과|위키)\s+그리고\s+(?=네이버|지도|유튜브|구글|크롬|위키)/g,'$1,')
      .replace(/(검색|계산|공유|질문|메모)\s*(?:하고(?!\s*싶)|해\s*주고|해서)(?:\s*나서)?\s*/g, '$1\n')
      .replace(/찾아\s*(?:보고|주고|서)\s*/g, '찾아\n')
      .replace(/(?:\s+그리고\s+|\s*그다음(?:에)?\s+|\s*다음으로\s+|[;；]\s*)/g, '\n')
      .replace(/(검색해\s*줘|찾아\s*줘|검색|찾아)\s*[,，.。!?]\s*/g, '$1\n')
      .split('\n').map(s=>s.trim().replace(/^[,，]\s*/, '')).filter(Boolean);
    const tasks = [];
    let lastTopic = '', lastSearch = null;
    for (let part of parts) {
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
      const explicit = endSearch.test(part);
      part = part.replace(endSearch,'').trim();
      const tail = part.match(nextProvider);
      if (tail && !ids.length) { ids.push(provider(tail[1])); part = part.slice(0,tail.index).trim(); }
      if (!ids.length && !explicit) throw new Error('검색할 곳과 검색어를 말해 주세요. 예를 들어 “네이버에서 부산 날씨 검색해 줘”');
      if (!ids.length) ids.push('naver');
      if (!part || /^(?:같은\s*(?:주제|내용|거|것|검색어)|그거|그것|그대로|똑같이|동일한\s*내용)(?:로|으로|를|을|도)?$/.test(part)) part=lastTopic;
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
  const api = Object.freeze({parse, searchUrl, services});
  if (typeof module !== 'undefined') module.exports=api;
  else root.MalDive=api;
})(globalThis);
