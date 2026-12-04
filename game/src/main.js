// Vowel Vault: restore the stolen vowels. One module holds the whole game:
// state, round flow, rendering and input. Rendering is DOM (not canvas) so the
// letter tiles stay crisp at any window size.
import { WORDS } from './words.js';

const $ = (id) => document.getElementById(id);
const VOWELS = 'AEIOU';
const ROUNDS = 10;

/** mulberry32: a tiny seeded RNG, so ?seed= and the screenshot scenes are reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Is position i of word a vowel slot? Y counts when it is not word-initial and follows a consonant. */
function isVowelAt(word, i) {
  const c = word[i];
  if (VOWELS.includes(c)) return true;
  if (c === 'Y' && i > 0 && !VOWELS.includes(word[i - 1]) && word[i - 1] !== 'Y') return true;
  return false;
}
const slotsOf = (word) => [...word].map((c, i) => (isVowelAt(word, i) ? '' : c));
const vowelCount = (word) => [...word].filter((c, i) => isVowelAt(word, i)).length;

const state = {
  screen: 'title', round: 0, score: 0, streak: 0, bestStreak: 0,
  deck: [], cur: null, filled: [], timeLeft: 0, timeTotal: 0, raf: 0, lastTs: 0,
  results: [], decoy: null, over: false,
};

function pickDeck(rand) {
  const pool = [...WORDS];
  // Later rounds draw longer words: sort a shuffled pool by length, then take a
  // spread so round 1 is gentle and round 10 is a monster.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  pool.sort((a, b) => a.w.length - b.w.length);
  const deck = [];
  for (let r = 0; r < ROUNDS; r++) {
    const idx = Math.min(pool.length - 1, Math.floor((r + rand() * 0.9) * pool.length / ROUNDS));
    deck.push(pool.splice(idx, 1)[0]);
  }
  return deck;
}

function show(name) {
  state.screen = name;
  for (const s of ['title', 'play', 'end']) $('scr-' + s).classList.toggle('on', s === name);
}

function startGame(seed) {
  const rand = rng(seed ?? (Date.now() % 2147483647));
  state.deck = pickDeck(rand);
  state.rand = rand;
  state.round = 0; state.score = 0; state.streak = 0; state.bestStreak = 0;
  state.results = []; state.over = false;
  show('play');
  nextRound();
}

function nextRound() {
  if (state.round >= ROUNDS) return endGame();
  const entry = state.deck[state.round];
  state.cur = entry;
  state.filled = slotsOf(entry.w);
  state.isVault = (state.round + 1) % 3 === 0;
  const vc = vowelCount(entry.w);
  state.timeTotal = Math.max(7, 5 + vc * 2.2 + entry.w.length * 0.5 - state.round * 0.35);
  state.timeLeft = state.timeTotal;
  // The decoy: a consonant that is not in the word, only in the bank on vault rounds.
  state.decoy = null;
  if (state.isVault) {
    const absent = 'BCDFGHJKLMNPQRSTVWXZ'.split('').filter((c) => !entry.w.includes(c));
    state.decoy = absent[Math.floor(state.rand() * absent.length)];
  }
  renderRound('');
  cancelAnimationFrame(state.raf);
  state.lastTs = performance.now();
  state.raf = requestAnimationFrame(tick);
}

