// 토러스 전신국 — 화면과 동작
// 개발용: 스페이스바 = 전신기. 콘솔에서는 서버가 전신기(GPIO) 신호를 보내 준다.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const stage = $('#stage');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const GRADES = ['low', 'mid', 'high'];
const GRADE_NAME = { low: '유아 · 초등 저학년', mid: '초등 고학년', high: '중·고등학생' };

const CFG = { console: 'A', hub: '', printerSide: 'right', showKeyButton: true, idleSec: 60, inviteSec: 20, freeSec: 60, freeOnlySec: 180, rotate: 0, adminPin: '' };
const G = { grade: null, mode: 'solo', cipher: null, i: 0, duo: false, host: false, screen: 'idle', done: [] };   // done = 이번 체험에서 끝낸 창구
let token = 0;                                    // 화면이 바뀌면 진행 중이던 재생·대기를 끊는다
const alive = (t) => t === token;

function fit() {
  const s = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
  stage.style.transform = `scale(${s}) rotate(${CFG.rotate ? 180 : 0}deg)`;   // rotate: 모니터를 뒤집어 달았을 때 화면만 돌린다(터치는 그대로 맞는다)
}
window.addEventListener('resize', fit); fit();

// ───────── 소리 ─────────
let AC = null, MG = null; const tones = {};
let VOL = 0.8; try { const v = parseFloat(localStorage.getItem('vol')); if (v >= 0 && v <= 1) VOL = v; } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); MG = AC.createGain(); MG.gain.value = VOL; MG.connect(AC.destination); } catch (e) { return null; } }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function setVol(v) { VOL = Math.max(0, Math.min(1, Math.round(v * 10) / 10)); if (MG) MG.gain.value = VOL; try { localStorage.setItem('vol', VOL); } catch (e) { /* 무시 */ } }
function tone(name, on, freq) {
  const ac = audio(); if (!ac) return;
  if (!tones[name] && !on) return;
  if (!tones[name]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = freq || 600; g.gain.value = 0; o.connect(g).connect(MG); o.start();
    tones[name] = g;
  }
  tones[name].gain.setTargetAtTime(on ? 0.22 : 0, ac.currentTime, 0.006);
}
function knock(freq = 190) {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'triangle'; o.frequency.value = freq; g.gain.value = 0.5;
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.09);
  o.connect(g).connect(MG); o.start(); o.stop(ac.currentTime + 0.1);
}
function allQuiet() { for (const k in tones) tone(k, false); }

// 효과음·안내음: 소리 파일 없이 그 자리에서 만든다. [주파수, 시작(초), 길이(초), 세기, 파형]
const SFX = {
  tap: [[880, 0, 0.05, 0.08, 'sine']],                                                     // 화면 버튼
  ok: [[659, 0, 0.22, 0.2], [988, 0.11, 0.42, 0.2]],                                       // 맞음: 올라가는 두 음
  no: [[330, 0, 0.2, 0.16, 'triangle'], [262, 0.14, 0.34, 0.16, 'triangle']],              // 다름: 낮고 부드럽게 내려가는 두 음
  send: [[523, 0, 0.1, 0.14], [659, 0.07, 0.1, 0.14], [784, 0.14, 0.1, 0.14], [1047, 0.21, 0.3, 0.16]],   // 답이 감
  arrive: [[1568, 0, 0.5, 0.2], [2093, 0, 0.3, 0.06], [1568, 0.26, 0.9, 0.2], [2093, 0.26, 0.5, 0.06]],   // 전보 도착: 창구 종 두 번
  invite: [[784, 0, 0.35, 0.18], [659, 0.3, 0.6, 0.18]],                                   // 옆 책상의 부름
  link: [[523, 0, 0.18, 0.16], [659, 0.13, 0.18, 0.16], [784, 0.26, 0.5, 0.18]],           // 선이 이어짐
  end: [[523, 0, 0.2, 0.18], [659, 0.16, 0.2, 0.18], [784, 0.32, 0.2, 0.18], [1047, 0.48, 0.9, 0.2], [784, 0.48, 0.9, 0.08], [659, 0.48, 0.9, 0.08]],   // 임명
  tick: [[1175, 0, 0.06, 0.1]],                                                            // 자유 통신 마지막 5초
};
function sfx(name) {
  const ac = audio(); const notes = SFX[name]; if (!ac || !notes) return;
  for (const [f, at, dur, vol, type] of notes) {
    const o = ac.createOscillator(), g = ac.createGain(); const t = ac.currentTime + at;
    o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(MG); o.start(t); o.stop(t + dur + 0.03);
  }
}

// ───────── 전신기 입력 ─────────
let lastAct = performance.now();
let lastPing = 0;
function activity() {
  lastAct = performance.now();
  if (G.duo && lastAct - lastPing > 5000) { lastPing = lastAct; Net.send({ t: 'act' }); }   // 상대 화면이 대기로 돌아가지 않게 알린다
}
const Input = {
  down: null, up: null, isDown: false, t0: 0,
  clear() { this.down = this.up = null; this.isDown = false; allQuiet(); },
  press() { if (this.isDown) return; this.isDown = true; this.t0 = performance.now(); activity(); audio(); const k = $('.keybtn'); if (k) k.classList.add('dn'); if (this.down) this.down(); },
  release() { if (!this.isDown) return; this.isDown = false; const d = performance.now() - this.t0; const k = $('.keybtn'); if (k) k.classList.remove('dn'); if (this.up) this.up(d); },
};
window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) Input.press(); } });
window.addEventListener('keyup', (e) => { if (e.code === 'Space') { e.preventDefault(); Input.release(); } });
window.addEventListener('pointerdown', (e) => { activity(); audio(); const b = e.target.closest && e.target.closest('button'); if (b && !b.disabled && !b.classList.contains('keybtn')) sfx('tap'); }, true);
stage.addEventListener('pointerdown', (e) => { if (e.target.closest('.keybtn')) { e.preventDefault(); Input.press(); } });
window.addEventListener('pointerup', () => { if (Input.isDown && $('.keybtn.dn')) Input.release(); });

const TIMING = { low: { thr: 330, gap: 950, unit: 220 }, mid: { thr: 290, gap: 850, unit: 170 }, high: { thr: 260, gap: 750, unit: 140 } };
const tm = () => TIMING[G.grade || 'mid'];

// 모스 입력: 눌렀다 뗄 때마다 점·선, 잠깐 쉬면 한 글자가 끝난다
function morseKeyer({ onMark, onLetter, onDown, onUp }) {
  let buf = '', timer = null, raf = 0;
  const { thr, gap } = tm();
  const meter = $('.meter i');
  Input.down = () => {
    clearTimeout(timer); tone('me', true, 620); if (onDown) onDown();
    const t0 = performance.now();
    const step = () => { if (!Input.isDown) return; if (meter) meter.style.width = Math.min(100, (performance.now() - t0) / (thr / 0.38) * 100) + '%'; raf = requestAnimationFrame(step); };
    step();
  };
  Input.up = (d) => {
    tone('me', false); cancelAnimationFrame(raf); if (meter) meter.style.width = '0';
    const m = d < thr ? '.' : '-'; buf += m; if (onUp) onUp(d); if (onMark) onMark(m, buf);
    timer = setTimeout(() => { const b = buf; buf = ''; onLetter(b); }, gap);
  };
  return { stop() { clearTimeout(timer); cancelAnimationFrame(raf); } };
}
// 탭 입력: 두드린 횟수를 세고, 잠깐 쉬면 한 묶음이 끝난다
function tapKeyer({ onTap, onGroup, onDown }) {
  let n = 0, timer = null;
  Input.down = () => { knock(); n++; if (onDown) onDown(); if (onTap) onTap(n); clearTimeout(timer); timer = setTimeout(() => { const c = n; n = 0; onGroup(c); }, 800); };
  Input.up = () => {};
  return { stop() { clearTimeout(timer); } };
}

