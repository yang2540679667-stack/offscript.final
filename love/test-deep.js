/* ============================================================
   记忆系统统一测试脚本（test-deep.js，已合并原 test-graph.js）
   加载后右下角出现「TEST」按钮，点开悬浮测试面板；面板分两组：
     【表记忆】注入生活文本（六要素）/ 随机造测试节点（MemTest）/ 清除表测试节点
     【里记忆】沉入、衰减对比、低位计时、状态总览、清理
   控制台 API：
     MemTest.seed(n) / MemTest.clear()
     DeepTest.lit() / .assoc() / .decay(天数) / .ff(小时)
              / .status() / .sink(id或内容片段) / .add(内容,类型) / .clean()
     DeepTest.blur() 切换 / .blur(true|false) 直接设定——记忆网络模糊开关
   说明：两套测试节点标记不同（MemTest 用 _test，DeepTest 记 made[]），
   各自的清理互不误伤。
   ============================================================ */
(function () {
  'use strict';
  // engine.js / graph.js 用顶层 const 声明 → 进全局词法作用域，不挂 window，
  // 所以必须用裸标识符取（window.Engine 是 undefined）
  const E = typeof Engine !== 'undefined' ? Engine : window.Engine;
  const G = typeof Graph !== 'undefined' ? Graph : window.Graph;
  if (!E) { console.warn('[MemTest] Engine 尚未加载'); return; }

  const made = [];                       // 里记忆测试创建的节点 id
  const REFRESH = () => {
    try { if (typeof refreshAll === 'function') refreshAll(); } catch (e) {}
    try { if (G) G.sync(); } catch (e) {}
  };
  const find = q => E.state.memories.find(m =>
    m.id === q || (typeof q === 'string' && m.content.includes(q)));
  const log2 = (msg, cls) => { boxLog(msg, cls); console.log('[MemTest] ' + msg); };

  /* ============================================================
     第一部分：表记忆测试（原 test-graph.js MemTest）
     ============================================================ */

  // 测试内容池：中英各一套，按类型分组，随机组合避免重复观感
  const POOLS = {
    zh: {
      event: [
        '深夜一起看了流星雨', '在旧书店淘到同一本书', '雨天共撑一把伞走过长街',
        '第一次一起去海边看日出', '天桥上分享一副耳机', '除夕夜互道新年快乐',
        '一起煮糊了一锅粥', '车站月台的最后一次挥手'
      ],
      preference: [
        '你喜欢桂花香的气味', '偏爱靠窗的位置', '喜欢在雨天听爵士乐',
        '讨厌薄荷味的糖果', '收藏所有的电影票根', '最爱深夜的一杯热可可'
      ],
      emotion: [
        '一次毫无预兆的心动', '离别时没忍住的哽咽', '久别重逢时的雀跃',
        '深夜通话里的一声叹息', '被一句晚安治愈的失眠', '争吵后暗自的心疼'
      ],
      conflict: [
        '关于未来的第一次争执', '谁先道歉的拉锯战', '忘记纪念日引发的小别扭',
        '一句口是心非的重话', '迟到了两小时的等待'
      ]
    },
    en: {
      event: [
        'Watching meteors together at midnight', 'Finding the same book in an old bookstore',
        'Sharing one umbrella down a long street', 'Our first sunrise at the shore',
        'Sharing earphones on the overpass', 'Cooking a pot of porridge we burnt'
      ],
      preference: [
        'You love the scent of osmanthus', 'You always pick the window seat',
        'Jazz on rainy days', 'Mint candy is your enemy',
        'You keep every movie stub', 'Late-night hot cocoa ritual'
      ],
      emotion: [
        'A sudden flutter out of nowhere', 'A sniffle held back at parting',
        'The leap of a reunion', 'A sigh in a midnight call',
        'A goodnight that healed insomnia'
      ],
      conflict: [
        'Our first fight about the future', 'The standoff over who apologizes first',
        'A forgotten anniversary', 'One carelessly heavy word'
      ]
    }
  };

  const TYPES = ['event', 'preference', 'emotion', 'conflict'];
  let added = 0; // 本页会话内累计添加数，用于内容去重提示

  // 清晰度偏向 100%：pow(random,2) 偏向 0，映射后大部分落在高段
  function biasedWeight() {
    return +(0.78 + Math.pow(Math.random(), 2) * 0.22).toFixed(2); // 0.78 ~ 1.00
  }

  function pick(arr, used) {
    for (let i = 0; i < 20; i++) {
      const c = arr[Math.floor(Math.random() * arr.length)];
      if (!used.has(c)) { used.add(c); return c; }
    }
    return arr[Math.floor(Math.random() * arr.length)] + ' ·' + (++added);
  }

  function seed(n) {
    const count = Math.max(1, Math.min(24, n || 8));
    const pool = POOLS.en;   // 测试节点固定用英文内容池，不跟随界面语言
    const used = new Set();
    const mems = E.state.memories;
    const alive = () => mems.filter(m => !m.lost);

    for (let i = 0; i < count; i++) {
      const type = TYPES[Math.floor(Math.random() * TYPES.length)];
      const node = {
        id: 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
        content: pick(pool[type], used),
        type,
        weight: biasedWeight(),
        born: Date.now(), lastRecall: Date.now(),
        links: [], lost: false,
        _test: true
      };
      // 蛛网式连线：随机挂 1~3 个现有节点，双向挂线让丝束更密
      const targets = alive().sort(() => Math.random() - 0.5)
        .slice(0, 1 + Math.floor(Math.random() * (alive().length > 4 ? 3 : 1)));
      targets.forEach(tg => {
        node.links.push(tg.id);
        if (Math.random() < 0.7 && !tg.links.includes(node.id)) tg.links.push(node.id);
      });
      node.links = [...new Set(node.links)];
      mems.push(node);
    }
    E.save();
    REFRESH();
    console.log('[MemTest] +' + count + ' 个测试节点，当前总量 ' + alive().length +
      '（画布最多显示 30 个）。清除：MemTest.clear()');
    return alive().length;
  }

  // 清除表记忆测试节点（_test 标记）
  function clearSurface() {
    const mems = E.state.memories;
    const kept = mems.filter(m => !m._test);
    const keptIds = new Set(kept.map(m => m.id));
    // 摘除指向已删测试节点的连线
    kept.forEach(m => { m.links = (m.links || []).filter(l => keptIds.has(l)); });
    const removed = mems.length - kept.length;
    E.state.memories = kept;
    E.save();
    REFRESH();
    console.log('[MemTest] 已移除 ' + removed + ' 个测试节点。');
    return removed;
  }

  /* ---------- 生活文本种子：多句长记忆 + 完整六要素 ----------
     目的：用真实质感的长文本观察记忆网络与生图分化。
     权重铺满衰减阶梯（0.94→0.12），六要素随记忆度逐档抹除：
       ≥.88→6要素  ≥.70→5  ≥.52→4  ≥.35→3  ≥.20→2  ≥.08→1
     均走 Engine.addMemory 完整入网（查重/连线），标记 _test 可被清除。 */
  const LIFE_STORIES = [
    { type: 'event', weight: 0.94, title: 'Seaside Sunrise',
      content: 'That morning we got up at four and caught the first bus out to the sea to watch the sunrise. You dozed off on the seawall wrapped in my coat, the sea wind messing up your hair. The moment the sun broke over the water you jolted awake and let out a shout that nearly made me jump. On the ride back you fell asleep, your head on my shoulder the whole way.',
      facets: { when: 'that early morning we set off at four', where: 'on the seawall by the sea', who: 'you and me',
        what: 'we went to watch a sunrise over the sea together', why: 'you said you wanted to see a real sunrise, not the kind in a photo',
        how: 'caught the first bus; on the way back you slept with your head on my shoulder' } },
    { type: 'preference', weight: 0.88, title: 'Old Songs Late at Night',
      content: 'You have a habit of only listening to old songs after midnight - new songs by day, old songs by night; that is how a day feels complete to you. Your favorite radio station updates every Wednesday evening. You would make a cup of honey water, put on your headphones, and listen until you fell asleep. Once I counted: you looped "Lianlian Fengchen" eleven times in one night.',
      facets: { when: 'after midnight', where: 'your room, inside your headphones', who: 'you',
        what: 'the ritual of only listening to old songs late at night', why: 'you said new songs by day and old songs by night make a day complete',
        how: 'honey water, headphones, listening until sleep; "Lianlian Fengchen" looped eleven times' } },
    { type: 'event', weight: 0.85, title: 'The Thousand-Piece Puzzle',
      content: 'We spent two whole weekends on that thousand-piece puzzle. On the third day we found a piece missing, and you got down on the floor and searched the entire living room. We finally found it under the sofa, and you held it up and showed it off to me all evening. When it was finished it was a Monet; you said you would frame it and hang it in the hallway, but it is still rolled up in its tube, unframed.',
      facets: { when: 'two weekends in a row', where: 'on the living room floor', who: 'you and me',
        what: 'we finished a thousand-piece Monet puzzle together', why: 'it rained for days and we could not go out, so you dug the puzzle out of storage',
        how: 'two weekends of work; the missing piece turned up under the sofa' } },
    { type: 'emotion', weight: 0.79, title: 'The First Time You Cried in Front of Me',
      content: 'That was the first time you cried in front of me. You said the proposal had been revised for three straight weeks, and on the ninth version the client said they wanted the first one back. You were crying and then suddenly laughing, saying you felt better after crying, and asked if I had any tissue. That night you sat on the sofa hugging your knees and talked until dawn; we said goodnight, and the next morning you got up as usual at seven-thirty.',
      facets: { when: 'the night the proposal reached its ninth version', where: 'on the sofa, hugging your knees', who: 'you and me',
        what: 'you cried in front of me for the first time, then laughed', why: 'three weeks of revisions, and in the end the client wanted version one back',
        how: 'cried, then suddenly laughed, said it felt better, and talked until dawn' } },
    { type: 'event', weight: 0.72, title: 'The Old Pictorial at the Secondhand Book Market',
      content: 'That secondhand book market only opens before dawn on Sundays. When we got there the vendors were still laying out their books. You dug a 1998 movie pictorial out of a pile of old magazines and talked excitedly about the film behind every still. The old vendor saw how much you loved it, sold it to you for five yuan, and threw in a dog-eared book of essays. On the bus home you kept the pictorial on your lap and looked through it the whole way.',
      facets: { when: 'before dawn on a Sunday', where: 'the secondhand market that only opens on Sunday mornings', who: 'you, me, and the old vendor who gave you the book',
        what: 'you found a 1998 movie pictorial', why: 'you said old books hold things money cannot buy anymore',
        how: 'dug out of a pile of old magazines; five yuan, plus a free essay collection' } },
    { type: 'conflict', weight: 0.66, title: 'The Argument About Getting a Cat',
      content: 'We argued all night about getting a cat. Your eyes lit up when you sent me the adoption link; I said our rental did not allow pets, and you said we could ask forgiveness later instead of permission first. Neither of us won the other over; you sulked and ignored me for half an hour, then suddenly sent: "Then we will get one when we have our own place." I said okay, and you said pinky promise. Looking back it warms me, even though it stung at the time.',
      facets: { when: 'the night we argued for hours', where: 'in our chat boxes, each in our own room', who: 'you and me',
        what: 'we argued all night about whether to get a cat', why: 'you could not walk away from the adoption ad; I worried the rental banned pets',
        how: 'neither convinced the other; you said we would wait for our own place and asked for a pinky promise' } },
    { type: 'preference', weight: 0.58, title: 'You and Cilantro',
      content: 'You are the person in the world who hates cilantro the most. The note on every takeout order reads "no cilantro, not a single leaf." Once the restaurant missed it and you picked that bowl of beef noodles apart one strand at a time for ten minutes. You even worked out rules: warn them ahead when ordering hand-pulled noodles, and check whether the malatang spoon is shared. You said cilantro tastes like soap; I said it is genetic, and you would not have it - you went and looked up papers.',
      facets: { when: 'every time we order takeout', where: 'on the takeout order notes and at the dinner table', who: 'you',
        what: 'you have a deep hatred of cilantro', why: 'you think cilantro tastes like soap',
        how: 'note says "not a single leaf"; picked a bowl apart for ten minutes; even looked up the genetics' } },
    { type: 'event', weight: 0.52, title: 'The Burnt Cola Chicken Wings',
      content: 'The first time we cooked together, we tried cola chicken wings and burnt the caramel, setting off the smoke alarm. You held a pot lid up like a shield to turn off the stove while I waved a towel at the window to clear the smoke; the old man downstairs stuck his head out to look. Those wings were so black they shone. You took a photo and posted it with the caption "abstract cuisine." We ordered takeout the next day, but you said you could still save it next time.',
      facets: { when: 'the day we first cooked together', where: 'in the kitchen, with the smoke alarm going off', who: 'you and me, and the old man downstairs who peeked in',
        what: 'the cola chicken wings turned into a disaster dish', why: 'the caramel burned because the heat was too high',
        how: 'you shielded with a lid to kill the heat, I waved a towel, and we posted a self-mocking photo' } },
    { type: 'emotion', weight: 0.42, title: 'When You Said You Missed Home',
      content: 'That day you said you suddenly missed home. It was not simply missing your parents - you missed the soy milk from the breakfast stall downstairs, the paper fans and bamboo beds in the alley on summer evenings. Your voice got quieter as you spoke, and you asked, "Am I being pathetic?" I said no, that people who miss home simply remember things carefully. You were silent for a while, said "mm," then changed the subject.',
      facets: { when: 'that evening when you suddenly went quiet', where: 'on a video call', who: 'you and me',
        what: 'you said you missed home - the soy milk and the bamboo beds in the alley', why: 'being away from home so long, triggered by a dish',
        how: 'your voice trailed off, you asked if you were pathetic, then changed the subject' } },
    { type: 'event', weight: 0.35, title: 'Taking Shelter from the Rain',
      content: 'That day a downpour caught us under the awning of a convenience store. You bought two skewers of oden and we huddled under the eaves to share them; the rain was so loud we had to shout to talk. You said running back through the rain at a time like that was romantic; I said do not come to me if you catch a cold. When it eased we shared a ten-yuan umbrella bought at the store and wobbled all the way home, each of us with one wet shoulder.',
      facets: { when: 'the evening of that sudden downpour', where: 'under the convenience store awning', who: 'you and me',
        what: 'shared two skewers of oden in the rain and walked home under one umbrella', why: 'the storm came so fast that neither of us had an umbrella',
        how: 'huddled under the eaves eating oden, then one ten-yuan umbrella, one wet shoulder each' } },
    { type: 'preference', weight: 0.28, title: 'Movie Ticket Stubs',
      content: 'You have a habit of collecting movie ticket stubs, from high school until now, kept inside a hardcover notebook. You said each one brings back who you saw the film with and whether the popcorn was sweet or salty. You studied a faded one for ages and finally admitted, "I really do not remember this one." You said you would make a frame wall once you had a hundred; you are at eighty-seven.',
      facets: { when: 'right after every movie', where: 'inside that hardcover notebook', who: 'you',
        what: 'you collect ticket stubs and remember who you saw each film with', why: 'you said ticket stubs are receipts from time',
        how: 'started in high school, eighty-seven so far, one you can no longer place' } },
    { type: 'conflict', weight: 0.20, title: 'The Birthday I Forgot',
      content: 'You still sound a little sore telling this one. You mentioned your birthday was coming a full week ahead and sent three cake links. Then on the day I acted as if I had no clue - not a word all day - and only caught on when you messaged "what day is it today?" You pouted and punished me by making me note down "a date to never forget," then laughed first yourself.',
      facets: { when: 'your birthday, after a week of hints', where: 'in our chat, from cake links to the question', who: 'you and me',
        what: 'I completely forgot your birthday', why: 'my head was foggy then; none of your hints landed',
        how: 'your "what day is it today?" woke me up; you made me promise never to forget, then laughed first' } },
    { type: 'event', weight: 0.12, title: 'Meteor Shower on the Rooftop',
      content: 'That August there was a meteor shower, forecast to peak at two in the morning. We climbed onto the roof of the old apartment block, spread a picnic blanket, and lay down to wait; the mosquitoes were more than you could bear. After over an hour we had counted only seven meteors, and you grumbled that forecasts are all lies - but when you made a wish you were more earnest than anyone. On the way down you tripped, sent one shoe flying, and cursed half the way with a laugh.',
      facets: { when: 'the night of the August meteor shower', where: 'the rooftop of the old apartment block, on a picnic blanket', who: 'you and me',
        what: 'waited over an hour and counted only seven meteors', why: 'the forecast said the peak was at two in the morning',
        how: 'counted through mosquito bites, wished most earnestly, and sent a shoe flying on the way down' } }
  ];

  // 注入生活文本种子：多句长记忆 + 六要素，权重铺满衰减阶梯（0.94→0.12）
  function seedLife() {
    const added = [];
    LIFE_STORIES.forEach(s => {
      const m = E.addMemory(s.content, s.type, s.weight, s.facets, s.title);
      if (m) { m._test = true; added.push(m); }   // 标记测试节点，MemTest.clear() 可整体清除
    });
    E.save();
    REFRESH();
    const n = E.state.memories.filter(m => !m.lost).length;
    const msg = '📖 已注入 ' + added.length + ' 段生活记忆（0.94→0.12 铺满衰减阶梯，六要素随档位抹除）。' +
      '当前存活 ' + n + ' 条。点节点看六要素，点空白溶解时观察生图分化。';
    console.log('[MemTest] ' + msg);
    return added.length;
  }
  // 清除生活文本种子（_test 标记，与随机测试节点同一清除通道）
  function clearLife() { return clearSurface(); }

  /* ============================================================
     第二部分：里记忆测试（原 test-deep.js DeepTest）
     ============================================================ */

  // 加一条测试记忆（绕过 AI 归档员，直接走引擎）
  function addRaw(content, type) {
    const m = E.addMemory(content, type || 'event', 0.85);
    if (m) made.push(m.id);
    REFRESH();
    return m;
  }

  // ① 点亮沉入：新记忆 + 挽留 n 次（阈值 DEEP_LIT=3）
  async function testLit() {
    const m = addRaw('Test: we watched a meteor shower from the rooftop', 'emotion');
    if (!m) return log2('添加记忆失败', 'bad');
    log2('已录入「' + m.content.slice(0, 12) + '…」，开始点亮 ×3');
    for (let i = 1; i <= 3; i++) {
      E.recall(m.id);
      log2('点亮第 ' + i + ' 次 → lit=' + m.lit + ' weight=' + m.weight.toFixed(2) + ' deep=' + m.deep);
      REFRESH();
    }
    log2(m.deep
      ? '✅ 满 3 次点亮，节点已沉入里记忆（weight 巩固到 ' + m.weight.toFixed(2) + '）'
      : '❌ 未沉入：lit=' + m.lit + ' deep=' + m.deep, m.deep ? 'ok' : 'bad');
    try { G.shake(m.id); } catch (e) {}
    return m;
  }

  // ② 关联沉入：4 条同主题记忆依次录入（新节点需与 ≥3 条已有记忆相连，
  //    DEEP_MARKS=3），第 4 条判定时应拿到 3 个标记 → 沉入
  async function testAssoc() {
    // 四条共享 "beach" 词面（离线兜底 similarity>0.45 依赖词面重合，原中文靠共享"海边"）
    const lines = ['Test: we picked seashells at the beach', 'Test: a stroll on the beach in the sea breeze', 'Test: watched the sunset on the beach', 'Test: camped on the beach listening to waves all night'];
    for (let i = 0; i < lines.length; i++) {
      const m = addRaw(lines[i], 'event');
      if (!m) { log2('添加记忆失败', 'bad'); return; }
      if (m.deep) { log2('第 ' + (i + 1) + ' 条录入即已 deep（可能被词面判定合并），跳过判定'); continue; }
      const r = await E.assessAssociations(m.id);
      REFRESH();
      log2('第 ' + (i + 1) + ' 条「' + m.content.slice(6, 18) + '…」→ 关联标记 ' + r.related.length +
        ' 个，deep=' + m.deep + '，links=' + m.links.length,
        r.promoted ? 'ok' : '');
      if (r.promoted) {
        log2('✅ 第 ' + (i + 1) + ' 条被判定与 ≥3 条同主题记忆相连，沉入里记忆');
        try { G.shake(m.id); } catch (e) {}
        return m;
      }
    }
    log2('⚠️ 三条录完未触发沉入：检查词面重合度（离线兜底需 similarity>0.45）或 AI 判定是否可用', 'warn');
    return null;
  }

  // ③ 快进 12 天：回拨 decayTs → 结算一次，对比表/里层褪色比例
  function testDecay(days) {
    days = days || 12;
    const mems = E.state.memories.filter(m => !m.lost);
    const surf = mems.filter(m => !m.deep);
    const deep = mems.filter(m => m.deep);
    if (!surf.length || !deep.length)
      return log2('需要表、里两层各至少 1 条存活记忆（先跑场景①②或手动沉入几条）', 'bad');
    const w0s = surf.reduce((s, m) => s + m.weight, 0) / surf.length;
    const w0d = deep.reduce((s, m) => s + m.weight, 0) / deep.length;
    E.state.decayTs = Date.now() - days * 24 * 3600000;   // 回拨时间戳
    E.decayTick();                                        // 结算一次衰减
    const w1s = surf.reduce((s, m) => s + m.weight, 0) / surf.length;
    const w1d = deep.reduce((s, m) => s + m.weight, 0) / deep.length;
    const dropS = 1 - w1s / w0s, dropD = 1 - w1d / w0d;
    REFRESH();
    log2('快进 ' + days + ' 天：表层平均 ' + w0s.toFixed(2) + '→' + w1s.toFixed(2) +
      '（褪 ' + (dropS * 100).toFixed(1) + '%）｜里层平均 ' + w0d.toFixed(2) + '→' + w1d.toFixed(2) +
      '（褪 ' + (dropD * 100).toFixed(1) + '%）');
    const ratio = dropS > 0 ? dropD / dropS : 0;
    log2((Math.abs(ratio - 1 / 12) < 0.01
      ? '✅ 褪色比 ≈ ' + ratio.toFixed(3) + ' ≈ 1/12，里层衰减正确'
      : '⚠️ 褪色比 ' + ratio.toFixed(3) + '（理论 1/12≈0.083；若类型为 emotion/conflict 有 ×0.5 加成会偏离，属正常）'),
      Math.abs(ratio - 1 / 12) < 0.01 ? 'ok' : 'warn');
  }

  // ③⁺ 快进 n 小时：回拨 decayTs → 结算一次；观察低位计时（weight<5% 的节点
  //    lowHs 累计，表记忆满 72h、里记忆满 864h 被直接删除）
  function testFF(hours) {
    hours = hours || 3;
    const label = hours < 1 ? (hours * 60) + ' 分钟' : hours + ' 小时';   // 30 分钟这类小步快进用分钟显示
    const mems = E.state.memories.filter(m => !m.lost);
    if (!mems.length) return log2('还没有存活记忆，先跑场景①②或 DeepTest.add() 录入几条', 'bad');
    const before = mems.map(m => (m.deep ? '【里】' : '【表】') + (m.title || m.content.slice(0, 8)) + ' ' + m.weight.toFixed(2)).join('；');
    E.state.decayTs = Date.now() - hours * 3600000;   // 回拨时间戳
    E.decayTick();                                    // 结算一次衰减（含低位删除）
    REFRESH();
    log2('⏩ 快进 ' + label + '（结算前）：' + before);
    const lows = E.state.memories.filter(m => (m.lowHs || 0) > 0);
    if (lows.length)
      log2('⚠️ 低位计时中（weight<5%）：' +
        lows.map(m => (m.deep ? '【里】' : '【表】') + (m.title || m.content.slice(0, 10)) +
          ' 累计 ' + (m.lowHs || 0).toFixed(1) + 'h（上限 ' + (m.deep ? 864 : 72) + 'h）').join('；'),
        'warn');
    else
      log2('✅ 本次结算无节点进入低位计时（全部 weight≥0.05）');
    const gone = E.state.memories.filter(m => !mems.some(x => x.id === m.id));
    if (gone.length) log2('另有 ' + gone.length + ' 个此前已处于低位的节点本次被直接删除');
  }

  // ④ 状态总览
  function status() {
    const rows = E.state.memories.map(m => ({
      id: m.id, 内容: m.content.slice(0, 12) + (m.content.length > 12 ? '…' : ''),
      类型: m.type, 清晰度: +m.weight.toFixed(2), 点亮: m.lit || 0,
      层: m.deep ? '里' : '表', 关联: (m.links || []).length, 丢失: m.lost ? '是' : ''
    }));
    console.table(rows);
    const deep = rows.filter(r => r.层 === '里').length;
    log2('共 ' + rows.length + ' 条：表层 ' + (rows.length - deep) + ' / 里层 ' + deep +
      '（明细已打印到控制台 table）');
    // 顺带验证：坦白遗忘的候选池不应包含里层节点
    const wk = E.weakest(E.state.memories.length);
    const bad = wk.filter(m => m.deep);
    log2(bad.length ? '❌ weakest() 混入了里层节点' : '✅ weakest()（坦白遗忘候选池）已正确排除里层节点',
      bad.length ? 'bad' : 'ok');
  }

  // ⑤ 清理里记忆测试创建的节点（made[] 记录）
  function clean() {
    const st = E.state;
    st.memories = st.memories.filter(m => {
      if (!made.includes(m.id)) {
        m.links = (m.links || []).filter(id => !made.includes(id));  // 摘除指向测试节点的链
        return true;
      }
      return false;
    });
    made.length = 0;
    E.save(); REFRESH();
    log2('✅ 已清理全部测试节点及其关联链');
  }

  // 直沉：把指定节点手动沉入里层（辅助构造衰减对比数据）
  function sink(q) {
    const m = find(q);
    if (!m) return log2('找不到节点：' + q, 'bad');
    E.promoteToDeep(m); REFRESH();
    log2('✅ 已手动沉入：「' + m.content.slice(0, 12) + '…」');
  }

  /* ---------- 悬浮面板 ---------- */
  const css = document.createElement('style');
  css.textContent =
    '#dt-wrap{position:fixed;right:14px;bottom:14px;z-index:99999;font:12px/1.5 -apple-system,PingFang SC,Segoe UI,sans-serif}' +
    '#dt-toggle{background:#222;color:#9fd8df;border:1px solid #3a5560;border-radius:6px;padding:6px 12px;cursor:pointer}' +
    '#dt-panel{display:none;width:270px;background:rgba(18,24,26,.94);color:#cfe0e4;border:1px solid #33484f;' +
    'border-radius:8px;padding:10px;box-shadow:0 6px 24px rgba(0,0,0,.45)}' +
    '#dt-panel.on{display:block}' +
    '#dt-panel h4{margin:6px 0 6px;font-size:12px;color:#9fd8df}' +
    '#dt-panel h4:first-child{margin-top:2px}' +
    '.dt-btn{display:block;width:100%;margin:4px 0;padding:6px 8px;background:#1d2a2e;color:#d8e8ea;' +
    'border:1px solid #2f434a;border-radius:5px;cursor:pointer;text-align:left}' +
    '.dt-btn:hover{background:#27383d}' +
    '#dt-log{margin-top:8px;max-height:150px;overflow-y:auto;font-size:11px;color:#9ab8bd;white-space:pre-wrap}' +
    '.dt-ok{color:#7fce9a}.dt-bad{color:#e08a8a}.dt-warn{color:#d8b86a}';
  document.head.appendChild(css);

  const wrap = document.createElement('div');
  wrap.id = 'dt-wrap';
  wrap.innerHTML =
    '<button id="dt-toggle">TEST</button>' +
    '<div id="dt-panel">' +
    '<h4>表记忆测试</h4>' +
    '<button class="dt-btn" data-a="seed-life">📖 注入生活文本 ×13（六要素）</button>' +
    '<button class="dt-btn" data-a="seed">⤲ 随机加 8 个测试节点</button>' +
    '<button class="dt-btn" data-a="clear-surf">− 清除表测试节点</button>' +
    '<h4>里记忆测试</h4>' +
    '<button class="dt-btn" data-a="lit">① 点亮沉入（挽留×3）</button>' +
    '<button class="dt-btn" data-a="assoc">② 关联沉入（同主题×3）</button>' +
    '<button class="dt-btn" data-a="decay">③ 快进 12 天（衰减对比）</button>' +
    '<button class="dt-btn" data-a="ff30">③⁺ 快进 30 分钟（低位计时）</button>' +
    '<button class="dt-btn" data-a="ff">③⁺ 快进 3 小时（低位计时）</button>' +
    '<button class="dt-btn" data-a="status">④ 状态总览（控制台 table）</button>' +
    '<button class="dt-btn" data-a="clean">⑤ 清理里测试数据</button>' +
    '<h4>画面测试</h4>' +
    '<button class="dt-btn" data-a="blur" id="dt-blur-btn">🔍 记忆模糊：开</button>' +
    '<div id="dt-log"></div></div>';
  document.body.appendChild(wrap);

  const panel = document.getElementById('dt-panel');
  const logEl = document.getElementById('dt-log');
  const blurBtn = document.getElementById('dt-blur-btn');
  // 按钮文案跟随当前状态（graph.js 持久化过开关，刷新后仍是上次的选择）
  function syncBlurBtn() {
    if (!G || !blurBtn) return;
    blurBtn.textContent = '🔍 记忆模糊：' + (G.getBlur() ? '开' : '关');
  }
  syncBlurBtn();
  function toggleBlur(force) {
    if (!G) { console.warn('[MemTest] Graph 尚未加载'); return; }
    const next = force === undefined ? !G.getBlur() : !!force;
    G.setBlur(next);
    syncBlurBtn();
    log2(next
      ? '🔍 记忆模糊已恢复（雾面 + 逐节点清晰度正常生效）'
      : '◻️ 记忆模糊已关闭（节点/丝线按原始几何直出，仅用于视觉核对）',
      next ? 'ok' : 'warn');
  }
  function boxLog(msg, cls) {
    const line = document.createElement('div');
    if (cls) line.className = 'dt-' + cls;
    line.textContent = msg;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }
  document.getElementById('dt-toggle').onclick = () => panel.classList.toggle('on');
  wrap.querySelectorAll('.dt-btn').forEach(b => b.onclick = () => {
    const a = b.dataset.a;
    if (a === 'seed-life') {
      const n = seedLife();
      boxLog('📖 已注入 ' + n + ' 段生活记忆（六要素随权重逐档抹除），点节点查看', 'ok');
    }
    else if (a === 'seed') {
      const n = seed(8);
      boxLog('⤲ 已随机添加测试节点，当前存活 ' + n + ' 条（含真实记忆）', 'ok');
    }
    else if (a === 'clear-surf') {
      const n = clearSurface();
      boxLog(n ? '− 已清除 ' + n + ' 个表测试节点' : '没有可清除的表测试节点', n ? 'ok' : 'warn');
    }
    else if (a === 'lit') testLit();
    else if (a === 'assoc') testAssoc();
    else if (a === 'decay') testDecay(12);
    else if (a === 'ff30') testFF(0.5);
    else if (a === 'ff') testFF(3);
    else if (a === 'status') status();
    else if (a === 'clean') clean();
    else if (a === 'blur') toggleBlur();
  });

  /* ---------- 控制台 API ---------- */
  window.MemTest = { seed, seedLife, clear: clearSurface };
  window.DeepTest = { lit: testLit, assoc: testAssoc, decay: testDecay, ff: testFF, status, clean, sink, add: addRaw, blur: toggleBlur };
  console.log('[MemTest] 已加载（表+里合并版）。面板：右下角 TEST 按钮；' +
    '控制台：MemTest.seed(n)/MemTest.seedLife()/MemTest.clear()；' +
    'DeepTest.lit() / .assoc() / .decay(天数) / .ff(小时) / .status() / .sink(id或内容片段) / .add(内容,类型) / .clean() / .blur(true|false)（记忆模糊开关）');
})();
