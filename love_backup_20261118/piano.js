/* piano.js — 点击记忆节点时的随机钢琴音（回忆感 / 低音区）。
   纯 Web Audio 合成，零音频资产：基频 + 4 个泛音（轻微失谐）+
   低通滤波器模拟琴体衰减 + 程序生成脉冲响应的混响（空间尾巴）。

   为什么不用音频文件：资产会引入加载/授权/体积成本，而合成音色
   可以按「里层更低八度」这类语义参数动态变化——文件做不到这一点。

   AudioContext 懒创建：浏览器要求用户手势后才能出声，首次点击
   节点正好是手势，此时才 new AudioContext()。

   API：Piano.play(deep)  deep=true → 低一个八度的音池（里记忆更沉）*/
const Piano = (() => {
  'use strict';

  /* ---------- 音池：A 小调五声音阶（无半音碰撞，怎么随机都和谐） ----------
     surface: A2 C3 D3 E3 G3 A3 —— 低音区自带"往事"质感
     deep:    同音阶整体降八度 —— 里记忆沉在更深处 */
  const POOL = {
    surface: [110.00, 130.81, 146.83, 164.81, 196.00, 220.00],
    deep:    [55.00,  65.41,  73.42,  82.41,  98.00,  110.00]
  };

  let ac = null, dry = null, wet = null, master = null;
  let an = null;                          // 频谱抽头：master → analyser（并联，不影响出声）
  let lastPlay = 0;                       // 最近一次击键的 AudioContext 时间（秒）
  let lastIdx = -1;                       // 避免连续两次同一键（重复会显得机械）

  function ensureCtx() {
    if (ac) return true;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain();
      master.gain.value = 0.6;
      master.connect(ac.destination);
      // 频谱可视化抽头：graph.js 的背景频谱条在琴音响起时读这里的数据，
      // 让背景随真实钢琴频谱跳动（fftSize 256 = 128 个频段，够用且省性能）
      an = ac.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.72;    // 频谱自带平滑，视觉上不至于抽搐
      master.connect(an);
      // 干声：直出的琴体部分
      dry = ac.createGain();
      dry.gain.value = 0.55;
      dry.connect(master);
      // 湿声：混响尾巴。脉冲响应不用音频文件——2.8 秒指数衰减的
      // 白噪声本身就是一个"空房间"的冲激响应，谁听都像回忆
      const conv = ac.createConvolver();
      conv.buffer = buildIR(2.8);
      wet = ac.createGain();
      wet.gain.value = 0.45;
      wet.connect(conv);
      conv.connect(master);
      return true;
    } catch (e) {
      console.warn('[Piano] AudioContext 不可用：', e);
      return false;
    }
  }

  // 程序生成混响 IR：双声道白噪声 × 指数衰减包络
  function buildIR(seconds) {
    const len = Math.floor(ac.sampleRate * seconds);
    const ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
    }
    return ir;
  }

  /* 一颗音：多泛音加法合成 + ADSR 包络 + 琴体低通。
     频率越高衰减越快（真实钢琴的物理特性），这里用统一时长近似。 */
  function strike(freq) {
    const t = ac.currentTime;
    const dur = 3.2;
    // 泛音表：[倍频, 音量]。4.01 而非 4 —— 微失谐让音色更"木"更真实
    const HARMONICS = [[1, 1], [2, 0.42], [3, 0.2], [4.01, 0.09]];

    // 琴体低通：先亮后暗——击弦瞬间高频丰富，随后能量向基频收拢
    const body = ac.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.setValueAtTime(Math.min(freq * 9, 6000), t);
    body.frequency.exponentialRampToValueAtTime(freq * 2.2, t + 2.4);
    body.Q.value = 0.4;

    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5, t + 0.012);          // 锤击起音
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);         // 长尾衰减
    env.connect(body);
    body.connect(dry);
    body.connect(wet);

    HARMONICS.forEach(([mul, amp]) => {
      const o = ac.createOscillator();
      o.type = mul === 1 ? 'triangle' : 'sine';   // 基频用三角波补一点厚度
      // 每个泛音 ±0.075% 随机失谐——完全精确的整数倍听起来像电音
      o.frequency.value = freq * mul * (1 + (Math.random() * 0.0015 - 0.00075));
      const og = ac.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(env);
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  }

  function play(deep) {
    if (!ensureCtx()) return;
    if (ac.state === 'suspended') ac.resume();   // iOS 等平台需要手动 resume
    const pool = POOL[deep ? 'deep' : 'surface'];
    let i = Math.floor(Math.random() * pool.length);
    if (i === lastIdx) i = (i + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
    lastIdx = i;
    lastPlay = ac.currentTime;
    strike(pool[i]);
  }

  return { play, getAnalyser: () => an, lastPlayAt: () => lastPlay };
})();