// ───────── 화면 조각 ─────────
const marks = (code, cls = '') => `<span class="g ${cls}">${[...code].map((c) => `<span class="${c === '.' ? 'd' : 's'}"></span>`).join('')}</span>`;
const dots = (n) => `<span class="g">${'<span class="d"></span>'.repeat(n)}</span>`;
function topBar(left, right = '') {
  return `<div class="top"><div class="l">${left}</div><div class="r"><span>${right}</span><button class="home" data-act="home">처음으로</button></div></div>`;
}
// 토러스의 말은 문장 단위로 줄을 바꾼다(문장 가운데에서 끊기지 않게). 이미 줄바꿈이 들어 있으면 그대로 둔다.
const lines = (text) => (text.includes('<br>') ? text : text.replace(/([.?!])\s+(?=\S)/g, '$1<br>'));
function torus(img, text, big = false) {
  return `<div class="torus ${big ? 'big' : ''}"><img src="assets/torus-${img}.png" alt=""><div class="bubble" id="say">${lines(text)}</div></div>`;
}
function say(text, shake = false) { const b = $('#say'); if (!b) return; b.innerHTML = lines(text); if (shake) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); } }
const keyBtn = () => (CFG.showKeyButton ? '<button class="keybtn" aria-label="전신기">전신기<br><span style="font-size:15px;font-weight:500">스페이스바</span></button>' : '');
const winLabel = () => (G.cipher ? `${WINDOWS[G.cipher].win} · ${WINDOWS[G.cipher].name}` : '토러스 전신국');
function show(name, html) {
  token++; Input.clear(); G.screen = name; stage.innerHTML = html; activity();
  return token;
}
stage.addEventListener('click', (e) => { const b = e.target.closest('[data-act="home"]'); if (b) goHome(); });
function goHome() { if (G.duo) Net.send({ t: 'bye' }); idle(); }

// ───────── 대기 → 시작 → 학년·인원 → 창구 ─────────
function idle() {
  Object.assign(G, { grade: null, mode: 'solo', cipher: null, i: 0, duo: false, host: false, done: [] });
  show('idle', `<div class="idle"><img class="bg" src="assets/bg-office.png" alt="">
    <div class="bar"><b>토러스 전신국</b><span><img class="logo" src="assets/logo.png" alt="경남수학문화관" onerror="this.remove()"><em>수학과 암호</em></span></div>
    <img class="t" src="assets/torus-greet.png" alt="">
    <div class="bubble">${STORY.idle.replace(', ', ',<br>')}</div>
    <button class="btn y" id="start">${STORY.idleBtn}</button><div id="adm" style="position:absolute;left:0;top:0;width:150px;height:84px"></div></div>`);
  $('#start').onclick = setup;
  Input.down = setup;
  let hold = null;                                // 왼쪽 위 '토러스 전신국' 글자를 3초 누르면 관리자 화면
  $('#adm').onpointerdown = () => { hold = setTimeout(adminGate, 3000); };
  $('#adm').onpointerup = $('#adm').onpointerleave = () => clearTimeout(hold);
}

function setup() {
  const t = show('setup', topBar('토러스 전신국', '1 준비 · 2 창구 고르기 · 3 전보 처리') + `<div class="body"><div class="row grow" style="gap:40px">
    <div class="col center" style="width:400px">${`<div class="bubble" id="say" style="font-size:24px">${STORY.intro.mid.join('<br>')}</div>`}<img src="assets/torus-greet.png" alt="" style="width:290px;height:290px"></div>
    <div class="col grow" style="gap:20px">
      <div class="h">${STORY.askGrade}</div>
      <div class="row" id="grades">${GRADES.map((g) => `<button class="pick" data-g="${g}">${GRADE_NAME[g].replace(' · ', '<br>')}</button>`).join('')}</div>
      <div class="h">${STORY.askMode}</div>
      <div class="row" id="modes"><button class="pick on" data-m="solo">혼자 하기<small>토러스와 창구 세 곳</small></button>
        <button class="pick" data-m="duo" id="duoBtn">둘이 통신하기<small id="duoNote">옆 책상 친구와 한 팀</small></button></div>
      <div class="row" style="justify-content:flex-end"><button class="btn y" id="next" disabled>다음</button></div>
    </div></div></div>`);
  G.mode = 'solo';
  const refresh = () => {
    $$('#grades .pick').forEach((b) => b.classList.toggle('on', b.dataset.g === G.grade));
    $$('#modes .pick').forEach((b) => b.classList.toggle('on', b.dataset.m === G.mode));
    $('#next').disabled = !G.grade;
    if (G.grade) say(STORY.intro[G.grade].join('<br>'));
    const off = !Net.peer; $('#duoBtn').disabled = off; $('#duoNote').textContent = off ? '옆 책상이 꺼져 있어' : '옆 책상 친구와 한 팀';
    if (off && G.mode === 'duo') { G.mode = 'solo'; refresh(); }
  };
  $$('#grades .pick').forEach((b) => (b.onclick = () => { G.grade = b.dataset.g; refresh(); }));
  $$('#modes .pick').forEach((b) => (b.onclick = () => { G.mode = b.dataset.m; refresh(); }));
  $('#next').onclick = () => (G.mode === 'duo' ? invite() : windowSel());
  Net.onPresence = () => { if (alive(t)) refresh(); };
  refresh();
}

const ART = {
  morse: marks('.-.-', 'sm'),
  caesar: ['A', 'B', 'C', '→', 'D'].map((c) => (c === '→' ? '<b style="font-size:22px;color:var(--amber)">→</b>' : `<span class="acell${c === 'D' ? ' on' : ''}">${c}</span>`)).join(''),
  tap: `<span style="display:grid;grid-template-columns:repeat(5,12px);gap:3px">${Array.from({ length: 25 }, (_, i) => `<span style="width:12px;height:12px;border-radius:3px;background:${i === 7 ? 'var(--amber)' : '#8E7650'}"></span>`).join('')}</span>`,
};
function windowSel(note) {
  const duo = G.duo; const n = G.done.length;
  const card = ([k, w]) => {
    const fin = !duo && G.done.includes(k);
    return `<div class="wcard${fin ? ' fin' : ''}"><div class="whead"><div class="ww">${w.win}</div><div class="wn">${w.name}</div></div><div class="art">${ART[k]}${fin ? '<img class="stamp" src="assets/stamp-done.png" alt="처리 완료">' : ''}</div><div class="wd">${w.desc.join('<br>')}</div><div class="wt">${w.tool}</div>
      ${fin ? '<button class="btn" disabled style="min-height:62px;font-size:22px">처리 완료</button>' : `<div class="row" style="gap:10px"><button class="btn" data-info="${k}" style="min-height:62px;font-size:19px;padding:0 16px">알아보기</button><button class="btn y grow" data-c="${k}" style="min-height:62px;font-size:22px;padding:0 10px">이 창구로</button></div>`}</div>`;
  };
  show('window', topBar(`토러스 전신국 · ${GRADE_NAME[G.grade]} · ${duo ? '둘이 통신하기' : '혼자 하기'}`, n ? `창구 ${n} / 3 처리` : '2 창구 고르기') + `<div class="body">
    <div class="row">${torus('guide', note || (n ? STORY.winDone(WINDOWS[G.done[n - 1]].win)[G.grade] : STORY.askWindow[G.grade]))}${n ? '<div class="grow"></div><button class="btn sm" id="fin">여기서 마치기</button>' : ''}</div>
    <div class="row grow" style="align-items:stretch">${Object.entries(WINDOWS).map(card).join('')}</div></div>`);
  if (n) { sfx('ok'); $('#fin').onclick = () => end(false); }
  const go = (k) => {
    G.cipher = k; G.i = 0;
    if (duo) { Net.send({ t: 'start', kind: 'mission', cipher: G.cipher, grade: G.grade }); duoBegin('mission'); } else guide();
  };
  $$('[data-c]').forEach((b) => (b.onclick = () => go(b.dataset.c)));
  $$('[data-info]').forEach((b) => (b.onclick = () => info(b.dataset.info, go)));
}

