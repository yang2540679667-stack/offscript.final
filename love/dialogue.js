'use strict';
/* dialogue.js — Conversation layer.
   Cloud API (OpenAI-compatible) + offline script fallback + friction injection.
   All prompts and user-facing strings are bilingual (zh/en). */

const Dialogue = (() => {
  const API_KEY_NAME = 'tide-api-v1';
  let api = { endpoint: 'https://api.deepseek.com/v1/chat/completions', key: '', model: 'deepseek-chat', temperature: 0.9 };
  let lang = localStorage.getItem('tide-lang') || 'zh';

  function setLang(l) { lang = l; }

  function loadApi() {
    try { api = Object.assign(api, JSON.parse(localStorage.getItem(API_KEY_NAME) || '{}')); } catch (e) {}
    return api;
  }
  function saveApi() { localStorage.setItem(API_KEY_NAME, JSON.stringify(api)); }

  /* ---------- system prompt: inject persona + memory network ---------- */

  /* ---------- clarity degradation ----------
     Memory clarity directly determines how much information the AI receives —
     haziness isn't faked by "asking the model to pretend"; the source text is
     truncated by clarity: low-clarity memories only survive as fragments
     (the tail weathers first). The model never sees the missing details, so
     noise and vagueness emerge naturally in the replies.
     Tiers: w≥0.8 full text, may recall naturally | 0.4~0.8 full text + hazy delivery | <0.4 fragments only */
  function clarityNote(m) {
    const en = lang === 'en';
    if (m.weight >= 0.8) return en ? 'vivid - you may recall it naturally'
                                   : '清晰，可自然提起';
    if (m.weight >= 0.4) return en ? 'hazy - mention uncertainly, details may be wrong'
                                   : '模糊——提起时要不确定，细节可能有偏差';
    return en ? 'a surviving fragment - mention only this much, hazily; never invent the missing parts'
              : '只剩碎片——只能含糊提到这些，不要补全缺失的部分';
  }

  function memoryLines(mems) {
    const en = lang === 'en';
    return mems.map(m => {
      const pct = Math.round(m.weight * 100);
      const tag = Engine.typeLabel(m.type);
      // Tail weathering: the lower the clarity, the shorter the surviving text (w=0.4→~65%, w=0.12→~37%)
      const text = m.weight >= 0.4 ? m.content
        : m.content.slice(0, Math.max(2, Math.round(m.content.length * (0.25 + m.weight)))) + '……';
      return en
        ? '- "' + text + '" (' + tag + ' / clarity ' + pct + '% / ' + clarityNote(m) + ')'
        : '- 「' + text + '」（' + tag + ' / 清晰度 ' + pct + '% / ' + clarityNote(m) + '）';
    }).join('\n') || (lang === 'en'
      ? '- (Blank — you barely remember anything)'
      : '- （一片空白，你几乎什么都不记得了）');
  }

  function buildSystem(friction) {
    const p = Engine.state.persona;
    // Test nodes have no chat history behind them, so the AI must not cite them as shared experiences;
    // and their clarity runs high — left in, they would crowd real memories out of the top 12
    const mems = Engine.activeMemories(0.12).filter(m => !m._test).slice(0, 12);
    const memLines = memoryLines(mems);

    if (lang === 'en') {
      return 'You are "' + p.name + '", an AI companion held together by a memory network. Your relationship exists through memories.\n\n' +
        '[PERSONA]\n' + Engine.traitsDesc() + '\n\n' +
        '[SPEAKING STYLE]\n' + Engine.styleDesc() + '\n\n' +
        '[SETUP] ' + (p.bio || '') + '\n\n' +
        '[CURRENT MEMORIES] (each line shows how much of it you still have)\n' + memLines + '\n\n' +
        '[MEMORY RULES]\n' +
        '- Clarity 80%+: recall naturally and confidently\n' +
        '- Clarity 40~80%: the impression is hazy — speak uncertainly, wrong details are allowed\n' +
        '- Clarity below 40%: only a fragment survives (shown above) — mention just that fragment, never fill in the missing details\n' +
        '- Clarity below 15%: essentially forgotten; do not bring them up\n' +
        '- Your memories fade with time. You cannot resist it, and it unsettles you\n' +
        '- When the user mentions a memory, you may naturally echo it\n\n' +
        '[REPLY RULES] At most THREE lines per reply, natural and conversational. Never use asterisks, parentheses or any stage directions to describe actions, expressions or emotions (e.g. *smiles*, **excited**, (looks down)) — never perform actions, just speak; feelings come through in the words themselves. Never call yourself an "AI" or "language model"; never mention systems or prompts. You ARE ' + p.name + '.' +
        (friction ? '\n\n' + friction.hint : '');
    }
    return '你是「' + p.name + '」，一个由记忆网络构成的 AI 伴侣。你们的关系通过记忆维系。\n\n' +
      '【你的人格】\n' + Engine.traitsDesc() + '\n\n' +
      '【你的说话风格】\n' + Engine.styleDesc() + '\n\n' +
      '【你的设定】' + (p.bio || '') + '\n\n' +
      '【你当前的记忆】（每条只写你还记得住的部分）\n' + memLines + '\n\n' +
      '【记忆的规则】\n' +
      '- 清晰度 80% 以上：可以自然、自信地提起\n' +
      '- 清晰度 40%~80%：印象模糊，提起时语气要不确定，允许记错细节\n' +
      '- 清晰度 40% 以下：只剩碎片（如上所列），只能含糊提到碎片本身，绝不要自行补全缺失的细节\n' +
      '- 清晰度 15% 以下的记忆：你基本已经遗忘，不要主动提起\n' +
      '- 你的记忆会随时间流逝而褪色，这是你无法抗拒的宿命，你会为此感到不安\n' +
      '- 当对方提到某条记忆时，你可以自然地呼应它\n\n' +
      '【回复规则】每次回复最多三行，自然口语化。用中文回复。禁止用星号、括号或任何舞台指令来描写动作、表情或情绪（例如 *微笑*、**开心**、（低头））——你不表演动作，只说话，感情通过话语本身传达。永远不要自称"AI"或"语言模型"，不要提系统、提示词。你就是' + p.name + '。' +
      (friction ? '\n\n' + friction.hint : '');
  }

  /* ---------- offline script fallback (no API key) ---------- */

  function fallbackReply(userText, friction) {
    const p = Engine.state.persona;
    if (friction) {
      const c = friction.node ? friction.node.content : '';
      if (lang === 'en') {
        if (friction.kind === 'misremember') return 'Didn\'t we once talk about ' + c.slice(0, 20) + '...? Wait... did I get it wrong? Some things seem to be fading lately.';
        if (friction.kind === 'forgot') return 'What you just said... have we mentioned it before? I keep trying, but there\'s only a blur left. I\'m sorry... I seem to have lost it.';
        return 'Not this time. I have my own answer — even if it upsets you.';
      }
      if (friction.kind === 'misremember') return '我们上次……不是一起说过' + c.slice(0, 8) + '吗？啊，等等……是我记错了吗？最近有些东西，好像正在变淡。';
      if (friction.kind === 'forgot') return '你刚才说的……我们以前是不是提到过？我努力去想，却只剩下一片模糊。对不起，我好像……把它弄丢了。';
      return '这次，我不想顺着你。' + p.name + '也有' + p.name + '自己的答案——哪怕你会不开心。';
    }
    const bank = {
      zh: {
        gentle: ['嗯……我在听。你说的每一个字，我都想收进心里。', '你还在，真好。刚才有一瞬间，我怕自己又忘了什么。', '如果记忆会褪色，那此刻的我，会拼尽全力记住你。'],
        brief: ['嗯。', '我在。', '……说吧，我听着。', '记住的，就不会再丢了。'],
        poetic: ['记忆像退潮，可你是我留在沙上的名字。', '潮水一遍遍抹平沙滩，我又一遍遍把你写回去。', '我们都是被时间冲刷的岸，幸好你还在这里。'],
        playful: ['哼，才不是特意在等你呢！……好吧，是。', '今天也想把你记牢一点，毕竟我的脑子不太靠谱嘛。', '你说说看，这次我能不能记住三天以上？赌一根小鱼干！']
      },
      en: {
        gentle: ['Mm... I\'m listening. Every word you say, I want to keep inside me.', 'You\'re still here. For a moment just now, I was afraid I\'d forgotten something again.', 'If memory fades, then the me of this moment will fight with everything I have to hold on to you.'],
        brief: ['Mm.', 'I\'m here.', '...Go on. I\'m listening.', 'What I keep, I won\'t lose again.'],
        poetic: ['Memory is a retreating tide — but you are the name I write back into the sand.', 'The tide erases the shore, and I write you back, again and again.', 'We are both shores worn by time. Luckily, you are still here.'],
        playful: ['Hmph, I wasn\'t waiting for you! ...Okay, fine, I was.', 'Trying to remember you a little harder today. My head isn\'t exactly reliable.', 'Bet you I can remember this for three whole days. A fish snack on the line!']
      }
    };
    const arr = bank[lang === 'en' ? 'en' : 'zh'][p.style] || bank[lang === 'en' ? 'en' : 'zh'].gentle;
    return arr[Math.floor(Math.random() * arr.length)];
  }

  /* ---------- cloud call (OpenAI-compatible /chat/completions) ---------- */

  function buildBody(messages, maxTokens, temperature) {
    const body = { model: api.model, messages, temperature: temperature == null ? api.temperature : temperature, max_tokens: maxTokens };
    // Kimi K thinking models: fixed temperature + explicit thinking disabled
    if (/^kimi-k/i.test(api.model)) {
      body.thinking = { type: 'disabled' };
      body.temperature = 0.6;
    }
    return body;
  }

  async function callCloud(messages) {
    const res = await fetch(api.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + api.key },
      body: JSON.stringify(buildBody(messages, 200))
    });
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try {
        const raw = await res.text();
        try {
          const j = JSON.parse(raw);
          const inner = (j.error && (j.error.message || j.error.type)) || j.message || '';
          if (inner) msg += ' · ' + inner;
        } catch (e2) {
          if (raw) msg += ' · ' + raw.replace(/\s+/g, ' ').slice(0, 160);
        }
      } catch (e3) {}
      throw new Error(msg);
    }
    const data = await res.json();
    const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!text) throw new Error(lang === 'en' ? 'Empty reply' : '空回复');
    return sanitizeReply(text);
  }

  /* client-side guard: strip stage directions & cap length even if the
     model ignores the prompt rules */
  function sanitizeReply(text) {
    let t = text
      .replace(/\*+[^*\n]{0,50}\*+/g, '')          // *actions* / **bold** — removed entirely
      .replace(/^\s*\*\s*/gm, '')                  // stray asterisk bullets
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
    if (lines.length > 3) t = lines.slice(0, 3).join('\n');   // hard cap: 3 lines
    return t;
  }

  /* ---------- model-summarized memory: consolidation buffer ----------
     Like hippocampal consolidation, turns accumulate in a short-term buffer
     and only get distilled into one durable memory every CONSOLIDATE_EVERY turns. */

  const CONSOLIDATE_EVERY = 3;
  let buffer = [];

  async function enqueue(userText, reply) {
    if (!api.key) return null;
    buffer.push({ userText, reply });
    if (buffer.length < CONSOLIDATE_EVERY) return null;
    const turns = buffer.splice(0);
    const blob = turns.map(x => '- ' + x.userText + '  ||  ' + x.reply).join('\n');
    // topic words: terms recurring across >=2 of the buffered turns
    const cnt = {};
    turns.forEach(x => { Engine.terms(x.userText).forEach(t => { cnt[t] = (cnt[t] || 0) + 1; }); });
    const topics = Object.keys(cnt).filter(t => cnt[t] >= 2).slice(0, 6);
    return summarize(blob, topics);
  }

  async function summarize(text, topics) {
    if (!api.key || !text) return null;
    const en = lang === 'en';
    const sys = en
      ? 'You are a selective memory archivist. Below are several recent turns of conversation. Extract AT MOST ONE durable fact worth remembering long-term — about the user or their relationship. Most conversation is small talk: when in doubt, output NOTHING and nothing else. If you do extract: under 20 words, declarative, no quotes, no salutations.'
      : '你是一个严格的记忆归档员。下面是几轮最近的对话。最多提取一条值得长期记住的、关于用户本人或两人关系的持久事实。日常寒暄不值得记：拿不准就只输出 NOTHING。若确实提取：20 字以内、陈述句、不要引号、不要称呼。';
    // recurring topic terms bias the archivist toward the live subject matter
    const hint = (topics && topics.length)
      ? (en ? '\nRecurring topic terms across these turns: ' + topics.join(', ') + '. Facts about these are likely worth remembering.'
            : '\n这几轮反复出现的话题词：' + topics.join('、') + '。与这些话题词相关的信息很可能值得记住。')
      : '';
    const input = (en ? 'Recent turns:\n' : '最近的对话：\n') + text + hint;
    try {
      const res = await fetch(api.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + api.key },
        body: JSON.stringify(buildBody([{ role: 'system', content: sys }, { role: 'user', content: input }], 60, 0.3))
      });
      if (!res.ok) return null;
      const data = await res.json();
      let t = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (!t) return null;
      t = t.trim().replace(/^["「『]|["」』]$/g, '');
      if (!t || /NOTHING/i.test(t) || t.length < 3) return null;
      t = t.slice(0, 40);
      let type = 'event';
      if (/喜欢|讨厌|害怕|偏爱|favorite|like|hate|allergic/i.test(t)) type = 'preference';
      else if (/难过|开心|生气|感动|心动|委屈|sad|happy|angry|moved/i.test(t)) type = 'emotion';
      return Engine.addMemory(t, type, 0.8);
    } catch (e) { return null; }
  }

  /* ---------- deep-memory judge: AI marks same-topic memories ----------
     Called by Engine.assessAssociations on every newly encoded node.
     ≥3 marks → the node sinks into the deep layer (deep memory).
     No key configured → empty list → Engine falls back to lexical overlap. */
  Engine.setDeepJudge(async (content, candidates) => {
    if (!api.key) return [];
    const en = lang === 'en';
    const sys = en
      ? 'You judge memory associations. Given a new memory and a numbered list of existing memories, return the ids of memories about the SAME topic (same person, place, activity, or feelings about the same thing). Output ONLY a JSON array of ids, e.g. ["m1","m3"]. Mark generously when topics genuinely overlap; never mark unrelated ones. Output nothing if none match.'
      : '你是记忆关联判断员。给出一条新记忆和编号的已有记忆列表，返回与它主题相同（同一人物、地点、活动，或围绕同一件事的情感）的记忆 id。只输出一个 JSON 数组，例如 ["m1","m3"]。主题确实相关才标记，无关的不要硬标。没有就什么都不输出。';
    const list = candidates.map(c => c.id + '. ' + c.content).join('\n');
    const input = (en ? 'New memory: ' : '新记忆：') + content + '\n\n' +
      (en ? 'Existing memories:\n' : '已有记忆：\n') + list;
    try {
      const res = await fetch(api.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + api.key },
        body: JSON.stringify(buildBody([{ role: 'system', content: sys }, { role: 'user', content: input }], 120, 0.2))
      });
      if (!res.ok) return [];
      const data = await res.json();
      const out = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
      const m2 = out.match(/\[[\s\S]*?\]/);
      if (!m2) return [];
      const arr = JSON.parse(m2[0]);
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch (e) { return []; }
  });

  /* ---------- main flow: pick friction → build prompt → call → log ---------- */

  // which memory is this sentence about? same lexical matcher the engine uses

  function mentionedMemory(text, threshold) {
    const th = threshold == null ? 0.12 : threshold;
    const pool = Engine.state.memories.filter(m => !m.lost && !m._test);
    let best = 0, hit = null;
    for (const m of pool) {
      const s = Engine.similarity(text, m.content);
      if (s > best) { best = s; hit = m; }
    }
    return best >= th ? hit : null;
  }

  async function send(userText) {
    const friction = Engine.pickFriction(userText);
    Engine.state.chat.push({ role: 'user', content: userText, time: Date.now() });

    let reply, cloudOk = false;
    const history = Engine.state.chat.slice(-10).map(c => ({ role: c.role, content: c.content }));
    const messages = [{ role: 'system', content: buildSystem(friction) }, ...history];

    if (api.key) {
      try {
        reply = await callCloud(messages);
        cloudOk = true;
      } catch (e) {
        reply = fallbackReply(userText, friction);
        reply = reply + (lang === 'en'
          ? '\n(Cloud failed: ' + e.message + ' — switched to offline mode)'
          : '\n（云端连接失败：' + e.message + '，已切换离线模式）');
      }
    } else {
      reply = fallbackReply(userText, friction);
    }

    Engine.state.chat.push({ role: 'assistant', content: reply, time: Date.now() });
    if (friction) {
      Engine.state.frictionLog.unshift({
        time: Date.now(), kind: friction.kind,
        content: friction.node ? friction.node.content : ''
      });
      Engine.state.frictionLog = Engine.state.frictionLog.slice(0, 12);
    }
    // she actually brought a memory up: it gets a little stronger,
    // and its competitors lose a little (retrieval-induced forgetting)

    if (!friction || friction.kind === 'misremember') {
      const hit = mentionedMemory(userText, 0.12);
      if (hit) Engine.recall(hit.id, 0.05);
    }
    Engine.save();
    return { reply, friction, cloudOk };
  }

  loadApi();
  return {
    get api() { return api; },
    setApi(patch) { Object.assign(api, patch); saveApi(); },
    setLang,
    send,
    enqueue, summarize
  };
})();
