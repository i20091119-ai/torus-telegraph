// 암호 규칙: 모스부호(영어·숫자·한글 자모), 탭 코드(5×5, K는 C와 같은 칸), 카이사르 암호

const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', 0: '-----',
  'ㄱ': '.-..', 'ㄴ': '..-.', 'ㄷ': '-...', 'ㄹ': '...-', 'ㅁ': '--', 'ㅂ': '.--', 'ㅅ': '--.', 'ㅇ': '-.-', 'ㅈ': '.--.', 'ㅊ': '-.-.',
  'ㅋ': '-..-', 'ㅌ': '--..', 'ㅍ': '---', 'ㅎ': '.---',
  'ㅏ': '.', 'ㅑ': '..', 'ㅓ': '-', 'ㅕ': '...', 'ㅗ': '.-', 'ㅛ': '-.', 'ㅜ': '....', 'ㅠ': '.-.', 'ㅡ': '-..', 'ㅣ': '..-', 'ㅐ': '--.-', 'ㅔ': '-.--',
};
const MORSE_REV_EN = {}; const MORSE_REV_KO = {};
for (const [k, v] of Object.entries(MORSE)) { if (/[A-Z0-9]/.test(k)) MORSE_REV_EN[v] = k; else MORSE_REV_KO[v] = k; }

const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const SPLIT = { 'ㄲ': 'ㄱㄱ', 'ㄸ': 'ㄷㄷ', 'ㅃ': 'ㅂㅂ', 'ㅆ': 'ㅅㅅ', 'ㅉ': 'ㅈㅈ', 'ㅒ': 'ㅑㅣ', 'ㅖ': 'ㅕㅣ', 'ㅘ': 'ㅗㅏ', 'ㅙ': 'ㅗㅐ', 'ㅚ': 'ㅗㅣ', 'ㅝ': 'ㅜㅓ', 'ㅞ': 'ㅜㅔ', 'ㅟ': 'ㅜㅣ', 'ㅢ': 'ㅡㅣ',
  'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ', 'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ' };

function jamoOf(ch) {
  const c = ch.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return [ch];
  const parts = [CHO[Math.floor(c / 588)], JUNG[Math.floor((c % 588) / 28)], JONG[c % 28]].filter(Boolean);
  return parts.flatMap((p) => (SPLIT[p] ? SPLIT[p].split('') : [p]));
}

// 낱말 → [{ch, code, word}] : ch = 화면에 보일 글자(한글은 자모), word = 몇 번째 글자에 속하는지
function morseUnits(word) {
  const out = [];
  [...word].forEach((ch, wi) => {
    const parts = /[가-힣]/.test(ch) ? jamoOf(ch) : [ch];
    parts.forEach((p) => out.push({ ch: p, code: MORSE[p] || '', word: wi }));
  });
  return out;
}

const TAP_ROWS = ['ABCDE', 'FGHIJ', 'LMNOP', 'QRSTU', 'VWXYZ'];
function tapOf(ch) {
  if (/[0-9]/.test(ch)) return [Number(ch)];            // 숫자는 그 수만큼 한 번에 두드린다
  const c = ch === 'K' ? 'C' : ch;
  for (let r = 0; r < 5; r++) { const i = TAP_ROWS[r].indexOf(c); if (i >= 0) return [r + 1, i + 1]; }
  return [];
}
function tapUnits(word) { return [...word].map((ch, wi) => ({ ch, code: tapOf(ch), word: wi })); }
function tapLetter(r, c) { return (TAP_ROWS[r - 1] || '')[c - 1] || '?'; }

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function caesar(text, k) {
  return [...text].map((ch) => {
    if (/[A-Z]/.test(ch)) return ABC[(ABC.indexOf(ch) + k + 26) % 26];
    if (/[0-9]/.test(ch)) return String((Number(ch) + k + 10) % 10);
    return ch;
  }).join('');
}

// 낱자를 모아 글자로 보여 준다(자유 통신 화면용). 예: ㄱㅏㅂㅏㅇ → 가방
function composeHangul(s) {
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  const a = [...s]; let out = '';
  for (let i = 0; i < a.length; i++) {
    const c = CHO.indexOf(a[i]), v = i + 1 < a.length ? JUNG.indexOf(a[i + 1]) : -1;
    if (c < 0 || v < 0) { out += a[i]; continue; }
    let t = 0;
    if (i + 2 < a.length && JONG.indexOf(a[i + 2]) > 0 && !(i + 3 < a.length && JUNG.includes(a[i + 3]))) t = JONG.indexOf(a[i + 2]);
    out += String.fromCharCode(0xAC00 + (c * 21 + v) * 28 + t); i += t ? 2 : 1;
  }
  return out;
}