// 암호 알아보기: 한 장에 한 가지씩 넘겨 본다(어떤 암호일까 → 어디서 왔을까 → 여기서는 이렇게 → 수학으로 보면).
// 글은 data.js 의 INFO. '여기서는 이렇게' 장의 작동 예시는 영상 파일이 아니라 화면에서 바로 움직이는 그림이다.
function info(k, go, page = 0) {
  const w = WINDOWS[k]; const low = G.grade === 'low'; const d = INFO[k][low ? 'low' : 'other'];
  const pages = [['어떤 암호일까', d.what, 'demo'], ['어디서 왔을까', d.history, 'pic'], ['여기서는 이렇게', d.how, 'anim']].concat(d.math ? [['수학으로 보면', d.math, 'math']] : []);
  const [title, text, kind] = pages[page]; const last = page === pages.length - 1;
  const cells = (str, cls = '') => [...str].map((ch) => `<span class="cell ${cls}">${ch}</span>`).join('');
  const grid = (hl) => `<div class="tapgrid big"><span></span>${[1, 2, 3, 4, 5].map((n) => `<span class="hd">${n}</span>`).join('')}${TAP_ROWS.map((r, i) => `<span class="hd">${i + 1}</span>${[...r].map((ch, c) => `<span class="ce" data-r="${i + 1}" data-c2="${c + 1}"${hl && ch === hl ? ' style="background:var(--amber)"' : ''}>${ch}</span>`).join('')}`).join('')}</div>`;
  const visual = {
    demo: {
      morse: `<div class="units">${morseUnits(low ? '5' : 'SOS').map((u) => `<div class="unit"><div class="c">${u.ch}</div><div class="k">${marks(u.code, 'sm')}</div></div>`).join('')}</div>`,
      caesar: `<div class="strip" style="width:400px">${[0, 3].map((sh, r) => `<div class="r ${r ? 'c' : 'p'}"><span class="lab">${r ? '3칸 밀기' : '원래'}</span>${cells([...(low ? '012345' : 'ABCDEF')].map((ch) => caesar(ch, sh)).join(''))}</div>`).join('')}</div>`,
      tap: low ? `<div class="unit"><div class="c">3</div><div class="k">${dots(3)}</div></div>` : grid('H'),
    }[k],
    pic: `<img src="assets/info-${k}.png" alt="" style="width:380px;height:380px;object-fit:contain">`,
    anim: '<div class="anim" id="anim"></div>',
    math: {
      morse: `<div class="col" style="gap:10px">${[['한 번', ['.', '-']], ['두 번', ['..', '.-', '-.', '--']]].map(([n, cs]) => `<div class="mrow"><b>${n}</b>${cs.map((c) => `<span class="mchip">${marks(c, 'sm')}</span>`).join('')}<em>${cs.length}가지</em></div>`).join('')}<div class="mrow"><b>세 번</b><em>8가지</em></div><div class="mrow"><b>네 번</b><em>16가지</em></div></div>`,
      caesar: `<div class="kgrid">${Array.from({ length: 25 }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>`,
      tap: grid('H') + '<div class="h" style="text-align:center;margin-top:8px">( 2 , 3 ) = H</div>',
    }[k],
  }[kind];
  const t = show('info', topBar(`${w.win} · ${w.name}`, `알아보기 ${page + 1} / ${pages.length}`) + `<div class="body"><div class="row grow" style="align-items:center;gap:36px">
    <div class="ivis">${visual}</div>
    <div class="col grow" style="gap:18px;justify-content:center">
      <div class="istep">${w.name} <b>${page + 1}</b></div>
      <div class="ititle">${title}</div>
      <div class="itext">${text.map((x) => `<p>${x}</p>`).join('')}</div>
    </div></div>
    <div class="row"><button class="btn sm" id="back"${last ? ' style="visibility:hidden"' : ''}>창구 고르기로</button><div class="grow pager">${pages.map((_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('')}</div>
      ${page ? '<button class="btn" id="prev" style="min-height:62px;font-size:22px">이전</button>' : ''}<button class="btn y" id="nextp" style="min-height:62px;font-size:22px;min-width:190px">${last ? '창구 고르기로' : '다음'}</button></div></div>`);
  $('#back').onclick = () => windowSel();
  if (page) $('#prev').onclick = () => info(k, go, page - 1);
  $('#nextp').onclick = () => (last ? windowSel() : info(k, go, page + 1));
  if (kind === 'anim') infoAnim(k, low, t);
}

// 작동 예시: 화면에서 되풀이해 움직인다(소리 없음). 화면이 바뀌면 멈춘다.
async function infoAnim(k, low, t) {
  const box = $('#anim'); const on = () => alive(t) && document.body.contains(box);
  const key = '<div class="akey" id="akey"><span>전신기</span></div>';
  while (on()) {
    if (k === 'morse') {
      const word = low ? '3' : 'SOS';
      box.innerHTML = `${key}<div class="col" style="gap:10px;align-items:center"><div class="sig mini" id="asig"></div><div class="aword" id="aword"></div></div>`;
      for (const u of morseUnits(word)) {
        const g = document.createElement('span'); g.className = 'g'; $('#asig').appendChild(g);
        for (const c of u.code) {
          await wait(230); if (!on()) return;
          $('#akey').classList.add('dn'); await wait(c === '.' ? 150 : 520); if (!on()) return;
          $('#akey').classList.remove('dn'); g.insertAdjacentHTML('beforeend', `<span class="${c === '.' ? 'd' : 's'}"></span>`);
        }
        await wait(650); if (!on()) return;
        $('#aword').textContent += u.ch;
      }
    } else if (k === 'caesar') {
      const src = low ? '012345' : 'ABCDEF';
      box.innerHTML = `<div class="col" style="gap:14px;align-items:center"><div class="strip" style="width:420px"><div class="r p"><span class="lab">원래</span>${[...src].map((ch) => `<span class="cell">${ch}</span>`).join('')}</div><div class="r c"><span class="lab">암호</span>${[...src].map((ch) => `<span class="cell" data-i>${ch}</span>`).join('')}</div></div><div class="aword" id="aword">민 칸 수 0</div></div>`;
      for (let sh = 1; sh <= 3; sh++) {
        await wait(900); if (!on()) return;
        $$('#anim [data-i]').forEach((el, i) => { el.textContent = caesar(src[i], sh); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); });
        $('#aword').textContent = `민 칸 수 ${sh}`;
      }
      await wait(900); if (!on()) return;
      $$('#anim .r.p .cell')[0].classList.add('ring'); $$('#anim [data-i]')[0].classList.add('ring');
      $('#aword').textContent = `${src[0]} → ${caesar(src[0], 3)}`;
    } else {
      const [r, c] = low ? [3] : [2, 3];
      box.innerHTML = `${key}<div class="col" style="gap:12px;align-items:center"><div class="sig mini" id="asig"></div>${low ? '' : `<div class="tapgrid" id="agrid"><span></span>${[1, 2, 3, 4, 5].map((n) => `<span class="hd">${n}</span>`).join('')}${TAP_ROWS.map((row, i) => `<span class="hd">${i + 1}</span>${[...row].map((ch, j) => `<span class="ce" data-r="${i + 1}" data-c2="${j + 1}">${ch}</span>`).join('')}`).join('')}</div>`}<div class="aword" id="aword"></div></div>`;
      const knocks = async (n) => {
        const g = document.createElement('span'); g.className = 'g'; $('#asig').appendChild(g);
        for (let i = 0; i < n; i++) { await wait(300); if (!on()) return false; $('#akey').classList.add('dn'); await wait(110); if (!on()) return false; $('#akey').classList.remove('dn'); g.insertAdjacentHTML('beforeend', '<span class="d"></span>'); }
        return true;
      };
      if (!(await knocks(r))) return;
      await wait(500); if (!on()) return;
      if (low) { $('#aword').textContent = String(r); } else {
        $$(`#agrid [data-r="${r}"]`).forEach((el) => el.classList.add('hl')); $('#aword').textContent = `${r}줄`;
        await wait(900); if (!on()) return;
        if (!(await knocks(c))) return;
        await wait(500); if (!on()) return;
        $$('#agrid .hl').forEach((el) => el.classList.remove('hl')); $(`#agrid [data-r="${r}"][data-c2="${c}"]`).classList.add('sel'); $('#aword').textContent = `${r}줄 ${c}칸 = ${tapLetter(r, c)}`;
      }
    }
    await wait(2400);
  }
}