function tick(ts) {
  if (state.screen !== 'play' || state.over) return;
  const dt = Math.min(0.1, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  state.timeLeft -= dt;
  if (state.timeLeft <= 0) { state.timeLeft = 0; drawTimer(); return timeOut(); }
  drawTimer();
  state.raf = requestAnimationFrame(tick);
}

function drawTimer() {
  const pct = Math.max(0, state.timeLeft / state.timeTotal * 100);
  $('timerbar').style.width = pct + '%';
  $('timerbar').classList.toggle('low', pct < 30);
  $('hud-time').textContent = Math.ceil(state.timeLeft) + 's';
}

function renderRound(msg) {
  const { w, cat, clue } = state.cur;
  $('hud-round').textContent = `${state.round + 1} / ${ROUNDS}`;
  $('hud-score').textContent = state.score;
  $('hud-streak').textContent = '×' + (1 + Math.min(state.streak, 10) * 0.1).toFixed(1);
  $('clue-cat').textContent = cat.toUpperCase();
  $('clue-txt').textContent = clue;
  $('vault-line').textContent = state.isVault ? '★ VAULT WORD — double points, beware the decoy tile ★' : '';
  const wordEl = $('word');
  wordEl.innerHTML = '';
  let firstOpen = -1;
  state.filled.forEach((c, i) => {
    const t = document.createElement('div');
    const isSlot = isVowelAt(w, i);
    t.className = 'tile' + (isSlot ? (c ? ' slot filled' : ' slot') : '');
    t.textContent = c || '';
    if (isSlot && !c && firstOpen < 0) { firstOpen = i; t.classList.add('active'); }
    wordEl.appendChild(t);
  });
  state.nextSlot = firstOpen;
  const bank = $('bank');
  bank.innerHTML = '';
  const letters = ['A', 'E', 'I', 'O', 'U', 'Y'];
  if (state.decoy) letters.splice(Math.floor(state.rand() * (letters.length + 1)), 0, state.decoy);
  for (const L of letters) {
    const b = document.createElement('button');
    b.className = 'key' + (L === state.decoy ? ' decoy' : '');
    b.textContent = L;
    b.addEventListener('click', () => guess(L));
    bank.appendChild(b);
  }
  $('msg').textContent = msg;
  drawTimer();
  $('status').textContent = `Word ${state.round + 1} of ${ROUNDS}. Category ${cat}. Clue: ${clue}`;
}

function guess(letter) {
  if (state.screen !== 'play' || state.over || state.nextSlot < 0) return;
  const w = state.cur.w;
  const want = w[state.nextSlot];
  if (letter === state.decoy) {
    state.timeLeft = Math.max(0.1, state.timeLeft - 2);
    state.streak = 0;
    return renderRound(`The ${letter} tile was a decoy! −2 seconds.`);
  }
  if (letter === want) {
    state.filled[state.nextSlot] = letter;
    if (state.filled.join('') === w) return solve();
    renderRound('');
  } else {
    state.timeLeft = Math.max(0.1, state.timeLeft - 1);
    state.streak = 0;
    const tiles = $('word').children;
    tiles[state.nextSlot].classList.add('shake');
    $('hud-streak').textContent = '×1.0';
    $('msg').textContent = `Not ${letter} — that costs 1 second.`;
    drawTimer();
  }
}

function solve() {
  const w = state.cur.w;
  state.streak += 1;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
  const mult = 1 + Math.min(state.streak - 1, 10) * 0.1;
  let pts = Math.round((100 + 15 * Math.ceil(state.timeLeft) + 25 * vowelCount(w)) * mult);
  if (state.isVault) pts *= 2;
  state.score += pts;
  state.results.push({ w, ok: true, pts });
  state.round += 1;
  cancelAnimationFrame(state.raf);
  renderRound('');
  $('msg').textContent = `${w}! +${pts} points.`;
  $('hud-score').textContent = state.score;
  setTimeout(() => { if (!state.over) nextRound(); }, 650);
}

function timeOut() {
  state.results.push({ w: state.cur.w, ok: false, pts: 0 });
  state.streak = 0;
  state.round += 1;
  state.over = false;
  $('msg').textContent = `Time! The word was ${state.cur.w}.`;
  state.filled = [...state.cur.w];
  renderRound(`Time! The word was ${state.cur.w}.`);
  setTimeout(() => nextRound(), 1100);
}

function endGame() {
  state.over = true;
  cancelAnimationFrame(state.raf);
  show('end');
  const s = state.score;
  $('end-grade').textContent = s >= 2300 ? 'S' : s >= 1800 ? 'A' : s >= 1300 ? 'B' : s >= 800 ? 'C' : 'D';
  $('end-score').textContent = s;
  $('end-streak').textContent = state.bestStreak;
  $('end-recap').innerHTML = state.results.map((r) =>
    `<div class="${r.ok ? '' : 'missed'}"><b>${r.w}</b> ${r.ok ? '+' + r.pts : 'missed'}</div>`).join('');
  try {
    const best = Math.max(s, Number(localStorage.getItem('vowel-vault.best') || 0));
    localStorage.setItem('vowel-vault.best', String(best));
  } catch { /* storage may be unavailable; the game plays on regardless */ }
}

// ---- screenshot scenes: ?shot=start|play|end&seed=N renders a fixed frame ----
function shotScene(kind, seed) {
  const rand = rng(seed);
  if (kind === 'start') { show('play'); show('title'); return; }
  state.deck = pickDeck(rand);
  state.rand = rand;
  if (kind === 'play') {
    state.round = 3; state.score = 640; state.streak = 3; state.bestStreak = 3;
    state.cur = { w: 'ELEPHANT', cat: 'Animals', clue: 'The largest land animal alive' };
    state.isVault = true;
    state.decoy = 'Q';
    state.filled = slotsOf('ELEPHANT');
    state.filled[0] = 'E';
    state.timeTotal = 14; state.timeLeft = 8.6;
    show('play');
    renderRound('E is back where it belongs. Two vowels to go…');
    state.timeLeft = 8.6; drawTimer();
    $('hud-time').textContent = '9s';
    return;
  }
  // end
  state.results = [
    { w: 'APPLE', ok: true, pts: 260 }, { w: 'BRIDGE', ok: true, pts: 305 },
    { w: 'VOLCANO', ok: true, pts: 430 }, { w: 'ELEPHANT', ok: true, pts: 512 },
    { w: 'SKELETON', ok: false, pts: 0 }, { w: 'UMBRELLA', ok: true, pts: 388 },
    { w: 'GALAXY', ok: true, pts: 296 }, { w: 'CHOCOLATE', ok: true, pts: 470 },
    { w: 'TELESCOPE', ok: true, pts: 402 }, { w: 'MIDNIGHT', ok: true, pts: 341 },
  ];
  state.score = state.results.reduce((a, r) => a + r.pts, 0);
  state.bestStreak = 5;
  endGame();
}

function boot() {
  try {
    const best = Number(localStorage.getItem('vowel-vault.best') || 0);
    if (best > 0) $('best-line').textContent = `Your best vault raid so far: ${best} points.`;
  } catch { /* ignore */ }
  $('btn-start').addEventListener('click', () => startGame());
  $('btn-again').addEventListener('click', () => startGame());
  document.addEventListener('keydown', (e) => {
    const L = e.key.toUpperCase();
    if (state.screen === 'title' && (L === 'ENTER' || L === ' ')) startGame();
    else if (state.screen === 'play' && 'AEIOUY'.includes(L)) guess(L);
    else if (state.screen === 'end' && L === 'ENTER') startGame();
  });
  const q = new URLSearchParams(location.search);
  if (q.has('shot')) shotScene(q.get('shot'), Number(q.get('seed') || 1));
}

boot();
