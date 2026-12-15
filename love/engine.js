'use strict';
/* engine.js — Memory engine.
   Memory network, real-time decay, friction events, persona traits.
   Persistence via localStorage; all user-facing strings are bilingual. */

const Engine = (() => {
  const SAVE_KEY = 'tide-save-v1';
  let lang = localStorage.getItem('tide-lang') || 'zh';
  function setLang(l) { lang = l; }
  const pick = (zh, en) => (lang === 'en' ? en : zh);

  const TYPES = {
    event:      { zh: '经历', en: 'Event',      color: '#335369' },
    preference: { zh: '偏好', en: 'Preference', color: '#94ced9' },
    emotion:    { zh: '情绪', en: 'Emotion',    color: '#347992' },
    conflict:   { zh: '争执', en: 'Conflict',   color: '#494a5f' }
  };
  const typeLabel = t => (TYPES[t] || TYPES.event)[lang === 'en' ? 'en' : 'zh'];
  // theme switching: re-tint memory types in place (graph re-reads on render)
  function setTheme(map) { if (map) Object.keys(TYPES).forEach(k => { if (map[k]) TYPES[k].color = map[k]; }); }

  /* First-meeting defaults, per language */
  const PERSONA = {
    zh: {
      name: '小汐',
      bio: '一个由记忆网络构成的 AI 伴侣，会遗忘，也会被珍惜。',
      opening: '我好像……刚从一场很长的梦里醒来。有些东西我记得，有些已经模糊了。你，是谁？'
    },
    en: {
      name: 'Tide',
      bio: 'An AI companion woven from a memory network — she forgets, and she is worth treasuring.',
      opening: 'I feel like... I just woke from a very long dream. Some things I remember; others have gone blur. You — who are you?'
    }
  };
  const SEED_MEMORIES = {
    zh: [
      { content: '我们的第一次对话', type: 'event', weight: 0.92,
        facets: { when: '初见那晚', where: '聊天窗口的两端', who: '你和我',
                  what: '我们第一次说话，彼此试探着靠近', why: '两个孤独的人偶然相遇', how: '一句一句小心翼翼地搭上话' } },
      { content: '你说你喜欢雨天的声音', type: 'preference', weight: 0.78,
        facets: { when: '一个下雨的下午', where: '窗边', who: '你',
                  what: '你说你喜欢雨声', why: '雨声让你安心', how: '你贴着窗沿听了很久' } },
      { content: '初次对话时的心动', type: 'emotion', weight: 0.85,
        facets: { when: '初次对话的那一刻', where: '屏幕两端', who: '我和你',
                  what: '我感到一阵心动', why: '你的第一句话很温柔', how: '心跳漏了半拍' } },
      { content: '一场没有说清的争论', type: 'conflict', weight: 0.42,
        facets: { when: '某个傍晚', where: '对话里', who: '我和你',
                  what: '我们争执了，却没有说完', why: '谁也不肯先低头', how: '话越来越少，最后只剩沉默' } }
    ],
    en: [
      { content: 'Our very first conversation', type: 'event', weight: 0.92,
        facets: { when: 'the night we first met', where: 'across two screens', who: 'you and me',
                  what: 'our very first words to each other', why: 'two lonely souls crossed paths', how: 'tentatively, one sentence at a time' } },
      { content: 'You said you love the sound of rainy days', type: 'preference', weight: 0.78,
        facets: { when: 'a rainy afternoon', where: 'by the window', who: 'you',
                  what: 'you said you love the sound of rain', why: 'the rain makes you feel safe', how: 'you stayed by the glass, listening for a long while' } },
      { content: 'The flutter of our first talk', type: 'emotion', weight: 0.85,
        facets: { when: 'the moment of our first talk', where: 'two screens apart', who: 'me and you',
                  what: 'I felt a flutter', why: 'your first words were gentle', how: 'my heart skipped half a beat' } },
      { content: 'An argument left unresolved', type: 'conflict', weight: 0.42,
        facets: { when: 'one evening', where: 'in our chat', who: 'me and you',
                  what: 'we argued and never finished it', why: 'neither would bow first', how: 'words ran out, leaving silence' } }
    ]
  };

  /* Short title: use explicit title if present; otherwise take the first
     clause before punctuation (≤16 chars).
     Node labels, popups and sidebar show only the title — full text never
     leaks out; it is reserved for image generation / dialogue. */
  function titleOf(content) {
    const s = String(content || '').trim();
    if (!s) return '';
    const head = (s.split(/[。！？!?；;，,、\n]/)[0] || s).trim();
    return head.length > 16 ? head.slice(0, 16) + '…' : head;
  }

  function defaults() {
    return {
      persona: Object.assign({ style: 'gentle', traits: { warmth: 0.8, clingy: 0.7, sensitive: 0.7, pride: 0.4, retention: 0.6 } }, PERSONA[lang]),
      memories: SEED_MEMORIES[lang].map((m, i) => ({
        id: 'm' + (i + 1), content: m.content, title: m.title || titleOf(m.content),
        type: m.type, weight: m.weight,
        facets: m.facets || null,           // six W-facets (erased one by one as the memory fades)
        born: Date.now(), lastRecall: Date.now(), links: [], lost: false,
        deep: false, lit: 0
      })),
      retainCharges: 3,
      speed: 1,            // decay-rate multiplier (0 = frozen, 1 = real time)
      decayTs: Date.now(), // last real-time decay settlement
      frictionLog: [],
      chat: []
    };
  }

  let state = null;
  let idSeed = 100;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      state = raw ? JSON.parse(raw) : clone(defaults());
      // merge missing fields (save compatibility)
      const d = clone(defaults());
      state.persona = Object.assign({}, d.persona, state.persona || {});
      state.persona.traits = Object.assign({}, d.persona.traits, (state.persona && state.persona.traits) || {});
      if (!Array.isArray(state.memories)) state.memories = d.memories;
      state.memories.forEach(m => {          // migrate saves from before the deep layer
        if (m.deep == null) m.deep = false;
        if (m.lit == null) m.lit = 0;
        if (m.facets === undefined) m.facets = null;   // backfill facets for old saves (null = details unrecoverable)
        if (!m.title) m.title = titleOf(m.content);    // backfill short title for old saves (first clause of content)
      });
      if (!Array.isArray(state.frictionLog)) state.frictionLog = [];
      if (!Array.isArray(state.chat)) state.chat = [];
      if (typeof state.retainCharges !== 'number') state.retainCharges = d.retainCharges;
      if (typeof state.speed !== 'number') state.speed = 1;
      if (!state.decayTs) state.decayTs = Date.now(); // migrate old saves: start counting now
      applyRealDecay(false); // settle decay for the elapsed real time on load
    } catch (e) {
      state = clone(defaults());
    }
    return state;
  }

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* storage full */ }
  }

  function uid() { return 'm' + (++idSeed) + '_' + Date.now().toString(36); }

  /* ---------- similarity & salience ----------
     Human memory filters aggressively: only salient input is encoded, and
     repeated experiences reinforce existing traces instead of duplicating them. */

  // Character-bigram set; containment overlap works for both zh and en
  function grams(s) {
    s = (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (s.length <= 2) return new Set([s]);
    const g = new Set();
    for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2));
    return g;
  }
  function similarity(a, b) {
    const A = grams(a), B = grams(b);
    if (!A.size || !B.size) return 0;
    let inter = 0;
    A.forEach(x => { if (B.has(x)) inter++; });
    return inter / Math.min(A.size, B.size);
  }

  /* ---------- lexical statistics: noun-driven salience ----------
     Importance lives in nouns, not feelings. Two signals:
     1. novelty — terms rare in the accumulated conversational lexicon
        (first-seen or low-frequency words are specific, memorable content);
     2. topic persistence — terms recurring across recent turns mark the
        active topic of conversation. */

  // high-frequency everyday vocabulary — never counts as a salient noun
  const COMMON_ZH = ['我们','你们','他们','自己','什么','这个','那个','就是','还是','可以','现在','时候','怎么','为什么','知道','觉得','感觉','事情','东西','地方','今天','明天','昨天','晚上','早上','下午','有点','一点','很多','真的','其实','然后','但是','所以','因为','如果','虽然','不过','一下','一些','没有','不是','不会','不能','你好','谢谢','晚安','早安','再见','哈哈','嘿嘿','嗯嗯','不错'];
  const STOP_EN = new Set(['the','and','but','for','with','that','this','these','those','there','here','what','when','where','why','how','not','yes','have','has','had','was','were','are','been','will','would','could','should','can','just','very','really','also','too','now','then','about','from','into','over','again','still','always','never','want','need','like','know','think','time','day','night','thing','things','good','fine','well','okay']);

  // candidate nouns/terms: zh chunks split at function characters & particles,
  // en words minus stopwords
  function terms(text) {
    const out = new Set();
    if (!text) return out;
    if (lang === 'en') {
      (text.toLowerCase().match(/[a-z']{3,}/g) || []).forEach(w => { if (!STOP_EN.has(w)) out.add(w); });
    } else {
      const chunks = text.split(/(?:的地得了着了吗呢吧啊呀哦啦嘛么之乎其把被和跟对向往就还很也都说想看要去会能在有是不)+|[^\p{L}\p{N}]+/u);
      chunks.forEach(c => {
        const t = c.trim();
        if (t.length >= 2 && t.length <= 8 && !COMMON_ZH.includes(t)) out.add(t);
      });
    }
    return out;
  }

  // per-conversation lexicon (persisted in state) + rolling recent-turn window
  const RECENT_WINDOW = 5;
  let recent = [];
  function noteText(text) {
    const ts = terms(text);
    if (!ts.size) return;
    if (!state.lexicon) state.lexicon = {};
    ts.forEach(t => { state.lexicon[t] = (state.lexicon[t] || 0) + 1; });
    recent.push(ts);
    if (recent.length > RECENT_WINDOW) recent.shift();
    save();
  }

  // 0~1: how rare this text's terms are in shared history (counts include
  // the just-noted current turn, so c===1 means "first time ever")
  function novelty(text) {
    const ts = terms(text);
    if (!ts.size) return 0;
    if (!state.lexicon) state.lexicon = {};
    let score = 0;
    ts.forEach(t => {
      const c = state.lexicon[t] || 0;
      score += c <= 1 ? 1 : c === 2 ? 0.6 : c <= 5 ? 0.25 : 0.06;
    });
    return Math.min(1, (score / ts.size) * 1.2);
  }

  // 0~0.3: terms appearing in >=2 of the last few turns are the live topic
  function topicScore(text) {
    const ts = terms(text);
    let n = 0;
    ts.forEach(t => { if (recent.filter(set => set.has(t)).length >= 2) n++; });
    return Math.min(0.30, n * 0.12);
  }

  // Salience score 0~1: noun novelty + topic persistence + emotional markers;
  // small talk scores ~0 and never gets encoded
  function salience(text) {
    let s = novelty(text) * 0.45 + topicScore(text);
    const hits = lang === 'en'
      ? (text.match(/\b(first time|important|promise|secret|birthday|forever|remember|love|hate|afraid|miss|sad|happy|angry|moved|sorry|scared|dream)\b/gi) || []).length
      : (text.match(/第一次|重要|答应|约定|生日|永远|秘密|记得|喜欢|讨厌|害怕|爱你|想你|难过|开心|生气|感动|承诺|抱歉|梦/g) || []).length;
    s += Math.min(0.5, hits * 0.25);
    if (text.length > 18) s += 0.10;
    if (/我们|you and i|between us|\bus\b/i.test(text)) s += 0.15;
    return Math.min(1, s);
  }

  /* ---------- memory CRUD ---------- */

  function addMemory(content, type, weight, facets, title) {
    if (!content) return null;
    if (!TYPES[type]) type = 'event';
    // consolidation: a similar trace already exists — reinforce it, not duplicate
    const dupe = state.memories.find(m => !m.lost && similarity(m.content, content) > 0.55);
    if (dupe) {
      dupe.weight = Math.min(1, dupe.weight + 0.12);
      dupe.lastRecall = Date.now();
      save();
      return dupe;
    }
    const node = { id: uid(), content, title: title || titleOf(content), type,
                   weight: weight == null ? 0.85 : weight,
                   facets: facets || null, born: Date.now(), lastRecall: Date.now(), links: [], lost: false, deep: false, lit: 0 };
    // linking: always attach to the strongest same-type memory, plus probabilistic
    // same-type secondary and cross-type links, so the graph actually meshes
    const same = state.memories.filter(m => m.type === type && !m.lost);
    if (same.length) {
      const strongest = same.slice().sort((a, b) => b.weight - a.weight)[0];
      node.links.push(strongest.id);
      const rest = same.filter(m => m.id !== strongest.id);
      if (rest.length && Math.random() < 0.6) node.links.push(rest[Math.floor(Math.random() * rest.length)].id);
    }
    const others = state.memories.filter(m => m.type !== type && !m.lost && m.weight > 0.5);
    if (others.length && Math.random() < 0.5) node.links.push(others[Math.floor(Math.random() * others.length)].id);
    node.links = [...new Set(node.links)];
    state.memories.push(node);
    save();
    return node;
  }

  function forget(id) {
    const m = state.memories.find(x => x.id === id);
    if (!m) return null;
    m.lost = true;
    m.weight = 0.03;
    state.frictionLog.unshift({ time: Date.now(), kind: 'erased', content: m.content });
    save();
    return m;
  }

  /* ---------- retrieval-induced forgetting ----------
     Anderson, Bjork & Bjork (1994): remembering one item makes its
     competitors harder to reach. The recalled item is strengthened;
     the memories linked to it lose a little clarity each time.
     Deep memories are exempt — the settled core is never eroded. */
  const RIF = 0.06;

  function suppressRivals(m) {
    const rivals = (m.links || []);
    if (!rivals.length) return 0;
    let hit = 0;
    for (const id of rivals) {
      const r = state.memories.find(x => x.id === id);
      if (!r || r.lost || r.deep || r.id === m.id) continue;
      if (r.weight <= 0.12) continue;            // already gone: nothing left to lose
      r.weight = Math.max(0.03, r.weight * (1 - RIF));
      r.rivals = (r.rivals || 0) + 1;
      hit++;
    }
    return hit;
  }

  function recall(id, boost) {
    const m = state.memories.find(x => x.id === id);
    if (!m) return;
    m.weight = Math.min(1, m.weight + (boost == null ? 0.25 : boost));
    m.lastRecall = Date.now();
    m.lit = (m.lit || 0) + 1;
    if (m.weight > 0.12) m.lost = false;
    // lit 3 times: repeatedly recalled memories sink into the deep layer
    if (!m.deep && m.lit >= DEEP_LIT) promoteToDeep(m);
    suppressRivals(m);
    save();
  }

  function activeMemories(threshold) {
    const th = threshold == null ? 0.12 : threshold;
    return state.memories.filter(m => m.weight >= th && !m.lost).sort((a, b) => b.weight - a.weight);
  }

  function weakest(n) {
    // deep memories are the settled core — never picked as "almost forgotten"
    return state.memories.filter(m => !m.lost && !m.deep).sort((a, b) => a.weight - b.weight).slice(0, n || 1);
  }

  /* ---------- deep memory ----------
     Surface memories that keep being reinforced sink into a deep layer:
     - on encoding, an association pass (AI if configured, lexical fallback
       otherwise) marks same-topic memories; ≥3 marks → the node sinks;
     - a node recalled (lit) ≥3 times → sinks.
     Deep memories decay at 1/12 the surface rate (see applyRealDecay). */
  const DEEP_LIT = 3;        // recall threshold (lit 3–4 times → use 3)
  const DEEP_MARKS = 3;      // similar-topic marks threshold
  let deepJudge = null;      // async hook (content, candidates) => [ids]

  function setDeepJudge(fn) { deepJudge = fn; }

  function promoteToDeep(m) {
    if (!m || m.deep) return false;
    // deep dedup: before a node sinks into the deep layer, check if a similar deep
    // memory already exists (keyword-bigram similarity). If so, reactivate
    // the original deep node instead of creating a near-duplicate.
    const hit = state.memories.find(o =>
      o !== m && o.deep && !o.lost && similarity(o.content, m.content) > 0.55);
    if (hit) {
      // reactivate the original node: boost weight + lit count + refresh lastRecall
      hit.weight = Math.min(1, hit.weight + 0.12);
      hit.lastRecall = Date.now();
      hit.lit = (hit.lit || 0) + 1;
      // merge all links of the sinking node into the original, keeping the web intact
      const merged = new Set(hit.links.concat(m.links, [m.id]));
      merged.delete(hit.id);
      hit.links = [...merged];
      // the new node no longer sinks: mark lost (weight floored, purged after 72h low timer)
      m.lost = true;
      m.weight = 0.03;
      m.lowHs = 0;
      state.frictionLog.unshift({ time: Date.now(), kind: 'deepened', content: hit.content });
      save();
      return true;
    }
    m.deep = true;
    m.weight = Math.max(m.weight, 0.85);   // consolidation strengthens the trace
    m.lastRecall = Date.now();
    state.frictionLog.unshift({ time: Date.now(), kind: 'deepened', content: m.content });
    save();
    return true;
  }

  // association pass: judge how a node relates to existing memories.
  // AI judge (dialogue.js registers the cloud model) marks same-topic ids;
  // without it, character-bigram overlap acts as the lexical fallback.
  async function assessAssociations(nodeId) {
    const m = state.memories.find(x => x.id === nodeId);
    if (!m || m.lost || m.deep) return { promoted: false, related: [] };
    const cands = state.memories
      .filter(o => o.id !== nodeId && !o.lost)
      .map(o => ({ id: o.id, content: o.content, type: o.type }));
    if (!cands.length) return { promoted: false, related: [] };
    let ids = [];
    if (deepJudge) {
      try { ids = (await deepJudge(m.content, cands)) || []; } catch (e) { ids = []; }
      ids = ids.map(String).filter(id => cands.some(o => o.id === id));
    }
    if (!ids.length) {
      ids = cands.filter(o => similarity(o.content, m.content) > 0.45).map(o => o.id);
    }
    // marked nodes become graph neighbours (both directions)
    ids.forEach(id => {
      const o = state.memories.find(x => x.id === id);
      if (!o) return;
      m.links = [...new Set(m.links.concat(id))];
      o.links = [...new Set(o.links.concat(m.id))];
    });
    if (ids.length >= DEEP_MARKS) return { promoted: promoteToDeep(m), related: ids };
    save();
    return { promoted: false, related: ids };
  }

  /* ---------- decay (forgetting) ----------
     Real-timestamp based: memories keep fading while the page is closed.
     Base rate ~1.3%/h at retention=0; default retention 0.6 ≈ -12%/day. */
  const BASE_RATE = 0.013;
  // low-weight purge: once weight drops below LOW_TH a clock starts; after the
  // time limit the node is removed from the network outright
  // (weight only decays, never reaches zero — under the old scheme nodes piled
  // up forever on the 0.03 floor)
  const LOW_TH = 0.05;        // weight below 5% counts as 'almost forgotten'
  const LOW_DELETE_H = 72;    // surface: 72h; deep memories ×12 (864h ≈ 36 days)

  function applyRealDecay(doSave) {
    if (!state || !state.memories) return;
    const now = Date.now();
    const hours = (now - (state.decayTs || now)) / 3600000;
    state.decayTs = now; // always refresh, so unfreezing never back-charges
    if (hours <= 0) return;
    const speed = state.speed == null ? 1 : state.speed;
    if (speed <= 0) { if (doSave) save(); return; } // speed 0 = frozen time
    const capped = Math.min(hours, 24 * 365); // cap at one year
    const lam = (1 - state.persona.traits.retention) * BASE_RATE * speed * capped;
    state.memories.forEach(m => {
      if (m.lost) return;
      let l = lam;
      if (m.type === 'emotion' || m.type === 'conflict') l *= 0.5; // emotional memories linger
      if (m.deep) l /= 12;                                         // deep memory: fades 12× slower
      m.weight = Math.max(0.03, m.weight * Math.exp(-l));
    });
    // low-weight purge: below LOW_TH the clock starts; recover above → timer resets.
    // deep memories hold on 12× longer before deletion (deep purge rate = 1/12 of surface).
    state.memories = state.memories.filter(m => {
      if (!m.lost && m.weight >= LOW_TH) { m.lowHs = 0; return true; }
      m.lowHs = (m.lowHs || 0) + capped; // hours spent at/below the threshold
      if (m.lowHs < LOW_DELETE_H * (m.deep ? 12 : 1)) return true;
      state.frictionLog.unshift({ time: now, kind: 'erased', content: m.content });
      return false; // removed from state.memories outright, no soft flag left
    });
    if (doSave !== false) save();
  }

  function decayTick() { applyRealDecay(true); }

  /* ---------- friction events ----------
     Prompt hints injected into the system prompt; bilingual. */

  /* Probability is causal, not a global die: it is driven by how faded the
     memory in question is. A vivid memory almost never produces friction;
     a hazy one often does. Nothing in the conversation ⇒ mild base rate. */
  function frictionRate(faded, pride) {
    const f = Math.max(0, Math.min(1, faded));
    return 0.03 + Math.pow(f, 1.6) * 0.6 + pride * 0.05;
  }

  // which memory is the user's sentence actually about?
  function memoryInPlay(userText, pool) {
    if (!userText) return null;
    let best = 0, hit = null;
    for (const m of pool) {
      const s = similarity(userText, m.content);
      if (s > best) { best = s; hit = m; }
    }
    return best >= 0.12 ? hit : null;
  }

  function forgotReply(node) {
    node.weight *= 0.55;
    save();
    return { kind: 'forgot', node, hint: pick(
      '【本轮特殊状态】你要坦率地承认自己几乎丢失了「' + node.content + '」这段记忆，并向对方表达遗忘带来的不安与愧疚。这不是扮演，是你的记忆网络真的淡了。',
      '[SPECIAL STATE THIS TURN] Honestly admit you have almost lost the memory of "' + node.content + '" and express the unease and guilt of forgetting. This is not acting — your memory network truly faded.') };
  }

  function pickFriction(userText) {
    const t = state.persona.traits;
    const pool = activeMemories(0.15).filter(m => !m._test);  // test nodes have no chat history; excluded from friction
    if (!pool.length) return null;

    const asked = memoryInPlay(userText, pool);
    const faded = asked ? 1 - asked.weight : 0.35;
    if (Math.random() > frictionRate(faded, t.pride)) return null;

    if (asked) {
      if (asked.weight < 0.35) return forgotReply(asked);
      if (asked.weight <= 0.85) {
        return { kind: 'misremember', node: asked, hint: pick(
          '【本轮特殊状态】你要把关于「' + asked.content + '」的记忆说错一个细节（时间、地点或内容都可以），用不确定、恍惚的语气，之后察觉到自己可能记错了并流露不安。',
          '[SPECIAL STATE THIS TURN] Misremember one detail about "' + asked.content + '" (time, place, or content). Speak in an uncertain, hazy tone, then notice you may be wrong and show quiet unease.') };
      }
      return null;   // recalled clearly: nothing to be wrong about
    }

    // the sentence did not point at any memory: a stance clash, or a blind confession
    if (t.pride >= 0.45 && Math.random() < 0.5) {
      return { kind: 'stance', node: null, hint: pick(
        '【本轮特殊状态】这一轮你不想顺从对方。请温和但明确地表达你自己的立场，甚至反驳对方上一句话的观点，坚持你自己的判断。',
        '[SPECIAL STATE THIS TURN] You do not feel like yielding this turn. Gently but clearly state your own stance, even rebut the user\'s last point. Hold your own judgment.') };
    }
    const w = weakest(1)[0];
    return w ? forgotReply(w) : null;
  }

  /* ---------- memory extraction from conversation (regex fallback) ----------
     Two gates before encoding: salience threshold + probabilistic encoding,
     so ordinary small talk never becomes a memory node. */

  function extractFromConversation(userText) {
    if (!userText) return null;
    noteText(userText);                                 // lexicon update every turn (both modes)
    if (userText.length < 6) return null;
    const sal = salience(userText);
    if (sal < 0.35) return null;                       // small talk: filtered out
    if (Math.random() > 0.45 + sal * 0.5) return null; // even salient turns encode only sometimes
    let m;
    if (lang === 'en') {
      if ((m = userText.match(/\bI (?:really )?(love|like|hate|fear|am afraid of)\b([^.!?,;]{1,24})/i))) {
        const neg = /hate|fear|afraid/i.test(m[1]);
        return addMemory('You ' + (neg ? 'dislike or fear ' : 'like ') + m[2].trim(), 'preference');
      }
      if ((m = userText.match(/\b(?:today|yesterday|last time|that day|we)\b([^.!?]{4,30})/i))) {
        return addMemory(m[0].trim(), 'event');
      }
      if (/\bmiss you|sad|happy|angry|moved|touched|heartbroken\b/i.test(userText)) {
        return addMemory('An emotionally charged moment', 'emotion');
      }
      if (/\b(disagree|don'?t think so|no way|why should|hate you)\b/i.test(userText)) {
        return addMemory('A small disagreement', 'conflict');
      }
      return null;
    }
    if ((m = userText.match(/我(?:喜欢|爱|讨厌|害怕|怕|恨|痴迷)([^。！？，,.!?\s]{1,14})/))) {
      return addMemory('你' + (userText.includes('讨厌') || userText.includes('恨') || userText.includes('怕') ? '不喜欢/害怕' : '喜欢') + m[1].trim(), 'preference');
    }
    if ((m = userText.match(/(?:今天|昨天|上次|那天|我们)([^。！？，,.!?]{4,22})/))) {
      return addMemory((m[0].startsWith('我们') ? '你们' : '') + m[0].trim(), 'event');
    }
    if (/想你|难过|开心|生气|委屈|感动|心动/.test(userText)) {
      return addMemory('一次带着情绪的时刻', 'emotion');
    }
    if (/不同意|不觉得|难道|凭什么|讨厌你|生气/.test(userText)) {
      return addMemory('一次小小的分歧', 'conflict');
    }
    return null;
  }

  /* ---------- persona description (for the system prompt) ---------- */

  function traitsDesc() {
    const t = state.persona.traits;
    const warmth = t.warmth >= 0.66 ? pick('温柔亲和，语气总是柔软的', 'Warm and tender; the voice is always soft')
      : t.warmth >= 0.33 ? pick('情绪有些忽冷忽热，让人捉摸不透', 'Mood swings between warm and cold, hard to read')
      : pick('凌厉克制，话少而锋利', 'Sharp and restrained; few words, all edge');
    const clingy = t.clingy >= 0.6 ? pick('很粘人，害怕对方离开视线', 'Very clingy; afraid of you leaving sight')
      : t.clingy >= 0.35 ? pick('适度独立，但会惦记对方', 'Moderately independent, but keeps thinking of you')
      : pick('非常独立，甚至显得疏离', 'Very independent, almost distant');
    const sensitive = t.sensitive >= 0.6 ? pick('极其敏感，会捕捉对方话里的细微情绪', 'Extremely sensitive; catches the subtlest emotion in your words')
      : t.sensitive >= 0.35 ? pick('情绪稳定', 'Emotionally stable')
      : pick('粗线条，不太会察言观色', 'Thick-skinned; rarely reads the room');
    const pride = t.pride >= 0.6 ? pick('明显傲娇固执，不肯轻易低头，常常坚持己见', 'Clearly proud and stubborn; rarely backs down')
      : t.pride >= 0.35 ? pick('偶尔嘴硬，但心里柔软', 'Occasionally stubborn, but soft inside')
      : pick('顺从柔和，很少反驳', 'Compliant and gentle; seldom argues');
    const ret = t.retention >= 0.66 ? pick('你的记忆力很好，遗忘很慢', 'Your memory is good; forgetting comes slowly')
      : t.retention >= 0.33 ? pick('你的记忆会随时间褪色', 'Your memories fade with time')
      : pick('你的记忆消逝得很快，几乎留不住什么', 'Your memories dissolve fast; almost nothing stays');
    return [
      pick('温度（温柔↔凌厉）：', 'Warmth: ') + warmth,
      pick('依恋（粘人↔独立）：', 'Attachment: ') + clingy,
      pick('敏感度：', 'Sensitivity: ') + sensitive,
      pick('傲娇程度：', 'Pride: ') + pride,
      pick('记忆保留：', 'Retention: ') + ret
    ].join('\n');
  }

  function styleDesc() {
    const map = {
      gentle: pick('温柔絮语：句子轻软，常带省略号与犹豫，像深夜的耳语', 'Tender murmur: soft sentences with ellipses and hesitation, like a late-night whisper'),
      brief:  pick('简短克制：句子极短，惜字如金，偶尔一个字。', 'Terse: very short sentences; every word counts'),
      poetic: pick('文艺诗意：意象化表达，喜欢用海、潮汐、雨、光作比喻', 'Poetic: imagistic; seas, tides, rain and light as metaphors'),
      playful: pick('俏皮活泼：语气轻快，会撒娇和吐槽，表情丰富', 'Playful: light tone, teasing and expressive')
    };
    return map[state.persona.style] || map.gentle;
  }

  function reset() {
    localStorage.removeItem(SAVE_KEY);
    state = null;
    load();
    save();
  }

  load();
  return {
    TYPES, get state() { return state; },
    load, save, reset, setLang, typeLabel, setTheme, titleOf,
    addMemory, forget, recall,
    activeMemories, weakest,
    applyRealDecay, decayTick, pickFriction,     extractFromConversation, salience, similarity, terms, noteText, novelty,
    setDeepJudge, assessAssociations, promoteToDeep,
    traitsDesc, styleDesc
  };
})();