// 미션 안내 + 전신기 한 번 눌러 보기(카이사르는 바로 시작)
function guide() {
  const t = show('guide', topBar(winLabel(), '미션 안내') + `<div class="body center" style="gap:26px">${torus('guide', STORY.guide[G.cipher][G.grade], true)}
    ${G.cipher === 'caesar' ? '<button class="btn y" id="go">시작</button>' : `<div class="row">${keyBtn()}<div class="trycue"><i></i><span id="try">${lines(G.cipher === 'tap' ? STORY.tryTap : STORY.tryKey[G.grade])}</span></div></div>`}</div>`);
  if (G.cipher === 'caesar') { $('#go').onclick = () => solve(); return; }
  Input.down = () => { G.cipher === 'tap' ? knock() : tone('me', true, 620); };
  Input.up = async () => { tone('me', false); Input.clear(); $('#try').textContent = '좋아, 전보가 온다.'; await wait(900); if (alive(t)) solve(); };
}

// ───────── 신호 들려주기 ─────────
async function playMorse(units, el, t) {
  const U = tm().unit; el.innerHTML = '';
  await wait(500);
  for (const [i, u] of units.entries()) {
    if (!alive(t)) return;
    const g = document.createElement('span'); g.className = 'g' + (i && u.word !== units[i - 1].word ? ' sp' : ''); el.appendChild(g);
    for (const c of u.code) {
      if (!alive(t)) return;
      const m = document.createElement('span'); m.className = c === '.' ? 'd' : 's'; g.appendChild(m);
      tone('rx', true, 540); await wait(c === '.' ? U : U * 3); tone('rx', false); await wait(U);
    }
    await wait(U * 3);
  }
}
async function playTap(units, el, t) {
  el.innerHTML = ''; await wait(500);
  for (const u of units) {
    const g = document.createElement('span'); g.className = 'g'; g.style.gap = '22px'; g.style.padding = '0 14px'; el.appendChild(g);
    for (const n of u.code) {
      const part = document.createElement('span'); part.className = 'g'; g.appendChild(part);
      for (let k = 0; k < n; k++) { if (!alive(t)) return; knock(); part.insertAdjacentHTML('beforeend', '<span class="d"></span>'); await wait(330); }
      await wait(650);
    }
    await wait(700);
  }
}

// ───────── 종이 전보 ─────────
function ticketBody(tk) {
  if (tk.kind === 'morse') return tk.units.map((u, i) => marks(u.code, 'sm' + (i && u.word !== tk.units[i - 1].word ? ' sp' : ''))).join('');
  if (tk.kind === 'tap') return tk.units.map((u) => `<span class="g" style="gap:10px;padding:5px 9px;border:2px solid var(--line);border-radius:12px">${u.code.map((n) => `<span class="g" style="gap:4px">${'<span class="d"></span>'.repeat(n)}</span>`).join('')}</span>`).join('');
  return `<span>${tk.text}</span>${tk.k ? `<span style="font-size:20px;letter-spacing:0">${tk.k}칸</span>` : ''}`;
}
function paperHTML(tk) {
  return `<div class="paper"><div class="ph">${tk.lines[0]}</div><div>${tk.lines.slice(1).join('<br>')}</div><div class="pb">${ticketBody(tk)}</div><div>${tk.foot.join('<br>')}</div></div>`;
}
async function printTicket(tk) {
  try {
    const r = await fetch('/print', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tk) });
    return (await r.json()).ok === true;
  } catch (e) { return false; }
}
function makeTicket(word, k, duo, hideK) {
  const tk = { kind: G.cipher, lines: [PAPER.head, PAPER.win[G.cipher], duo ? PAPER.fromDuo : PAPER.fromSolo], foot: [(duo ? PAPER.footDuo : PAPER.footSolo)[G.grade], PAPER.keep] };
  if (G.cipher === 'morse') tk.units = morseUnits(word);
  else if (G.cipher === 'tap') tk.units = tapUnits(word);
  else { tk.text = caesar(word, k); tk.k = hideK ? 0 : k; }
  return tk;
}

// ───────── 카이사르 글자 띠 ─────────
function stripHTML(digits) {
  const row = (cls, lab) => `<div class="r ${cls}"><span class="lab">${lab}</span>${Array.from({ length: digits ? 10 : 26 }, () => '<span class="cell"></span>').join('')}</div>`;
  return `<div class="col" style="gap:8px"><div class="strip" id="strip">${row('p', digits ? '원래 숫자' : '원래 글자')}${row('c', digits ? '암호 숫자' : '암호 글자')}</div>
    <div class="kctl"><button class="btn sm" id="km">◀ 한 칸</button><div class="n">민 칸 수 <span id="kn">0</span></div><button class="btn sm" id="kp">한 칸 ▶</button></div></div>`;
}
function stripBind(digits, onChange) {
  const src = digits ? '0123456789' : ABC; let k = 0;
  const draw = () => {
    $$('#strip .p .cell').forEach((c, i) => (c.textContent = src[i]));
    $$('#strip .c .cell').forEach((c, i) => (c.textContent = src[(i + k) % src.length]));
    $('#kn').textContent = k; if (onChange) onChange(k);
  };
  $('#km').onclick = () => { k = (k + src.length - 1) % src.length; draw(); };
  $('#kp').onclick = () => { k = (k + 1) % src.length; draw(); };
  draw();
  return () => k;
}

// ───────── 풀기 ─────────
const soloItem = () => WORDS[G.cipher][G.grade].solo[SOLO_PICK[G.i]];     // 혼자 하기에서 지금 풀 전보
const isDigits = (w) => /^[0-9]+$/.test(w);
const choicesFor = (p) => shuffle([p.rx, ...p.d]);        // 보기 = 정답 + 그 문제에 맞춰 고른 헷갈리는 말 둘
const sideWord = () => (CFG.printerSide === 'left' ? '← 왼쪽 상자에서<br>종이가 나왔어' : '오른쪽 상자에서<br>종이가 나왔어 →');

