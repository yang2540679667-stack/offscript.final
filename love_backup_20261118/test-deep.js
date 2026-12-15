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
    { type: 'event', weight: 0.94, title: '海边日出',
      content: '那天我们凌晨四点就爬起来，赶头一班公交去海边看日出。你裹着我的外套在堤坝上打瞌睡，海风把你的头发吹得乱七八糟。太阳跳出海面那一刻你突然醒了大喊一声，把我吓了一跳。回程的车上你睡着了，头一直靠在我肩膀上。',
      facets: { when: '凌晨四点出发的那个清晨', where: '海边的堤坝上', who: '你和我',
        what: '一起去看了一次海上日出', why: '你说想看一次真正的日出，不是照片里的那种',
        how: '赶头班公交去的，回程你靠着我肩膀睡着了' } },
    { type: 'preference', weight: 0.88, title: '深夜的老歌',
      content: '你有个习惯，深夜十二点以后只听老歌，说是白天听新歌、晚上听旧歌，一天才算完整。你喜欢的电台每周三晚上更新，你会调一杯蜂蜜水，戴着耳机听到睡着。有一次我数过，你一晚上把《恋恋风尘》循环了十一遍。',
      facets: { when: '深夜十二点以后', where: '你的房间，耳机里', who: '你',
        what: '深夜只听老歌的仪式感', why: '你说白天听新歌晚上听旧歌，一天才算完整',
        how: '调蜂蜜水、戴耳机、听到睡着，《恋恋风尘》循环过十一遍' } },
    { type: 'event', weight: 0.85, title: '一千片的拼图',
      content: '那盒一千片的拼图我们拼了整整两个周末。拼到第三天发现少了一片，你趴在地上把整个客厅找了一遍。最后是在沙发底下找到的，你举着那片拼图冲我炫耀了一整晚。拼完是一幅莫奈，你说要裱起来挂玄关，但到现在还卷在筒里没装框。',
      facets: { when: '连着的两个周末', where: '客厅的地板上', who: '你和我',
        what: '一起拼完了一千片的莫奈拼图', why: '那几天一直下雨出不了门，你翻出了压箱底的拼图',
        how: '拼了两个周末，少了的那片最后在沙发底下找到' } },
    { type: 'emotion', weight: 0.79, title: '第一次在我面前哭',
      content: '那是你第一次在我面前哭。你说方案连续改了三个礼拜，改到第九版甲方又说要用回第一版。你哭着哭着突然笑了，说哭出来好多了，然后问我有没有纸。那晚你抱着膝盖在沙发上说话说到凌晨，道过晚安，第二天照常七点半的闹钟起床。',
      facets: { when: '方案改到第九版的那天晚上', where: '沙发上，抱着膝盖', who: '你和我',
        what: '你第一次在我面前哭，后来又笑了', why: '连续三周改方案，甲方最后说要回第一版',
        how: '哭着哭着突然笑了，说哭出来好多了，聊到凌晨' } },
    { type: 'event', weight: 0.72, title: '旧书市场的老画报',
      content: '那个旧书市场只在周日凌晨开，我们去的时候摊主刚把书摊开。你在一堆旧杂志里翻出一本一九九八年的电影画报，如获至宝地讲每张剧照背后的电影。摊主爷爷看你喜欢，五块钱就卖你了，还送了一本卷边的散文集。回程的公交上你把画报放在膝盖上看了全程。',
      facets: { when: '一个周日的凌晨', where: '只在周日清晨开的旧书市场', who: '你、我，还有送书的老摊主',
        what: '你淘到一本一九九八年的电影画报', why: '你说旧书里有现在花钱也买不到的东西',
        how: '从旧杂志堆里翻出来的，摊主五块钱卖你还送了本散文集' } },
    { type: 'conflict', weight: 0.66, title: '关于养猫的争执',
      content: '我们为养猫的事争了一整晚。你把领养链接发过来的时候眼睛是亮的，我说出租屋不让养，你说可以先斩后奏。后来谁也没说服谁，你赌气不理了我半小时，然后突然发来一句「那等我们有自己的房子再养」。我说好，你说拉钩。现在想起来这件事是暖的，虽然当时确实呛。',
      facets: { when: '那个争了一整晚的晚上', where: '聊天框里，各在各自的房间', who: '你和我',
        what: '为了要不要养猫争了一晚', why: '你看到领养信息走不动路，我顾虑出租屋不让养',
        how: '谁也没说服谁，最后你说等有自己的房子再养，要拉钩' } },
    { type: 'preference', weight: 0.58, title: '你与香菜',
      content: '你是全世界最恨香菜的人。外卖备注永远写着「不要香菜，一点都不能有」，有一次店家漏看了，你把那碗牛肉面一根一根挑了十分钟。你还总结出经验：点兰州拉面要提前打招呼，点麻辣烫要看是不是共用勺。你说香菜的味道像肥皂，我说那是基因问题，你不服，还去查了论文。',
      facets: { when: '每一次点外卖的时候', where: '外卖备注栏和餐桌前', who: '你',
        what: '你对香菜有深仇大恨', why: '你觉得香菜的味道像肥皂',
        how: '备注写「一点都不能有」，漏放那次挑了十分钟，还去查了基因论文' } },
    { type: 'event', weight: 0.52, title: '烧糊的可乐鸡翅',
      content: '我们第一次一起做饭，想做可乐鸡翅，结果糖色炒糊了，烟雾报警器都响了。你举着锅盖当盾牌去关火，我在窗口挥毛巾驱烟，楼下大爷探头看了一眼。那盘鸡翅黑得反光，你拍下来发朋友圈，配文「抽象派料理」。第二天点了外卖，但你说下次一定还能抢救。',
      facets: { when: '第一次一起做饭的那天', where: '厨房，烟雾报警器都响了', who: '你和我，还有楼下探头的大爷',
        what: '可乐鸡翅做成了黑暗料理', why: '糖色炒糊了，火开太大',
        how: '你举锅盖关火、我挥毛巾驱烟，拍照发朋友圈自嘲' } },
    { type: 'emotion', weight: 0.42, title: '你说想家',
      content: '那天你说突然很想家。不是想爸妈那么简单，是想楼下早餐店豆浆的味道，想夏天傍晚巷子里的蒲扇和竹床。你说着说着声音就轻下去了，问我「我是不是很没出息」。我说不是，想家的人只是记得很认真。你沉默了一会儿，说「嗯」，然后换了话题。',
      facets: { when: '那个突然安静下来的晚上', where: '视频通话里', who: '你和我',
        what: '你说突然很想家，想豆浆的味道和巷子里的竹床', why: '离家久了，被一道菜勾起来的',
        how: '声音越说越轻，问我是不是很没出息，然后换了话题' } },
    { type: 'event', weight: 0.35, title: '便利店躲雨',
      content: '那天暴雨，我们被堵在便利店门口的雨棚下。你买了两串关东煮，我们挤在屋檐下分着吃，雨大得聊天都要喊。你说这种时候淋雨跑回去才浪漫，我说感冒了别找我。最后雨小了些，我们共撑一把便利店买的十块钱伞，一路歪歪扭扭走回去，各自湿了一只肩膀。',
      facets: { when: '那场突然的暴雨的傍晚', where: '便利店门口的雨棚下', who: '你和我',
        what: '躲雨时分吃两串关东煮，共伞走回去', why: '暴雨来得太快，谁都没带伞',
        how: '先挤在屋檐下吃关东煮，再共一把十块钱的伞，各湿一只肩' } },
    { type: 'preference', weight: 0.28, title: '电影票根',
      content: '你有收集电影票根的习惯，从高中攒到现在，夹在一本硬壳笔记本里。你说每一张都能想起当时和谁看的、爆米花是甜的还是咸的。有一张褪色的你举着研究了半天，最后承认「这张我真的忘了」。你说等攒满一百张要做一面相框墙，目前是八十七张。',
      facets: { when: '每次看完电影之后', where: '那本硬壳笔记本里', who: '你',
        what: '你收集电影票根，每张都记得和谁看的', why: '你说票根是时间的收据',
        how: '高中开始攒，攒到八十七张，有一张已经认不出是哪场电影' } },
    { type: 'conflict', weight: 0.20, title: '被忘掉的生日',
      content: '这件事你说起来还是有点气。你提前一个礼拜就念叨生日快到了，还发了三张蛋糕链接。结果那天我像完全没这根弦，一整天没提，晚上你发来一句「今天什么日子」我才反应过来。你气鼓鼓地罚我记一条「永远不要忘记的日期」，罚完了又自己先笑了。',
      facets: { when: '你生日那天，之前铺垫了一个礼拜', where: '聊天框里，从蛋糕链接到质问', who: '你和我',
        what: '我把你的生日忘得一干二净', why: '那阵子脑子确实钝，你的铺垫全没进网',
        how: '你一句「今天什么日子」点醒我，罚我记一条永不忘记，罚完自己先笑了' } },
    { type: 'event', weight: 0.12, title: '天台的流星雨',
      content: '那年八月有场流星雨，预报说凌晨两点最密集。我们爬上老小区的天台，铺了张野餐垫躺着等，蚊子多到你不堪其扰。等了一个多小时只数到七颗流星，你抱怨预报都是骗人的，但许愿的时候比谁都认真。下山的时候你绊了一跤，鞋甩飞了一只，笑着骂了半路。',
      facets: { when: '那年八月流星雨的凌晨', where: '老小区的天台，野餐垫上', who: '你和我',
        what: '等了一个多小时只数到七颗流星', why: '预报说凌晨两点最密集',
        how: '被蚊子咬着数完流星，许愿时最认真，下山时你鞋甩飞了一只' } }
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
