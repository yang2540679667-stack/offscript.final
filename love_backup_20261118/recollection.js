/* =====================================================================
   recollection.js — "印刷记忆" 背景层
   ---------------------------------------------------------------------
   点击记忆节点 → 由节点正文 + 幸存的六要素组装提示词 → POST /api/generate
   （serve.py 代理 → 通义万相）→ 拿到 AI 图后做「数字像素版画」处理：
   数字像素化重采样 + 字母叠印（fish-1 同款字符映射）+ 油墨颗粒 + 纸纹暗角。

   背景层状态机：
     paper(全透: 像素玻璃视频常驻) → developing(黑色像素不规则侵蚀视频)
     → printing(成品从中心按像素格不规则浮现) → settled(成像+颗粒呼吸)
     → dissolving(alpha 渐隐交还视频) → paper

   调试开关: index.html?mockbg=1  → 不请求 AI，改用本地 assets/memories 底图
             （key 无效 / 断网时整条视觉流程依然可以走通）
   ===================================================================== */
const Recollection = (() => {
  'use strict';

  /* ---------------- 1. 意象词典：中文关键词 → 英文视觉母题 ---------------- */
  const LEXICON = [
    ['两人', 'two blurred silhouettes sitting across a small table'],
    ['对坐', 'two blurred silhouettes sitting across a small table'],
    ['拥抱', 'two soft figures merging into one blurred shape'],
    ['牵手', 'two hands almost touching, soft blur'],
    ['雨',   'rain streaming down a window at night, blurred city lights bleeding through wet glass'],
    ['伞',   'a closed umbrella dripping by a door'],
    ['夜',   'dark night outside a single lit window'],
    ['窗',   'a window with soft daylight through sheer curtains'],
    ['床',   'rumpled white bed sheets, a faint human impression left in the fabric'],
    ['被',   'rumpled white bed sheets, a faint human impression left in the fabric'],
    ['枕',   'a pillow with a shallow dent in the middle'],
    ['椅',   'an empty wooden chair pushed back from a table'],
    ['桌',   'a small worn wooden table in a dim room'],
    ['信',   'a handwritten letter on a dark wooden table, ink bleeding into paper'],
    ['字',   'faint handwriting fading into paper fibers'],
    ['写',   'a pen resting on an unfinished letter'],
    ['街',   'an empty street in fog, one street lamp glowing, wet asphalt reflecting light'],
    ['路',   'a long empty road dissolving into mist'],
    ['站',   'an empty train platform at dusk, lights receding'],
    ['车',   'a departing bus dissolving into taillight glow'],
    ['灯',   'a single warm table lamp glowing in a dim room'],
    ['手',   'a single hand reaching into warm window light'],
    ['饭',   'a half-finished meal on a small table, steam fading'],
    ['菜',   'a half-finished meal on a small table, steam fading'],
    ['茶',   'a cooling cup of tea, steam already gone'],
    ['咖啡', 'a coffee ring stain on an old wooden table'],
    ['酒',   'a half-empty glass on a table, ring stain on the wood'],
    ['花',   'wilted flowers in a glass vase by a window'],
    ['海',   'a calm dark sea under a pale sky'],
    ['水',   'still water with slow ripples'],
    ['河',   'a river surface catching the last grey light'],
    ['星',   'faint stars behind thin moving clouds'],
    ['月',   'a moon veiled by thin clouds'],
    ['猫',   'a blurred pet silhouette resting by a window'],
    ['狗',   'a blurred dog shape waiting at a doorway'],
    ['电话', 'an old phone lying face down on a table'],
    ['手机', 'a phone screen glowing faintly in the dark, message unread'],
    ['哭',   'a rain-streaked mirror, condensation blurring the reflection'],
    ['泪',   'a rain-streaked mirror, condensation blurring the reflection'],
    ['笑',   'soft warm bokeh lights, gentle and out of reach'],
    ['离开', 'an empty doorway, a coat missing from its hook'],
    ['走',   'footprints crossing a wet floor, going out of frame'],
    ['别',   'a suitcase standing by an open door'],
    ['行李', 'a suitcase standing by an open door'],
    ['门',   'a slightly open door, pale light spilling through'],
    ['照片', 'an old photograph lying face down on a table'],
    ['相册', 'an old photograph lying face down on a table'],
    ['书',   'an open book face-down, pages slowly curling'],
    ['钥匙', 'a set of keys on the table by the door'],
    ['药',   'a small pill bottle on a nightstand, label turned away'],
    ['医院', 'a hospital corridor in pale green light'],
    ['雪',   'snow falling past a window, streetlight glow'],
    ['树',   'blurred trees in morning fog'],
    ['森林', 'blurred trees in morning fog'],
    ['孩',   'a small blurred toy on the floor'],
    ['婴儿', 'a small blurred toy on the floor'],
    ['生日', 'a single candle, smoke curling upward'],
    ['蜡',   'a single candle, smoke curling upward'],
    ['天空', 'a vast grey sky with one distant bird'],
    ['云',   'slow grey clouds over a low rooftop'],
    ['伤',   'a cracked ceramic bowl on the floor'],
    ['痛',   'a cracked ceramic bowl on the floor'],
    ['争吵', 'two chairs slightly turned away from each other'],
    ['冷战', 'a cold kitchen, no one at the table'],
    ['等',   'a chair facing a closed door'],
  ];

  /* 记忆类型 → 画面基调 */
  const TYPE_TONE = {
    event:    'warm dim interior, intimate atmosphere',
    pref:     'quiet still life, gentle soft daylight',
    emotion:  'hazy warm-melancholic atmosphere, color bleeding softly',
    conflict: 'cold blue-grey light, distant and silent',
  };
  /* 意象都没命中时的兜底画面（按类型给一张"氛围空镜"） */
  const TYPE_FALLBACK = {
    event:    'a dim room with a warm lamp, chairs facing each other',
    pref:     'soft objects on a shelf, late afternoon light',
    emotion:  'abstract soft bokeh color field, warm and cool tones blending',
    conflict: 'a cold empty room, curtain half open',
  };

  /* ---------------- 1.5 事件六要素：记忆细节与侵蚀阶梯 ----------------
     节点的 facets = { when, where, who, what, why, how }（何时/何地/何人/
     何事/何因/何果）。记忆度越低，要素按「何因→何果→何时→何地→何人→
     何事」的顺序被逐个抹去；生图提示词只用还"记得"的要素——记得越多，
     画面越具体、越不会和其他记忆撞脸；记得越少，画面越空、越像消散。 */
  const FACET_DEFS = [
    ['why',   { zh: '何因', en: 'Cause' }],
    ['how',   { zh: '何果', en: 'Outcome' }],
    ['when',  { zh: '何时', en: 'When' }],
    ['where', { zh: '何地', en: 'Where' }],
    ['who',   { zh: '何人', en: 'Who' }],
    ['what',  { zh: '何事', en: 'What' }],
  ];
  /* 记忆度 → 幸存要素个数（阶梯：每跌过一档就再抹掉一个） */
  function facetCount(w) {
    if (w >= 0.88) return 6;
    if (w >= 0.70) return 5;
    if (w >= 0.52) return 4;
    if (w >= 0.35) return 3;
    if (w >= 0.20) return 2;
    if (w >= 0.08) return 1;
    return 0;
  }
  /** 记忆 → 六要素视图。lang: 'zh'|'en'；被抹去/不存在的要素 lost=true */
  function facetView(m, lang) {
    const w = typeof m.weight === 'number' ? m.weight : 1;
    const cut = FACET_DEFS.length - facetCount(w);        // 前 cut 个先被抹去
    return FACET_DEFS.map(([key, lab], i) => {
      const raw = (m.facets && m.facets[key]) || (key === 'what' ? m.content : '');
      const gone = i < cut || !raw;
      return { key, label: lab[lang] || lab.zh, value: gone ? '' : raw, lost: gone };
    });
  }

  /** 节点记忆 → 完整提示词（纯函数）。六要素越全，画面细节越独特。 */
  function buildPrompt(m) {
    const motifs = [];
    const push = s => { if (s && motifs.indexOf(s) === -1) motifs.push(s); };
    // 幸存的六要素逐个过意象词典；词典覆盖不到的细节原文交给模型（wanx 中文友好）
    facetView(m, 'zh').forEach(f => {
      if (f.lost || !f.value) return;
      let hit = 0;
      LEXICON.forEach(([zh, en]) => {
        if (f.value.indexOf(zh) !== -1) { push(en); hit++; }
      });
      if (!hit && f.key !== 'what') push(f.value.slice(0, 24));   // 具体细节直接入词
    });
    if (!motifs.length) motifs.push(TYPE_FALLBACK[m.type] || TYPE_FALLBACK.event);

    const tone = TYPE_TONE[m.type] || TYPE_TONE.event;
    const parts = motifs.slice(0, 7).concat(tone);

    // 权重低 → 画面更接近消散；deep（里记忆）→ 更暗、埋得更深
    if (typeof m.weight === 'number' && m.weight < 0.4) parts.push('almost erased, heavily dissolved, barely visible');
    if (m.deep === true) parts.push('deeply buried, obscure, sinking into darkness');

    return parts.join(', ') +
      ', extremely out-of-focus 35mm film still, heavy film grain, low contrast, ' +
      'desaturated, dreamlike faded memory, soft bokeh, dissolving edges, ' +
      'no text, no watermark, no sharp edges';
  }

  /* ---------------- 2. 取图：代理 / mock ---------------- */
  const MOCK = /mockbg=1/.test(location.search);
  const MOCK_POOL = [
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-40-36.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-40-54.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-41-09.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-41-24.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-41-39.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-41-52.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-42-05.png',
    'assets/memories/Extremely_out_of_focus_35mm_fi_2026-11-18T07-42-19.png',
  ];
  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function loadImage(src) {
    return new Promise((ok, bad) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => bad(new Error('image load failed: ' + src));
      img.src = src;
    });
  }

  async function fetchImage(m) {
    if (MOCK) {
      await new Promise(r => setTimeout(r, 1500));           // 模拟生成延迟，让显影动画可被看见
      return loadImage(MOCK_POOL[hashStr(m.id) % MOCK_POOL.length]);
    }
    const res = await fetch('api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: buildPrompt(m), seed: hashStr(m.id) % 100000 }),
    });
    if (!res.ok) {
      let msg = 'http ' + res.status;
      try { msg = (await res.json()).error || msg; } catch (e) {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    return loadImage(URL.createObjectURL(blob));
  }

  /* ---------------- 3. 版画管线：AI 原图 → 独幅版画 ---------------- */
  const OUT_W = 1280, OUT_H = 720;
  const work = document.createElement('canvas');            // 版画成品(静帧)
  work.width = OUT_W; work.height = OUT_H;
  const wctx = work.getContext('2d');

  const noiseTile = document.createElement('canvas');       // 油墨颗粒贴图
  noiseTile.width = noiseTile.height = 192;
  (() => {
    const c = noiseTile.getContext('2d');
    const d = c.createImageData(192, 192);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = 90 + Math.random() * 120 | 0;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
      d.data[i + 3] = 255;
    }
    c.putImageData(d, 0, 0);
  })();

  const mosaic = document.createElement('canvas');          // 数字像素化缓冲

  /** 把 AI 原图处理成"印好的一版"：
      调色 → 狭缝错位 → 轻晕染 → 数字像素化 → 纸底压印 → 颗粒 → 暗角 */
  function makePlate(img) {
    // 3.1 cover-crop 铺满 + 版画调色（降饱和/压对比/暖纸倾向/微糊掉 AI 锐边）
    wctx.clearRect(0, 0, OUT_W, OUT_H);
    const s = Math.max(OUT_W / img.width, OUT_H / img.height);
    const dw = img.width * s, dh = img.height * s;
    wctx.filter = 'grayscale(0.3) contrast(0.82) brightness(1.04) sepia(0.22) blur(1.2px)';
    wctx.drawImage(img, (OUT_W - dw) / 2, (OUT_H - dh) / 2, dw, dh);
    wctx.filter = 'none';

    // 3.2 狭缝错位：按横条带重绘，每条带一个缓慢起伏的横向偏移（版画湿印感）
    const STRIP = 6;
    for (let y = 0; y < OUT_H; y += STRIP) {
      const off = Math.sin(y * 0.021) * 9 + Math.sin(y * 0.007 + 1.7) * 5;
      if (off) {
        wctx.drawImage(work, 0, y, OUT_W, STRIP, off, y, OUT_W, STRIP);
        wctx.drawImage(work, 0, y, OUT_W, STRIP, off - Math.sign(off) * OUT_W, y, OUT_W, STRIP);
      }
    }

    // 3.3 条带接缝轻晕染：整幅模糊低透明度回贴一次，缝合 + 更像湿印
    wctx.globalAlpha = 0.45;
    wctx.filter = 'blur(2px)';
    wctx.drawImage(work, 0, 0);
    wctx.filter = 'none';
    wctx.globalAlpha = 1;

    // 3.4 数字像素化：整幅按像素块重采样（重度版 PX=12，贴近 fish-1 的颗粒密度）
    const PX = 12;                                         // 像素块边长(px)
    mosaic.width = Math.ceil(OUT_W / PX);
    mosaic.height = Math.ceil(OUT_H / PX);
    const mctx = mosaic.getContext('2d', { willReadFrequently: true });
    mctx.imageSmoothingEnabled = true;                     // 缩小时取平均，块色更柔
    mctx.clearRect(0, 0, mosaic.width, mosaic.height);
    mctx.drawImage(work, 0, 0, mosaic.width, mosaic.height);
    wctx.imageSmoothingEnabled = false;                    // 放大禁用平滑 → 硬边像素块
    wctx.drawImage(mosaic, 0, 0, mosaic.width, mosaic.height, 0, 0, OUT_W, OUT_H);
    wctx.imageSmoothingEnabled = true;

    // 3.5 字母叠印：按每个像素格的亮度映射字符（与 fish-1 同一字符集与配色），
    //     深格画深色字母、亮格画米白字母，版画与像素玻璃视频共用同一套"字母像素"语言
    const CHARS = '@#8XS%o:· ';
    let lum = null;
    try { lum = mctx.getImageData(0, 0, mosaic.width, mosaic.height).data; } catch (e) { /* 跨域受限时跳过 */ }
    if (lum) {
      wctx.font = 'bold ' + Math.round(PX * 0.66) + 'px monospace';
      wctx.textAlign = 'center';
      wctx.textBaseline = 'middle';
      for (let gy = 0; gy < mosaic.height; gy++) {
        for (let gx = 0; gx < mosaic.width; gx++) {
          const i = (gy * mosaic.width + gx) * 4;
          const l = 0.2126 * lum[i] + 0.7152 * lum[i + 1] + 0.0722 * lum[i + 2];
          const ch = CHARS[Math.min(CHARS.length - 1, Math.floor(l / 256 * CHARS.length))];
          if (ch === ' ') continue;                        // 最亮格留白，图透出来
          wctx.fillStyle = l > 130 ? 'rgba(20,25,24,.55)' : 'rgba(255,250,235,.62)';
          wctx.fillText(ch, gx * PX + PX / 2, gy * PX + PX / 2 + 1);
        }
      }
      wctx.textAlign = 'start';
      wctx.textBaseline = 'alphabetic';
    }

    // 3.6 纸底压印：暖纸色以 multiply 揉进画面
    wctx.globalCompositeOperation = 'multiply';
    const paperTint = wctx.createLinearGradient(0, 0, OUT_W, OUT_H);
    paperTint.addColorStop(0, '#e8ddc8');
    paperTint.addColorStop(1, '#cdbfa4');
    wctx.fillStyle = paperTint;
    wctx.fillRect(0, 0, OUT_W, OUT_H);
    wctx.globalCompositeOperation = 'source-over';

    // 3.7 油墨颗粒
    wctx.globalAlpha = 0.10;
    wctx.globalCompositeOperation = 'overlay';
    for (let x = 0; x < OUT_W; x += 192) for (let yy = 0; yy < OUT_H; yy += 192) wctx.drawImage(noiseTile, x, yy);
    wctx.globalAlpha = 1;
    wctx.globalCompositeOperation = 'source-over';

    // 3.8 纸纹暗角
    const vg = wctx.createRadialGradient(OUT_W / 2, OUT_H / 2, OUT_H * 0.35, OUT_W / 2, OUT_H / 2, OUT_H * 0.85);
    vg.addColorStop(0, 'rgba(30,24,16,0)');
    vg.addColorStop(1, 'rgba(30,24,16,0.5)');
    wctx.fillStyle = vg;
    wctx.fillRect(0, 0, OUT_W, OUT_H);
    return work;
  }

  /* ---------------- 4. 背景层与状态机 ---------------- */
  let canvas, ctx, raf = 0;
  let state = 'paper';            // paper | developing | printing | settled | dissolving
  let plate = null;               // 当前/下一版的印刷成品
  let devStart = 0, printStart = 0, dissolveStart = 0;
  let devToken = 0;               // 显影令牌：旧请求回来时若已切走则丢弃

  /* 像素侵蚀/浮现的格子参数 */
  const CELL = 26;                // 格子边长(px)
  const ERODE_DUR = 2.4;          // 视频被黑像素完全吞没所需秒数
  const REVEAL_DUR = 3.4;         // 成品从中心浮现所需秒数
  const ERODE_INK = '#0b0a0b';    // 侵蚀墨色（近黑）
  let cells = [], erodeOrder = [], revealOrder = [];

  /** 按当前画布尺寸铺格子，并生成两条顺序：
      侵蚀序 = 完全打乱（不规则吞没）；浮现序 = 中心距离 + 随机抖动（不规则地从中间出现） */
  function buildCells() {
    const W = canvas.width, H = canvas.height;
    const cols = Math.max(2, Math.round(W / CELL)), rows = Math.max(2, Math.round(H / CELL));
    cells = [];
    for (let ry = 0; ry < rows; ry++)
      for (let cx = 0; cx < cols; cx++)
        cells.push({ cx, cy: ry,
          x: cx * W / cols, y: ry * H / rows, w: W / cols, h: H / rows,
          sx: cx * OUT_W / cols, sy: ry * OUT_H / rows, sw: OUT_W / cols, sh: OUT_H / rows });
    erodeOrder = cells.slice();
    for (let i = erodeOrder.length - 1; i > 0; i--) {
      const j = Math.random() * (i + 1) | 0;
      const t = erodeOrder[i]; erodeOrder[i] = erodeOrder[j]; erodeOrder[j] = t;
    }
    const mx = (cols - 1) / 2, my = (rows - 1) / 2;
    revealOrder = cells.slice().sort((a, b) =>
      (Math.hypot(a.cx - mx, a.cy - my) + Math.random() * 2.4) -
      (Math.hypot(b.cx - mx, b.cy - my) + Math.random() * 2.4));
  }

  function drawNoiseTiled(offset) {
    const n = canvas.width / 192 + 2, m = canvas.height / 192 + 2;
    for (let x = -192; x < n * 192; x += 192)
      for (let y = -192; y < m * 192; y += 192)
        ctx.drawImage(noiseTile, x + (offset || 0), y);
  }

  /** 显影中：像素玻璃视频被黑色像素不规则地逐渐侵蚀（无扫描、无纸底） */
  function drawDeveloping(now) {
    const el = (now - devStart) / 1000;
    const p = Math.min(el / ERODE_DUR, 1);
    ctx.clearRect(0, 0, canvas.width, canvas.height);   // 先全透：视频仍可见
    ctx.fillStyle = ERODE_INK;
    const n = Math.floor(erodeOrder.length * p);
    for (let i = 0; i < n; i++) {
      const c = erodeOrder[i];
      const j = (i * 7) % 3;                            // 固定毛边：块尺寸带点参差
      ctx.fillRect(c.x - j * 0.5, c.y - j * 0.5, c.w + 1 + j, c.h + 1 + j);
    }
    if (p >= 1) ctx.fillRect(0, 0, canvas.width, canvas.height);  // 吞没完成，补满缝隙
  }

  /** 印刷中：黑色侵蚀底上，成品从画面中间按像素格不规则地慢慢浮现 */
  function drawPrinting(now) {
    const el = (now - printStart) / 1000;
    const p = Math.min(el / REVEAL_DUR, 1);
    const ease = 1 - Math.pow(1 - p, 2.2);              // 先快后慢的浮现节奏
    ctx.fillStyle = ERODE_INK;
    ctx.fillRect(0, 0, canvas.width, canvas.height);    // 侵蚀底仍在
    const n = Math.floor(revealOrder.length * ease);
    for (let i = 0; i < n; i++) {
      const c = revealOrder[i];
      ctx.drawImage(plate, c.sx, c.sy, c.sw, c.sh, c.x, c.y, c.w + 1, c.h + 1);
    }
    if (p >= 1) state = 'settled';
  }

  function drawSettled(now) {
    ctx.drawImage(plate, 0, 0, OUT_W, OUT_H, 0, 0, canvas.width, canvas.height);
    // 成像后仍有极缓的颗粒呼吸，让纸面是"活"的
    if ((now / 500 | 0) % 2 === 0) {
      ctx.globalAlpha = 0.04;
      ctx.globalCompositeOperation = 'overlay';
      drawNoiseTiled(0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawDissolving(now) {
    const el = (now - dissolveStart) / 1000;
    const p = Math.min(el / 1.6, 1);
    // 成品 alpha 渐隐 + 颗粒腐蚀，玻璃视频从底下渐渐透回
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(plate, 0, 0, OUT_W, OUT_H, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = (1 - p) * 0.5;
    drawNoiseTiled(Math.floor(el * 6) % 2 * 96);
    ctx.globalAlpha = 1;
    if (p >= 1) { state = 'paper'; plate = null; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }

  function loop(now) {
    raf = 0;
    if (state === 'paper') return;                        // 纸底态不占 rAF
    switch (state) {
      case 'developing': drawDeveloping(now); break;
      case 'printing':   drawPrinting(now);   break;
      case 'settled':    drawSettled(now);    break;
      case 'dissolving': drawDissolving(now); break;
    }
    raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf && state !== 'paper') raf = requestAnimationFrame(loop); }

  function resize() {
    canvas.width = Math.floor(innerWidth / 2) * 2;        // 保持偶数宽避免条带裂缝
    canvas.height = Math.floor(innerHeight / 2) * 2;
    if (state === 'developing' || state === 'printing') buildCells();   // 格子随尺寸重铺
    if (state === 'developing') drawDeveloping(performance.now());
    else if (state === 'printing') drawPrinting(performance.now());
    else if (state === 'settled') drawSettled(performance.now());
    else if (state === 'dissolving') drawDissolving(performance.now());
    else ctx.clearRect(0, 0, canvas.width, canvas.height);              // paper：全透露出像素玻璃
  }

  /* ---------------- 5. 对外动作 ---------------- */
  /** 点了记忆节点：黑像素开始侵蚀 → 请求生成 → 到图则从中心浮现 */
  async function print(m) {
    if (!m) return;
    const token = ++devToken;
    devStart = printStart = performance.now();
    buildCells();
    state = 'developing';
    kick();
    try {
      const img = await fetchImage(m);
      if (token !== devToken) return;                     // 期间用户点了别的节点/空白
      plate = makePlate(img);
      state = 'printing';
      printStart = performance.now();
      kick();
    } catch (err) {
      if (token !== devToken) return;
      console.warn('[recollection] 生成失败 →', err.message);
      toast('回忆显影失败：' + (String(err.message || err).slice(0, 80)));
      dissolve();
    }
  }

  /** 点了空白/关闭弹窗：溶解回纸底 */
  function dissolve() {
    devToken++;                                           // 作废在途请求
    if (state === 'paper' || !plate) { state = 'paper'; return; }
    state = 'dissolving';
    dissolveStart = performance.now();
    kick();
  }

  /* ---------------- 6. 轻提示 ---------------- */
  let toastEl = 0, toastTimer = 0;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);' +
        'z-index:99;padding:6px 14px;background:#1c1917e6;color:#d8cdb4;font-size:12px;' +
        'border-radius:3px;pointer-events:none;transition:opacity .4s;opacity:0;letter-spacing:.05em';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, 3200);
  }

  /* ---------------- 7. 启动 ---------------- */
  function init() {
    canvas = document.createElement('canvas');
    canvas.id = 'recollection-layer';
    // 紧跟在视频 iframe 后插入：z-index 相同(0)，DOM 靠后自然盖住它
    const fish = document.getElementById('fish-background');
    fish.parentNode.insertBefore(canvas, fish.nextSibling);
    ctx = canvas.getContext('2d');
    // 像素玻璃视频保留为常驻底：纸底态画布全透明，原样透出，随时被版画盖上
    addEventListener('resize', resize);
    resize();
  }

  return { init, print, dissolve, buildPrompt, facetView, isMock: () => MOCK };
})();