async function solve() {
  const p = soloItem();
  const isPaper = G.i === SOLO_PICK.length - 1;                  // 창구의 마지막 전보는 종이 전보
  const c = G.cipher; const isNum = isDigits(p.rx);
  const tk = isPaper ? makeTicket(p.rx, p.k, false, p.hideK) : null;
  let printed = false;
  if (isPaper) printed = await printTicket(tk);
  const line = isPaper ? (printed ? STORY.paper : STORY.paperNone)[G.grade] : (G.i === 0 ? STORY.guide[c][G.grade] : STORY.solveAsk[G.grade]);
  const mid = isPaper
    ? paperRow(line, printed, tk, c === 'tap' && !isNum ? tapGridHTML() : '')
    : c === 'caesar'
      ? `<div class="row" style="justify-content:center;gap:30px"><div class="cipher">${caesar(p.rx, p.k)}</div><div class="h">${p.hideK ? '몇 칸인지는 숨겨져 있어' : p.k + (isNum ? '칸 밀어 잠근 수' : '칸 밀어 잠근 말')}</div></div>`
      : c === 'morse'
        ? `<div class="sig" id="sig"></div><div class="row" style="justify-content:center"><span class="note">소리가 날 때마다 점과 선이 찍혀. 책상 위 부호표에서 찾아봐.</span><button class="btn sm" id="again">다시 듣기</button></div>`
        : `<div class="row" style="align-items:flex-start"><div class="col grow"><div class="sig" id="sig"></div><div class="row" style="justify-content:center"><span class="note">${isNum ? '똑똑 소리가 몇 번인지 세어 봐.' : '똑똑 소리를 세어 봐. 앞 묶음은 줄, 뒤 묶음은 칸이야.'}</span><button class="btn sm" id="again">다시 듣기</button></div></div>${isNum ? '' : tapGridHTML()}</div>`;
  const t = show('solve', topBar(winLabel(), `전보 ${G.i + 1} / ${SOLO_PICK.length} · ${isPaper ? '진짜 전보' : '풀기'}`) + `<div class="body">
    ${isPaper ? '' : torus('listen', line)}${mid}
    ${c === 'caesar' ? stripHTML(isNum) : ''}
    <div class="grow"></div>
    <div class="row" style="justify-content:space-between"><div class="h">${isPaper ? '전보에 적힌 말은?' : STORY.solveAsk[G.grade]}</div>${isPaper && printed ? '<button class="btn sm" id="nopaper">종이가 안 나왔어</button>' : ''}</div>
    <div class="choices">${choicesFor(p).map((w) => `<button class="choice" data-w="${w}">${w}</button>`).join('')}</div></div>`);
  if (c === 'caesar') stripBind(isNum);
  if (isPaper) sfx('arrive');
  const play = () => { if (c === 'morse') playMorse(morseUnits(p.rx), $('#sig'), t); else if (c === 'tap') playTap(tapUnits(p.rx), $('#sig'), t); };
  if (!isPaper && c !== 'caesar') { play(); $('#again').onclick = () => { allQuiet(); const t2 = show('solve', stage.innerHTML); rebindSolve(p, t2); }; }
  if ($('#nopaper')) $('#nopaper').onclick = () => { $('#mid').innerHTML = paperHTML(tk); say(STORY.paperNone[G.grade]); $('#nopaper').remove(); };
  bindChoices(p, t);
}
function rebindSolve(p, t) {                       // '다시 듣기' 뒤에 버튼을 다시 잇는다
  const c = G.cipher;
  if (c === 'morse') playMorse(morseUnits(p.rx), $('#sig'), t); else playTap(tapUnits(p.rx), $('#sig'), t);
  $('#again').onclick = () => { allQuiet(); const t2 = show('solve', stage.innerHTML); rebindSolve(p, t2); };
  bindChoices(p, t);
}
function bindChoices(p, t) {
  $$('.choice').forEach((b) => (b.onclick = async () => {
    if (b.dataset.w === p.rx) {
      b.classList.add('ok'); $$('.choice').forEach((x) => (x.disabled = true)); allQuiet(); sfx('ok');
      say(STORY.correct[G.grade]); await wait(1300); if (alive(t)) reply();
    } else { b.classList.add('no'); b.disabled = true; sfx('no'); say(STORY.wrong[G.grade], true); }
  }));
}
function paperRow(line, printed, tk, extra) {     // 토러스 · 종이 전보(또는 프린터 상자 안내) · 덧붙일 것
  return `<div class="row" style="gap:24px"><div class="pside">${torus('telegram', line)}</div><div id="mid" style="flex:none">${printed ? `<div class="boxhint" style="width:420px"><img src="assets/obj-printer-box.png" alt=""><div>${sideWord()}</div></div>` : paperHTML(tk)}</div>${extra}</div>`;
}
function tapGridHTML() {
  return `<div class="col" style="flex:none;gap:6px"><div class="tapgrid"><span></span>${[1, 2, 3, 4, 5].map((n) => `<span class="hd">${n}</span>`).join('')}${TAP_ROWS.map((r, i) => `<span class="hd">${i + 1}</span>${[...r].map((ch) => `<span class="ce">${ch === 'C' ? 'C' : ch}</span>`).join('')}`).join('')}</div><span class="note" style="font-size:15px">왼쪽 = 줄, 위 = 칸 · K는 C 자리</span></div>`;
}

// ───────── 답하기 ─────────
// 낱말을 전신기(모스·탭)나 글자판(카이사르)으로 보내게 한다. 다 보내면 onDone.
function sendUI({ word, k, hint, onDone, live }) {
  const c = G.cipher;
  if (c === 'caesar') {
    const digits = /^[0-9]+$/.test(word); const target = caesar(word, k); let typed = '';
    const html = `<div class="row" style="gap:30px"><div class="col"><div class="h">보낼 말</div><div class="cipher" style="font-size:44px">${word}</div></div>
      <div class="col"><div class="h">${k}칸 밀어 잠근 ${digits ? '숫자' : '글자'}</div><div class="typed" id="typed">${[...word].map(() => '<span></span>').join('')}</div></div></div>
      ${stripHTML(digits)}<div class="kb ${digits ? 'num' : ''}" id="kb">${[...(digits ? '0123456789' : ABC)].map((ch) => `<button data-k="${ch}">${ch}</button>`).join('')}<button class="del" data-k="del">지우기</button></div>`;
    return { html, bind() {
      stripBind(digits);
      $('#kb').onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        typed = b.dataset.k === 'del' ? typed.slice(0, -1) : (typed + b.dataset.k).slice(0, word.length);
        $$('#typed span').forEach((s, i) => (s.textContent = typed[i] || ''));
        if (typed.length === word.length) { if (typed === target) onDone(); else { sfx('no'); say(`${k}칸 밀었는지 띠를 다시 봐.`, true); typed = ''; setTimeout(() => $$('#typed span').forEach((s) => (s.textContent = '')), 500); } }
      };
    } };
  }
  const units = c === 'morse' ? morseUnits(word) : tapUnits(word);
  const unitHTML = units.map((u, i) => `<div class="unit ${i && u.word !== units[i - 1].word ? 'sp' : ''}"><div class="c">${u.ch}</div><div class="k">${hint ? (c === 'morse' ? `<span class="g sm" style="gap:5px;display:flex">${[...u.code].map((m) => `<span class="${m === '.' ? 'd' : 's'}"></span>`).join('')}</span>` : (u.code.length === 1 ? u.code[0] + '번' : u.code.join(' - '))) : ''}</div></div>`).join('');
  const html = `<div class="row" style="align-items:flex-start;gap:28px"><div class="col" style="flex:1"><div class="h">전신기로 보낼 글자</div><div class="units" id="units">${unitHTML}</div>
      ${c === 'morse' ? '<div class="h">누르는 길이</div><div class="meter"><i></i><b style="left:38%"></b></div><div class="row note" style="justify-content:space-between"><span>짧게 = 점</span><span>이 선을 넘으면 선</span><span>길게 = 선</span></div>' : ''}
      <div class="h">지금 누른 것</div><div class="buf" id="buf"></div></div>
      ${c === 'tap' && !isDigits(word) ? tapGridHTML() : ''}${keyBtn()}</div>`;
  return { html, bind() {
    let i = 0; const cur = () => $$('#units .unit').forEach((u, n) => { u.classList.toggle('done', n < i); u.classList.toggle('cur', n === i); });
    cur();
    const good = () => { i++; cur(); $('#buf').innerHTML = ''; if (i >= units.length) { Input.clear(); onDone(); } };
    const bad = () => { $('#buf').innerHTML = ''; sfx('no'); say(c === 'morse' ? '점과 선이 달라. 그 글자만 다시 보내 봐.' : '횟수가 달라. 그 글자만 다시 두드려 봐.', true); };
    if (c === 'morse') {
      morseKeyer({ onDown: () => live && Net.send({ t: 'k', d: 1 }), onUp: (ms) => live && Net.send({ t: 'k', d: 0, ms }),
        onMark: (m, buf) => { $('#buf').innerHTML = marks(buf, 'sm'); },
        onLetter: (b) => { if (b === units[i].code) { if (live) Net.send({ t: 'kl' }); good(); } else { if (live) Net.send({ t: 'kx' }); bad(); } } });
    } else {
      let groups = [];
      tapKeyer({ onDown: () => live && Net.send({ t: 'k', d: 1 }), onTap: (n) => { $('#buf').innerHTML = groups.map((g) => dots(g)).join('<span style="width:22px"></span>') + dots(n); },
        onGroup: (n) => {
          groups.push(n); if (live) Net.send({ t: 'kg' });
          if (groups.length < units[i].code.length) return;
          const ok = groups.join() === units[i].code.join(); groups = [];
          if (ok) { if (live) Net.send({ t: 'kl' }); good(); } else { if (live) Net.send({ t: 'kx' }); bad(); }
        } });
    }
  } };
}

function reply() {
  const p = soloItem();
  let t;
  const ui = sendUI({ word: p.tx, k: p.k, hint: G.grade !== 'high', onDone: async () => {
    sfx('send'); say(STORY.replyDone[G.grade]); await wait(1400); if (!alive(t)) return;
    G.i++;
    if (G.i < SOLO_PICK.length) return solve();
    if (!G.done.includes(G.cipher)) G.done.push(G.cipher);          // 이 창구 끝: 세 창구를 다 하면 임명, 아니면 창구 화면으로 돌아가 도장을 보여 준다
    if (G.done.length >= 3) end(false); else windowSel();
  } });
  t = show('reply', topBar(winLabel(), `전보 ${G.i + 1} / ${SOLO_PICK.length} · 답하기`) + `<div class="body">${torus('key', p.ask)}${ui.html}</div>`);
  ui.bind();
}

function end(duo) {
  const t = show('end', topBar(winLabel(), '통신원 임명') + `<div class="body center" style="gap:26px">${torus('badge', (duo ? STORY.duo.end : G.done.length >= 3 ? STORY.endAll : STORY.end)[G.grade], true)}<button class="btn y" id="again">처음으로</button></div>`);
  G.duo = false; Net.h = {}; sfx('end');
  $('#again').onclick = idle;
  setTimeout(() => { if (alive(t)) idle(); }, 15000);
}

// ───────── 둘이 통신하기 ─────────
const Net = {
  ws: null, peer: false, onPresence: null, h: {},
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ ...o, to: 'peer' })); },
  connect() {
    const url = CFG.hub || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    let ws; try { ws = new WebSocket(url); } catch (e) { return; }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', id: CFG.console, local: !CFG.hub }));
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onNet(m); };
    ws.onclose = () => { this.peer = false; if (this.onPresence) this.onPresence(); setTimeout(() => this.connect(), 2000); };
  },
};
function connectLocal() {                           // 허브가 다른 기기일 때: 이 기기의 전신기 신호만 받는 연결
  if (!CFG.hub) return;
  const ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', id: CFG.console + '-local', local: true, quiet: true }));
  ws.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.t === 'key') m.down ? Input.press() : Input.release(); } catch (x) {} };
  ws.onclose = () => setTimeout(connectLocal, 2000);
}
function onNet(m) {
  if (m.t === 'key') { m.down ? Input.press() : Input.release(); return; }
  if (m.t === 'presence') { Net.peer = m.ids.some((id) => id !== CFG.console && !id.endsWith('-local')); if (!Net.peer && G.duo) partnerLeft(); if (Net.onPresence) Net.onPresence(); return; }
  activity();
  if (m.t === 'invite') { if (['idle', 'setup'].includes(G.screen)) inviteGot(m); else Net.send({ t: 'decline' }); return; }
  if (m.t === 'bye') { if (G.duo) partnerLeft(); return; }
  if (Net.h[m.t]) Net.h[m.t](m);
}
function partnerLeft() {
  if (!G.duo) return; G.duo = false; Net.h = {};
  const t = show('left', topBar('토러스 전신국') + `<div class="body center">${torus('retry', STORY.duo.left[G.grade || 'mid'], true)}</div>`);
  setTimeout(() => { if (alive(t)) (G.grade ? windowSel() : idle()); }, 3000);
}
const lower = (a, b) => GRADES[Math.min(GRADES.indexOf(a), GRADES.indexOf(b || a))];

function invite() {
  const t = show('invite', topBar('토러스 전신국', '옆 책상 부르는 중') + `<div class="body center" style="gap:24px">${torus('connect', STORY.duo.inviteWait[G.grade], true)}<div class="timer" id="cnt"></div><button class="btn sm" id="cancel">그만두고 혼자 하기</button></div>`);
  Net.send({ t: 'invite', grade: G.grade });
  let left = CFG.inviteSec; $('#cnt').textContent = left + '초';
  const iv = setInterval(() => { if (!alive(t)) return clearInterval(iv); left--; $('#cnt').textContent = left + '초'; if (left <= 0) { clearInterval(iv); no(); } }, 1000);
  const no = (declined) => { Net.h = {}; Net.send({ t: 'cancel' }); windowSel((declined === true ? STORY.duo.declined : STORY.duo.noAnswer)[G.grade]); };
  $('#cancel').onclick = () => windowSel();
  Net.h = { decline: () => { clearInterval(iv); no(true); },
    accept: (m) => { clearInterval(iv); sfx('link'); G.grade = lower(G.grade, m.grade); G.duo = true; G.host = true; duoPick(); } };
}
function inviteGot(m) {
  const g = G.grade || m.grade;
  const t = show('invited', topBar('토러스 전신국', '옆 책상에서 온 신호') + `<div class="body center" style="gap:24px">${torus('connect', STORY.duo.inviteGot[g], true)}<div class="row"><button class="btn y" id="yes">같이 하기</button><button class="btn" id="no">안 하기</button></div></div>`);
  sfx('invite');
  $('#yes').onclick = () => {
    sfx('link');
    Net.send({ t: 'accept', grade: G.grade }); G.grade = lower(m.grade, G.grade); G.duo = true; G.host = false;
    show('waitpick', topBar('토러스 전신국', '둘이 통신하기') + `<div class="body center">${torus('connect', STORY.duo.linked[G.grade] + '<br>친구가 창구를 고르고 있어.', true)}</div>`);
    Net.h = { start: (s) => { G.grade = s.grade; G.cipher = s.cipher || 'morse'; duoBegin(s.kind); } };
  };
  $('#no').onclick = () => { Net.send({ t: 'decline' }); idle(); };
  Net.h = { cancel: () => { if (alive(t)) idle(); } };
  setTimeout(() => { if (alive(t)) { Net.send({ t: 'decline' }); idle(); } }, (CFG.inviteSec + 2) * 1000);
}
function duoPick() {
  show('duopick', topBar(`토러스 전신국 · ${GRADE_NAME[G.grade]} · 둘이 통신하기`) + `<div class="body center" style="gap:26px">${torus('connect', STORY.duo.linked[G.grade] + '<br>' + STORY.duo.pick[G.grade], true)}
    <div class="row" style="width:760px"><button class="pick" id="m">전보 주고받기<small>세 문제를 함께 푼 뒤 자유 통신 1분</small></button><button class="pick" id="f">자유 통신만 하기<small>하고 싶은 말을 주고받기</small></button></div></div>`);
  $('#m').onclick = () => windowSel(STORY.duo.guide[G.grade]);
  $('#f').onclick = () => { G.cipher = 'morse'; Net.send({ t: 'start', kind: 'free', cipher: 'morse', grade: G.grade }); duoBegin('free'); };
}
async function duoBegin(kind) {
  G.duo = true; G.i = 0;
  const t = show('duointro', topBar(winLabel(), '둘이 통신하기') + `<div class="body center"><img src="assets/bg-two-offices.png" alt="" style="width:460px">${torus('connect', (kind === 'free' ? STORY.duo.freeOnly : STORY.duo.guide)[G.grade])}</div>`);
  await wait(3000); if (!alive(t)) return;
  kind === 'free' ? freeComm(CFG.freeOnlySec, true) : duoRound();
}
const duoItem = () => WORDS[G.cipher][G.grade].duo[G.i];
const duoWord = () => duoItem().w;
const duoK = () => (G.cipher === 'caesar' ? WORDS.caesar[G.grade].duoK[G.i] : 0);
function duoRound() { ((G.i % 2 === 0) === G.host) ? duoSend() : duoRecv(); }
function duoNext(t) {
  setTimeout(() => { if (!alive(t)) return; G.i++; if (G.i < 3) duoRound(); else freeComm(CFG.freeSec, false); }, 2200);
}
function duoSend(note) {
  const word = duoWord();
  let t;
  const ui = sendUI({ word, k: duoK(), hint: true, live: true, onDone: () => {
    Net.send({ t: 'sent', i: G.i }); sfx('send');
    t = show('duosent', topBar(winLabel(), `전보 ${G.i + 1} / 3 · 보냄`) + `<div class="body center">${torus('connect', STORY.duo.sent[G.grade], true)}</div>`);
    Net.h = { again: () => duoSend(STORY.duo.again[G.grade]), solved: () => { sfx('ok'); say(STORY.duo.correct[G.grade]); duoNext(t); } };
  } });
  t = show('duosend', topBar(winLabel(), `전보 ${G.i + 1} / 3 · 보내기`) + `<div class="body">${torus('key', note || STORY.duo.toSend[G.grade])}${ui.html}</div>`);
  ui.bind(); Net.h = {};
}
function duoRecv() {
  const c = G.cipher; const word = duoWord();
  const t = show('duorecv', topBar(winLabel(), `전보 ${G.i + 1} / 3 · 받기`) + `<div class="body">${torus('listen', STORY.duo.toRecv[G.grade])}
    ${c === 'caesar' ? '<div class="h" style="text-align:center">친구가 글자를 밀어 잠그고 있어.</div>' : '<div class="sig" id="sig"></div><div class="note" style="text-align:center">친구가 누르는 대로 소리가 나고 점과 선이 찍혀.</div>'}</div>`);
  let g = null, n = 0;
  const sig = $('#sig'); const newG = () => { g = document.createElement('span'); g.className = 'g'; sig.appendChild(g); };
  Net.h = {
    k: (m) => { if (!sig || !alive(t)) return; if (!g) newG();
      if (c === 'tap') { if (m.d) { knock(230); n++; g.insertAdjacentHTML('beforeend', '<span class="d"></span>'); } return; }
      if (m.d) tone('rx', true, 540); else { tone('rx', false); g.insertAdjacentHTML('beforeend', `<span class="${m.ms < tm().thr ? 'd' : 's'}"></span>`); } },
    kg: () => { if (g) g.insertAdjacentHTML('beforeend', '<span style="width:18px"></span>'); },
    kl: () => { g = null; },
    kx: () => { if (g) { g.remove(); g = null; } },
    sent: () => duoSolve(word),
  };
}
async function duoSolve(word) {
  const c = G.cipher; const tk = makeTicket(word, duoK(), true);
  const printed = await printTicket(tk);
  const isNum = /^[0-9]+$/.test(word);
  const t = show('duosolve', topBar(winLabel(), `전보 ${G.i + 1} / 3 · 풀기`) + `<div class="body">${paperRow((printed ? STORY.duo.paper : STORY.paperNone)[G.grade], printed, tk, (isNum ? '<img class="vault" src="assets/obj-vault.png" alt="">' : '') + (c === 'tap' && !isNum ? tapGridHTML() : ''))}
    ${c === 'caesar' ? stripHTML(isNum) : ''}<div class="grow"></div>
    <div class="row" style="justify-content:space-between"><div class="h">${isNum ? '금고 숫자를 눌러 줘' : '전보에 적힌 말은?'}</div><div class="row">${printed ? '<button class="btn sm" id="nopaper">종이가 안 나왔어</button>' : ''}<button class="btn sm" id="re">다시 보내 달라고 하기</button></div></div>
    ${isNum ? `<div class="row"><div class="typed" id="typed"><span></span><span></span><span></span></div><div class="kb num grow" id="kb">${[...'0123456789'].map((d) => `<button data-k="${d}">${d}</button>`).join('')}</div></div>` : `<div class="choices">${shuffle([word, ...duoItem().d]).map((w) => `<button class="choice" data-w="${w}" style="font-size:${w.length > 5 ? 40 : 54}px">${w}</button>`).join('')}</div>`}</div>`);
  if (c === 'caesar') stripBind(isNum);
  sfx('arrive');
  Net.h = {};
  const ok = () => { sfx('ok'); Net.send({ t: 'solved', i: G.i }); say(STORY.duo.correct[G.grade]); $$('.choice,#kb button').forEach((b) => (b.disabled = true)); duoNext(t); };
  if ($('#nopaper')) $('#nopaper').onclick = () => { $('#mid').innerHTML = paperHTML(tk); $('#nopaper').remove(); };
  $('#re').onclick = () => { Net.send({ t: 'again' }); duoRecv(); };
  if (isNum) {
    let typed = '';
    $('#kb').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; typed += b.dataset.k; $$('#typed span').forEach((s, i) => (s.textContent = typed[i] || ''));
      if (typed.length === 3) { if (typed === word) ok(); else { sfx('no'); say(STORY.duo.wrong[G.grade], true); typed = ''; setTimeout(() => $$('#typed span').forEach((s) => (s.textContent = '')), 500); } } };
  } else $$('.choice').forEach((b) => (b.onclick = () => { if (b.dataset.w === word) { b.classList.add('ok'); ok(); } else { b.classList.add('no'); b.disabled = true; sfx('no'); say(STORY.duo.wrong[G.grade], true); } }));
}

// 자유 통신: 모스부호로 주고받는다. 인쇄하지 않는다.
function freeComm(sec, only) {
  const rev = G.grade === 'high' ? { ...MORSE_REV_EN, ...MORSE_REV_KO } : MORSE_REV_EN;
  const t = show('free', topBar('전선 창구 · 자유 통신', `<span class="timer" id="left"></span>`) + `<div class="body">${torus('connect', (only ? STORY.duo.freeOnly : STORY.duo.free)[G.grade])}
    <div class="row grow" style="align-items:stretch"><div class="pane"><div class="h">내가 보낸 것</div><div class="marks" id="mm"></div><div class="txt" id="mt"></div></div>
    <div class="pane"><div class="h">친구가 보낸 것</div><div class="marks" id="pm"></div><div class="txt" id="pt"></div></div>${keyBtn()}</div>
    <div class="row"><div class="meter grow"><i></i><b style="left:38%"></b></div><button class="btn sm" id="fin">그만하기</button></div></div>`);
  const trim = (el) => { while (el.children.length > 14) el.firstChild.remove(); };
  const raw = new Map(); const txt = (el, ch) => { const r = ((raw.get(el) || '') + ch).slice(-24); raw.set(el, r); el.textContent = composeHangul(r); };
  let mg = null, pg = null, pbuf = '';
  morseKeyer({ onDown: () => Net.send({ t: 'k', d: 1 }), onUp: (ms) => Net.send({ t: 'k', d: 0, ms }),
    onMark: (m) => { if (!mg) { mg = document.createElement('span'); mg.className = 'g sm'; $('#mm').appendChild(mg); trim($('#mm')); } mg.insertAdjacentHTML('beforeend', `<span class="${m === '.' ? 'd' : 's'}"></span>`); },
    onLetter: (b) => { mg = null; txt($('#mt'), rev[b] || '?'); Net.send({ t: 'kl', b }); } });
  Net.h = {
    k: (m) => { if (m.d) return tone('rx', true, 540); tone('rx', false); const mk = m.ms < tm().thr ? '.' : '-'; pbuf += mk;
      if (!pg) { pg = document.createElement('span'); pg.className = 'g sm'; $('#pm').appendChild(pg); trim($('#pm')); } pg.insertAdjacentHTML('beforeend', `<span class="${mk === '.' ? 'd' : 's'}"></span>`); },
    kl: (m) => { pg = null; txt($('#pt'), rev[m.b || pbuf] || '?'); pbuf = ''; },
  };
  let left = sec; const fmt = () => `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; $('#left').textContent = fmt();
  const done = (tell = true) => { clearInterval(iv); if (tell) Net.send({ t: 'fin' }); G.duo = false; only ? idle() : end(true); };
  const iv = setInterval(() => { if (!alive(t)) return clearInterval(iv); left--; $('#left').textContent = fmt(); if (left > 0 && left <= 5) sfx('tick'); if (left <= 0) done(); }, 1000);
  $('#fin').onclick = () => done();
  Net.h.fin = () => done(false);
}

// ───────── 관리자 화면 ─────────
// 들어가기: 대기 화면 왼쪽 위를 3초 누르기(PC에서는 Ctrl+Shift+A). config.json 의 adminPin 을 적어 두면 번호를 묻는다.
function adminGate() {
  if (!CFG.adminPin) return admin();
  let typed = '';
  show('adminpin', topBar('관리자 화면') + `<div class="body center" style="gap:22px"><div class="h">관리자 번호</div><div class="typed" id="typed">${[...CFG.adminPin].map(() => '<span></span>').join('')}</div>
    <div class="kb num" id="kb" style="width:760px">${[...'0123456789'].map((d) => `<button data-k="${d}">${d}</button>`).join('')}<button class="del" data-k="del">지우기</button></div></div>`);
  $('#kb').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    typed = b.dataset.k === 'del' ? typed.slice(0, -1) : typed + b.dataset.k;
    $$('#typed span').forEach((x, i) => (x.textContent = typed[i] ? '●' : ''));
    if (typed.length === CFG.adminPin.length) { if (typed === CFG.adminPin) admin(); else { sfx('no'); typed = ''; $$('#typed span').forEach((x) => (x.textContent = '')); } }
  };
}
async function admin() {
  const card = (title, body) => `<div class="pane" style="gap:10px"><div class="h">${title}</div>${body}</div>`;
  const t = show('admin', topBar(`관리자 화면 · 콘솔 ${CFG.console}`, '5분 동안 손대지 않으면 닫힘') + `<div class="body" style="gap:14px">
    <div class="row grow" style="align-items:stretch;gap:14px">
      ${card('연결', '<div class="adm" id="aNet"></div>')}
      ${card('전신기', `<div class="row"><div id="aLamp" style="width:74px;height:74px;border-radius:50%;border:3px solid var(--navy);background:#fff;flex:none"></div><div class="adm" id="aKey">전신기를 눌러 봐.<br>누른 횟수 0</div></div><div class="adm" id="aGpio"></div>`)}
      ${card('프린터', '<div class="adm" id="aPrn"></div><div class="row"><button class="btn sm" id="aPrint">시험 인쇄</button><span class="note" id="aPrintR"></span></div>')}
    </div>
    <div class="row grow" style="align-items:stretch;gap:14px">
      ${card('소리', `<div class="row" style="flex-wrap:wrap;gap:8px">${[['m', '모스 소리'], ['k', '두드림'], ['ok', '맞음'], ['no', '다름'], ['arrive', '전보 도착'], ['send', '답이 감'], ['invite', '부름'], ['link', '이어짐'], ['end', '임명']].map(([k, n]) => `<button class="btn sm" data-s="${k}">${n}</button>`).join('')}</div>
        <div class="row"><button class="btn sm" id="vm">작게</button><div class="h" style="min-width:150px;text-align:center">소리 크기 <span id="vn"></span></div><button class="btn sm" id="vp">크게</button></div>`)}
      ${card('화면', `<div class="adm" id="aScr"></div><div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn sm" id="aReload">앱 다시 불러오기</button><button class="btn sm" id="aFlip">화면 뒤집어 보기</button><button class="btn sm" id="aQuit">바탕화면으로 나가기</button><button class="btn sm y" id="aClose">닫기</button></div>`)}
    </div></div>`);
  const net = () => { if (!alive(t)) return; $('#aNet').innerHTML = `콘솔 이름: <b>${CFG.console}</b><br>서버: <b>${Net.ws && Net.ws.readyState === 1 ? '이어짐' : '끊김'}</b>${CFG.hub ? ' (' + CFG.hub + ')' : ''}<br>옆 콘솔: <b>${Net.peer ? '켜져 있음' : '안 보임'}</b>`; };
  net(); Net.onPresence = net; const iv = setInterval(() => (alive(t) ? net() : clearInterval(iv)), 2000);
  let n = 0;
  Input.down = () => { tone('me', true, 620); $('#aLamp').style.background = 'var(--amber)'; };
  Input.up = (d) => { tone('me', false); n++; $('#aLamp').style.background = '#fff'; $('#aKey').innerHTML = `누른 횟수 <b>${n}</b><br>방금 누른 길이 <b>${(d / 1000).toFixed(2)}초</b> (${d < tm().thr ? '점' : '선'})`; };
  $$('[data-s]').forEach((b) => (b.onclick = () => { const k = b.dataset.s; if (k === 'm') { tone('rx', true, 540); setTimeout(() => tone('rx', false), 500); } else if (k === 'k') knock(); else sfx(k); }));
  const vol = () => ($('#vn').textContent = Math.round(VOL * 10)); vol();
  $('#vm').onclick = () => { setVol(VOL - 0.1); vol(); }; $('#vp').onclick = () => { setVol(VOL + 0.1); vol(); };
  $('#aScr').innerHTML = `창 크기 ${window.innerWidth} × ${window.innerHeight}<br>화면 뒤집기: <b>${CFG.rotate ? '180°' : '안 함'}</b> · 화면 전신기 버튼: <b>${CFG.showKeyButton ? '보임' : '숨김'}</b>`;
  $('#aReload').onclick = () => location.reload();
  $('#aFlip').onclick = () => { CFG.rotate = CFG.rotate ? 0 : 180; fit(); };
  $('#aClose').onclick = idle;
  $('#aQuit').onclick = () => { fetch('/kiosk/stop', { method: 'POST' }).catch(() => {}); };   // 다시 켜면 앱이 다시 뜬다
  let st = null; try { st = await (await fetch('/status')).json(); } catch (e) { /* 서버 없이 열었을 때 */ }
  if (!alive(t)) return;
  $('#aGpio').innerHTML = st ? (st.gpio == null ? 'GPIO: 쓰지 않음(스페이스바·화면 버튼)' : `GPIO ${st.gpio}번: <b>${st.gpioOk ? '준비됨' : '열지 못함'}</b>`) : '서버 상태를 읽지 못함';
  $('#aPrn').innerHTML = st ? (st.printer ? `이 콘솔에 연결: <b>${st.printer}</b>${st.escpos ? '' : '<br>python-escpos 가 설치되지 않음'}` : st.printVia ? `옆 콘솔에 맡김: <b>${st.printVia}</b>` : '프린터 설정 없음 — 전보는 화면에 뜸') + `<br>주소: ${st.ips.join(', ') || '-'} · 포트 ${st.port}${st.version ? `<br>앱 판: ${st.version}` : ''}` : '서버 상태를 읽지 못함';
  $('#aPrint').onclick = async () => {
    $('#aPrintR').textContent = '보내는 중';
    const ok = await printTicket({ kind: 'morse', lines: ['토러스 전신국 전보', '시험 인쇄 · 콘솔 ' + CFG.console, new Date().toLocaleString('ko-KR')], units: morseUnits('OK'), foot: ['이 종이가 나오면 프린터는 정상이야.'] });
    let why = ''; if (!ok) { try { why = (await (await fetch('/status')).json()).printError || ''; } catch (e) { /* 무시 */ } }
    if (alive(t)) $('#aPrintR').textContent = ok ? '프린터로 보냄' : '보내지 못함' + (why ? ' — ' + why.slice(0, 90) : '');
  };
}

// ───────── 시작 ─────────
setInterval(() => { if (G.screen !== 'idle' && performance.now() - lastAct > (G.screen.startsWith('admin') ? 300 : G.screen === 'info' ? Math.max(CFG.idleSec, 150) : CFG.idleSec) * 1000) goHome(); }, 1000);
window.addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && e.code === 'KeyA') { e.preventDefault(); adminGate(); } });
(async function boot() {
  try { Object.assign(CFG, await (await fetch('/config')).json()); } catch (e) { /* 파일로 직접 열었을 때 */ }
  const q = new URLSearchParams(location.search);
  if (q.get('console')) CFG.console = q.get('console');
  if (q.get('side')) CFG.printerSide = q.get('side');
  if (q.get('rotate')) CFG.rotate = +q.get('rotate');
  fit();
  if (location.protocol.startsWith('http')) { Net.connect(); connectLocal(); }
  idle();
})();
