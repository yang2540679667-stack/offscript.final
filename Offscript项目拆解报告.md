# Offscript — 基于记忆网络的 AI 陪伴系统
# Offscript — An AI Companion Built on a Memory Network

*课程设计 / 毕业设计项目拆解报告（中英双语对照）*
*Project Breakdown Report for Course / Graduation Design (Bilingual: Chinese–English)*

---

## 1. 背景：为什么做这个项目
## 1. Background: Why This Project Exists

**中文**：当前的 AI 聊天产品有一个共同缺陷——**没有真正的记忆**。对话历史只是被原样塞进上下文窗口，既不会淡忘，也不会沉淀。这带来了两个问题：一是上下文窗口有限，历史迟早被截断；二是"永不遗忘"反而不像人。人类记忆的核心特征恰恰是：**会被筛选、会随时间褪色、重要的会沉入深处成为性格的一部分**。

Offscript 的目标就是把"遗忘"变成一个可计算、可交互的系统：一个由记忆网络构成的 AI 伴侣，她会忘记，也会被珍惜。每一段对话都会转化为记忆节点，随真实时间指数褪色；被反复唤起或与多条同主题记忆相连的记忆会"沉入"里层，成为她的性格底座。用户可以挽留一段正在消失的记忆，也可以主动抹除一段——每一次操作都会真实地改变她之后的言行。

**English**: Current AI chat products share one common flaw — **no genuine memory**. Conversation history is simply stuffed into the context window verbatim: it never fades, never settles. This causes two problems: context windows are finite, so history is eventually truncated; and "never forgetting" is, paradoxically, inhuman. The defining traits of human memory are exactly the opposite: **it filters aggressively, fades with time, and sinks what matters into the deep, where it becomes part of character**.

Offscript turns "forgetting" into a computable, interactive system: an AI companion woven from a memory network — she forgets, and she is worth treasuring. Every conversation becomes memory nodes that decay exponentially in real time; memories recalled repeatedly, or tightly linked by topic, "sink" into a deep layer and become the bedrock of her personality. The user can hold on to a fading memory, or erase one deliberately — and every action genuinely changes what she says and does afterwards.

---

## 2. 系统架构
## 2. System Architecture

**中文**：项目是**纯前端单页应用，零后端**，共四个模块 + 一个测试脚本，全部以 IIFE 模块模式封装（闭包隔离内部状态，只暴露公开方法）。加载顺序与职责如下：

| 顺序 | 文件 | 职责 | 关键全局对象 |
|---|---|---|---|
| 1 | `engine.js` | 记忆引擎：状态持久化、显著性评分、相似度、编码、衰减、沉入、摩擦事件 | `Engine` |
| 2 | `graph.js` | Canvas 2D 记忆网络可视化：力导向布局、逐节点景深模糊、交互 | `Graph` |
| 3 | `dialogue.js` | 对话层：云端 LLM 调用、离线剧本兜底、记忆归档员、沉入判定钩子 | `Dialogue` |
| 4 | `index.html` | UI 主体：三栏布局、i18n、主题系统、聊天交互、模态框、10 秒衰减循环 | 内联脚本 |
| 5 | `test-deep.js` | 测试面板（TEST 按钮）+ 控制台 API `MemTest` / `DeepTest` | `MemTest`/`DeepTest` |

**English**: The project is a **pure front-end single-page application with zero back-end**, consisting of four modules plus one test script, all encapsulated as IIFE modules (closure-isolated internals, only public methods exposed). Loading order and responsibilities:

| # | File | Responsibility | Global Object |
|---|---|---|---|
| 1 | `engine.js` | Memory engine: persistence, salience scoring, similarity, encoding, decay, sinking, friction events | `Engine` |
| 2 | `graph.js` | Canvas 2D memory-network visualization: force-directed layout, per-node depth-of-field blur, interaction | `Graph` |
| 3 | `dialogue.js` | Conversation layer: cloud LLM calls, offline script fallback, memory archivist, sinking judge hook | `Dialogue` |
| 4 | `index.html` | UI main body: three-column layout, i18n, theming, chat interaction, modals, 10-second decay loop | inline script |
| 5 | `test-deep.js` | Test panel (TEST button) + console APIs `MemTest` / `DeepTest` | `MemTest`/`DeepTest` |

**模块通信方式**：不引入事件总线，而是**回调注入**——`Graph.init(canvas, () => Engine.state.memories, showNodePop)` 把数据 getter 和点击回调直接传给渲染层；`Engine.setDeepJudge(fn)` 由 dialogue.js 在加载时注册异步判定钩子。UI 层通过 `const S = Engine.state` 直接持有状态引用，每 10 秒由 `setInterval` 驱动一轮衰减结算与界面刷新。这个选择让依赖方向始终保持单向清晰：**UI → Engine / Dialogue → Engine**，渲染层完全不认识对话层。

**Module communication**: no event bus — instead, **callback injection**: `Graph.init(canvas, () => Engine.state.memories, showNodePop)` passes the data getter and click callback straight into the renderer; `Engine.setDeepJudge(fn)` lets dialogue.js register an async judge hook at load time. The UI layer holds a direct reference via `const S = Engine.state`, and a `setInterval` drives one decay settlement + UI refresh every 10 seconds. This keeps dependency direction strictly one-way and clear: **UI → Engine / Dialogue → Engine**, with the renderer never knowing about the conversation layer.

---

## 3. 记忆数据模型
## 3. The Memory Data Model

**中文**：所有记忆存放在同一个数组 `state.memories` 中，每个节点：

```
{ id, content, type, weight, born, lastRecall, links[], lost, deep, lit, lowHs }
```

| 字段 | 含义 |
|---|---|
| `type` | 四类：event（经历）/ preference（偏好）/ emotion（情绪）/ conflict（争执） |
| `weight` | **清晰度** 0~1，核心字段：决定说话内容、节点大小、模糊程度 |
| `links[]` | 关联的其他记忆 id（图上的边） |
| `deep` / `lit` | 是否已沉入里记忆 / 被唤起（点亮）的次数 |
| `lost` | 软删除标记（主动遗忘或深层去重） |
| `lowHs` | 清晰度跌破阈值后累计停留的小时数（低位删除计时器） |

**English**: All memories live in one array `state.memories`; each node:

```
{ id, content, type, weight, born, lastRecall, links[], lost, deep, lit, lowHs }
```

| Field | Meaning |
|---|---|
| `type` | Four kinds: event / preference / emotion / conflict |
| `weight` | **Clarity** 0–1, the core field: it drives speech content, node size, and blur amount |
| `links[]` | IDs of related memories (edges in the graph) |
| `deep` / `lit` | Whether it has sunk into the deep layer / how many times it has been recalled |
| `lost` | Soft-delete flag (deliberate erasure or deep-layer dedup) |
| `lowHs` | Hours accumulated below the clarity threshold (the low-weight deletion timer) |

---

## 4. 核心模块逻辑
## 4. Core Module Logic

### 4.1 记忆编码：显著性过滤（engine.js）
### 4.1 Memory Encoding: Salience Filtering (engine.js)

**中文**：不是每句话都值得记住。编码流水线分三道闸：

1. **词法统计** `noteText()`：分词后维护一个持久词频表 `state.lexicon` + 最近 5 轮滚动窗口。中文按虚词字符切分候选词，英文去停用词。
2. **显著性评分** `salience()`：`novelty×0.45 + topicScore(≤0.3) + 情绪词命中×0.25 + 长文本加分 + "我们"加分`。novelty 衡量词语在共同历史中的稀有度（首次出现 = 1），topicScore 衡量最近几轮的持续话题。寒暄的得分接近 0。
3. **双闸门**：得分 < 0.35 直接过滤；即使过关，也只以 `0.45 + sal×0.5` 的**概率**编码——模拟"人也不会把每件重要的事都记牢"。

重复内容不产生新节点：`similarity > 0.55` 视为同一记忆，改为加固原节点（weight +0.12）——对应心理学中的记忆**再巩固**。

**English**: Not every sentence deserves to be remembered. The encoding pipeline has three gates:

1. **Lexical statistics** `noteText()`: maintains a persistent term-frequency table `state.lexicon` plus a rolling 5-turn window. Chinese candidates are chunked at function-word boundaries; English drops stopwords.
2. **Salience scoring** `salience()`: `novelty×0.45 + topicScore(≤0.3) + emotional-keyword hits×0.25 + length bonus + "we" bonus`. Novelty measures how rare a term is across shared history (first occurrence = 1); topicScore measures the live topic across recent turns. Small talk scores ~0.
3. **Double gate**: scores below 0.35 are filtered out; even a passing turn is only encoded with **probability** `0.45 + sal×0.5` — mirroring that humans do not firmly memorize everything important either.

Repeated content never spawns a new node: `similarity > 0.55` counts as the same memory and instead reinforces the original (weight +0.12) — corresponding to memory **reconsolidation** in psychology.

**相似度算法**：文本转小写去标点后切成**字符 bigram 集合**，相似度 = 交集大小 ÷ 较小集合大小（containment 系数）。

**Similarity algorithm**: text is lowercased, stripped of punctuation, and cut into a **character-bigram set**; similarity = |intersection| ÷ |smaller set| (containment coefficient).

### 4.2 时间与遗忘：真实时间戳衰减（engine.js）
### 4.2 Time & Forgetting: Real-Timestamp Decay (engine.js)

**中文**：衰减不靠模拟时钟，而是**回溯真实时间戳**。每 10 秒结算一次：

```
hours = (now − decayTs) / 3600000          （封顶一年，防止离线半年后一次清空）
λ = (1 − retention) × 0.013 × speed × hours
weight = max(0.03, weight × e^(−λ))        指数衰减
```

- `emotion / conflict` 类记忆 λ×0.5——情绪记忆更难忘记；
- `deep`（里记忆）λ÷12——沉入深处的记忆褪色速度是表层的 1/12；
- `speed` 是用户可调的遗忘速率（0 = 时间冻结，最高 240×），`decayTs` 每次结算都刷新，避免解冻后倒扣；
- **低位删除**：weight < 0.05 开始累计 `lowHs`，表记忆满 72h、里记忆满 864h 直接从数组移除；恢复到阈值以上计时清零。解决了旧机制中节点永远躺在 0.03 地板上越积越多的问题。

**关键设计**：关掉页面，遗忘仍在发生。下次打开时 `load()` 会用 `decayTs` 补结算离线期间的衰减——"她不记得了"这件事是真实的，不是剧本。

**English**: Decay does not rely on a simulated clock — it **backtracks real timestamps**, settled every 10 seconds:

```
hours = (now − decayTs) / 3600000          (capped at one year)
λ = (1 − retention) × 0.013 × speed × hours
weight = max(0.03, weight × e^(−λ))        exponential decay
```

- `emotion / conflict` memories get λ×0.5 — emotional memories linger;
- `deep` memories get λ÷12 — sunk memories fade at 1/12 the surface rate;
- `speed` is a user-adjustable decay rate (0 = frozen time, up to 240×); `decayTs` refreshes on every settlement so unfreezing never back-charges;
- **Low-weight purge**: below weight 0.05 a timer `lowHs` accumulates; surface memories are deleted after 72h, deep after 864h; recovering above the threshold resets it. This fixed the old problem of nodes piling up forever on the 0.03 floor.

**Key design**: close the page, and forgetting still happens. On the next visit `load()` settles the offline decay from `decayTs` — "she no longer remembers" is real, not scripted.

### 4.3 里记忆：记忆巩固（engine.js）
### 4.3 Deep Memory: Consolidation (engine.js)

**中文**：里记忆不是另一张表，而是同一数组上的 `deep` 标记，通过**双通道**沉入：

1. **点亮通道**：`recall()` 中 `lit ≥ 3` → 沉入（被反复唤起的记忆）；
2. **关联通道**：`assessAssociations()` 对每个新节点判定同主题记忆——优先调用注册的 AI 判定器（LLM 只输出同主题 id 的 JSON 数组），失败或无 key 时降级为词面兜底（similarity > 0.45）；标记数 ≥ 3 即沉入，并双向建边。

沉入前做**深层去重**：与已有 deep 节点相似度 > 0.55 则不产生新沉入，而是激活原节点并合并连线，新节点标记 lost。正常沉入则 `deep=true`、weight 提到 ≥0.85（巩固强化痕迹），写入摩擦记录"沉淀"。

里记忆在系统各处被**结构性豁免**：`weakest()`（坦白遗忘的候选池）、摩擦事件、prompt 记忆清单都不含 deep 节点——它已从"近期经历"变成了"人格底座"。

**English**: The deep layer is not a separate table — it is a `deep` flag on the same array, reached through **two channels**:

1. **Recall channel**: in `recall()`, `lit ≥ 3` → sink (memories recalled again and again);
2. **Association channel**: `assessAssociations()` judges each new node against existing memories — preferring the registered AI judge (the LLM outputs only a JSON array of same-topic ids), falling back to lexical overlap (similarity > 0.45) when no key exists or the call fails; ≥3 marks → sink, with edges created in both directions.

**Deep-layer dedup** runs before sinking: similarity > 0.55 against an existing deep node does not create a new sunk node — it reactivates the original, merges links, and marks the newcomer `lost`. A normal sink sets `deep=true` and raises weight to ≥0.85 (consolidation strengthens the trace), logged as "sank".

Deep memories are **structurally exempted** everywhere: `weakest()` (the confession-of-forgetting pool), friction events, and the prompt's memory list all exclude deep nodes — they have turned from "recent experience" into "the bedrock of personality".

### 4.4 对话层：从信息源头制造模糊（dialogue.js）
### 4.4 Conversation Layer: Fuzziness at the Source (dialogue.js)

**中文**：`Dialogue.send()` 主流程：抽取摩擦事件 → 组装 system prompt → 云端调用（OpenAI 兼容接口，兼容 Kimi 思考模型特殊参数）或离线剧本兜底 → 净化回复 → 入档。三个关键设计：

1. **尾部风化**：构建记忆清单时，weight < 0.4 的记忆原文被物理截短——`content.slice(0, length×(0.25+weight))+'……'`，并附三档说明（≥0.8 可自然引用 / 0.4~0.8 叮嘱恍惚 / <0.4 只许提碎片）。**模糊不是靠恳求模型"装健忘"，而是让模型物理上拿不到缺失的细节**——拿不到的自然说不出。
2. **客户端净化** `sanitizeReply()`：剥除 `*动作*` 舞台指令、压缩到 3 行。承认 prompt 约束不总是生效，做代码层兜底。
3. **记忆归档员**：云端模式下对话进入缓冲区，每 3 轮由一个"严格归档员"提示词提炼**至多一条** ≤20 字的持久事实（拿不准就输出 NOTHING 丢弃），复现话题词偏置，归类后以 0.8 清晰度入库。异步执行，不阻塞对话。

**English**: The `Dialogue.send()` flow: draw a friction event → assemble the system prompt → cloud call (OpenAI-compatible, with special handling for Kimi thinking models) or offline script fallback → sanitize → log. Three key designs:

1. **Tail weathering**: when building the memory list, memories with weight < 0.4 are physically truncated — `content.slice(0, length×(0.25+weight))+'……'` — annotated with a three-tier note (≥0.8 recall naturally / 0.4–0.8 speak uncertainly / <0.4 mention only the fragment). **Fuzziness is not achieved by begging the model to "act forgetful" — the model physically cannot access the missing details**, and what it cannot access it cannot say.
2. **Client-side sanitization** `sanitizeReply()`: strips `*action*` stage directions and hard-caps replies at 3 lines. It admits that prompt constraints do not always hold and adds a code-level guard.
3. **Memory archivist**: in cloud mode, turns buffer up; every 3 turns a "strict archivist" prompt distills **at most one** durable fact (≤20 words; output NOTHING when unsure and it is discarded), biased toward recurring topic terms, stored at clarity 0.8. Asynchronous and non-blocking.

### 4.5 摩擦事件（engine.js）
### 4.5 Friction Events (engine.js)

**中文**：以概率 `0.12 + pride×0.16` 抽取一次摩擦，按随机数分流：

| 类型 | 概率 | 行为 |
|---|---|---|
| misremember（记错） | 45% | 挑一条中等清晰度的记忆，指示 AI 把某个细节说错，随后流露不安 |
| forgot（遗忘之痛） | 30% | 最弱记忆 weight×0.55，并坦白"我好像把它弄丢了"——**不是扮演，是记忆网络真的变弱了** |
| stance（立场） | 25%（需 pride ≥ 0.45） | 拒绝顺从，温和但明确地坚持自己的立场 |

摩擦产生的 `hint` 注入 system prompt，同时记入右侧"摩擦记录"面板。**傲娇（pride）数值直接影响摩擦频率**——人格参数不是摆设，而是行为概率的真实参数。

**English**: One friction event is drawn with probability `0.12 + pride×0.16`, then routed by a random roll:

| Kind | P | Behavior |
|---|---|---|
| misremember | 45% | Pick a mid-clarity memory; instruct the AI to get one detail wrong, then show quiet unease |
| forgot | 30% | The weakest memory's weight ×0.55, and she confesses "I seem to have lost it" — **not acting: the memory network truly weakened** |
| stance | 25% (requires pride ≥ 0.45) | Refuse to yield; gently but clearly hold her own position |

The friction `hint` is injected into the system prompt and logged in the right-side Friction panel. **The pride trait directly drives friction frequency** — persona parameters are not decoration but real parameters of behavioral probability.

### 4.6 可视化：数据驱动清晰度（graph.js）
### 4.6 Visualization: Data-Driven Clarity (graph.js)

**中文**：Canvas 2D，三层合成管线：

1. **世界层**：场景先画进离屏缓冲，主画布经一次 6px 高斯合成"磨砂玻璃"；
2. **节点层**：每个节点单独画进共享 scratch 缓冲，按各自模糊半径合成回来——**模糊半径由 `(1−weight)^1.35` 插值**（0.8→10px），即记忆度越高越清晰、越低越沉入雾中；hover 时 ×0.35 近似"拿到眼前对焦"；
3. **标签层**：文字在最顶层锐利绘制，永不被模糊波及。

其他要点：力导向布局（成对 3D 库仑斥力 + 弹簧 + 中心重力，推力按节点面积 r² 加权——大的记忆"挤得动别人自己不动"）；FOV=340 的 2.5D 透视投影，z 轴力×0.6 保持近似平面；蛛丝束边（每条 link 按 `min(两端weight)` 决定 2~8 根发丝，rim 扇形锚定 + 中段收拢 + 双八度正弦起伏）；确定性噪声哈希 `h1(n)`（sin-hash）保证手绘轮廓逐帧稳定不闪烁；表/里双层切换时整个墨色系统反转（白纸黑墨）；潮汐下沉（weight < 0.20 的表层记忆按比例下沉最多 26px 并缓慢起伏）；点击涟漪沿丝线物理推开一跳邻居。

**English**: Canvas 2D with a three-pass compositing pipeline:

1. **World pass**: the scene renders into an offscreen buffer; the main canvas composites it back through one 6px gaussian (the "frosted pane");
2. **Node pass**: each node is drawn alone into a shared scratch buffer and composited back through its own gaussian — **the blur radius is interpolated by `(1−weight)^1.35`** (0.8→10px): the more vivid the memory, the sharper the node; the fainter, the deeper it sinks into fog. Hovering multiplies blur by 0.35 — like bringing it up to your eyes to focus;
3. **Label pass**: text is drawn sharply on the very top layer, untouched by any blur.

Other highlights: force-directed layout (pairwise 3D Coulomb repulsion + springs + center gravity, pushes weighted by node area r² — big vivid memories shove harder and barely budge); a 2.5D perspective projection (FOV=340) with z-forces ×0.6 to keep the web near-planar; spider-silk edges (2–8 hairline strands per link scaled by `min(endpoint weights)`, rim-fan anchoring + mid-span pinch + two-octave sine undulation); a deterministic noise hash `h1(n)` (sin-hash) keeps hand-drawn rims stable frame to frame; switching layers inverts the entire ink palette (white paper, dark ink); tidal sinking (surface memories below weight 0.20 sink up to 26px with a slow bob); click ripples physically shove 1-hop neighbours as the wavefront passes along the silk.

---

## 5. 数据流：一条消息的生命周期
## 5. Data Flow: The Life of One Message

```
用户输入 → Engine.extractFromConversation()          正则/显著性编码（同步，可能 addMemory）
        → Graph.shake() + sinkCheck()                新节点抖动脉冲 + 异步关联判定（AI / 词面兜底 → ≥3 标记沉入）
        → Dialogue.send()                            摩擦抽取 → system prompt（带清晰度截断的记忆清单）→ 云端/离线回复
        → sanitizeReply() → UI 渲染 → frictionLog    净化 → 气泡展示 → 摩擦横幅 + 右栏记录
        → Dialogue.enqueue()                         云端模式：缓冲 3 轮 → 归档员提炼 ≤1 条持久记忆
        → Engine.save()                              localStorage 持久化
每 10 秒：applyRealDecay() → 低位删除 → refreshAll()   指数衰减结算 → 列表/特质条/摩擦记录重绘
渲染循环：Graph.sync() → 力导向 step() → 三层合成 render()   每帧从 engine 取当前层节点
```

```
User input → Engine.extractFromConversation()          regex/salience encoding (sync; may addMemory)
           → Graph.shake() + sinkCheck()                node pulse + async association pass (AI / lexical fallback → ≥3 marks sinks)
           → Dialogue.send()                            friction draw → system prompt (clarity-truncated memory list) → cloud/offline reply
           → sanitizeReply() → UI render → frictionLog  sanitize → bubble display → banner + right-panel log
           → Dialogue.enqueue()                         cloud mode: 3-turn buffer → archivist distills ≤1 durable memory
           → Engine.save()                              localStorage persistence
Every 10s: applyRealDecay() → low-weight purge → refreshAll()   exponential decay settlement → list/traits/friction redraw
Render loop: Graph.sync() → force step() → three-pass render()   per-frame node sync from the engine
```

---

## 6. 设计理由：为什么这么做
## 6. Design Rationale: Why It Is Built This Way

**① 纯前端、零后端。**
所有状态进 localStorage，API key 仅存本机，浏览器直连 OpenAI 兼容接口。零部署、零运维、隐私自负。更根本的是：**基于真实时间戳的衰减让"关页期间的遗忘"本身成为设计体验的一部分**——她真的会随着你离开的时间慢慢忘记你。serve.py 存在的唯一理由是给静态文件发 `no-store` 头，解决 `python -m http.server` 缓存导致的"改了代码跑旧版"问题。

**① Pure front-end, zero back-end.**
All state lives in localStorage; the API key stays on the local machine; the browser calls OpenAI-compatible endpoints directly. Zero deployment, zero ops, privacy is the user's own. More fundamentally, **real-timestamp decay makes "forgetting while the page is closed" part of the designed experience** — she genuinely forgets you a little with every hour you are gone. serve.py exists solely to send `no-store` headers on static files, fixing `python -m http.server` caching that made edited code run stale.

**② 相似度用字符 bigram 兜底。**
中文没有空格分词，引入真正的 NLP（embedding、分词器）要么要后端要么要大模型调用。bigram containment 对中英皆有效、零依赖、可解释，且只承担"同一件事被重复提到"这种粗判定——词面重合足够。AI 在线时作为首选判定、离线时无缝降级，`try/catch + 空数组`兜底链保证**全功能离线可用**。

**② Character bigrams as the similarity fallback.**
Chinese has no whitespace tokenization; bringing in real NLP (embeddings, segmenters) would require a back-end or model calls. Bigram containment works for both languages, has zero dependencies, is explainable, and only carries the coarse judgment of "is this the same thing mentioned again" — lexical overlap suffices. When the AI is available it judges first; offline it degrades seamlessly; the `try/catch + empty array` chain keeps **every feature working offline**.

**③ 里记忆复用同一数据结构，而非另建一张表。**
用同一 `memories` 数组上的 `deep` 布尔 + `lit` 计数实现"记忆的记忆"，对应心理学中的**记忆巩固**隐喻：被反复唤起或与多条同主题记忆相连的内容沉入深处，衰减 ÷12、删除时限 ×12，并在 `weakest()`、摩擦、prompt 构建中被结构性豁免。数据上只是一个字段，语义上却划出了两个世界——图渲染进一步把里层整体反转成白纸黑墨，视觉上强化"深处"的隐喻。

**③ The deep layer reuses the same data structure rather than a second table.**
A `deep` boolean + `lit` counter on the same `memories` array implements "memory of memory", mirroring the psychological metaphor of **memory consolidation**: content recalled repeatedly, or tightly linked by topic, sinks deep, decays at 1/12, holds deletion ×12 longer, and is structurally exempted from `weakest()`, friction, and prompt construction. In data terms it is one flag; in meaning it divides two worlds — the renderer inverts the whole palette to white-paper-dark-ink to reinforce the metaphor visually.

**④ 模糊从信息源头截断，而不是在 prompt 里求模型配合。**
Prompt 约束本质上不可靠——模型可以也应该无视它。所以低清晰度记忆在 `memoryLines()` 里被**物理截短**（尾部风化），三档授权说明配合 `sanitizeReply()` 代码兜底：模型拿不到的细节自然说不出，"遗忘"有了可验证的实现路径。这是整个项目最重要的工程决策之一。

**④ Truncate fuzziness at the information source instead of pleading with the model.**
Prompt constraints are inherently unreliable — a model may ignore them. So low-clarity memories are **physically truncated** in `memoryLines()` (tail weathering), with a three-tier authorization note backed by `sanitizeReply()` at the code level: what the model cannot access, it cannot reveal. "Forgetting" gains a verifiable implementation path. This is one of the most important engineering decisions in the project.

**⑤ 主题用内联样式覆盖 :root，且同时"穿进"数据层与画布层。**
`applyTheme()` 逐项 `setProperty` 覆盖 CSS 变量：即时生效、无闪烁、无需重建 DOM。关键教训：只改 `:root` 会被内联覆盖回去——主题必须写到 `documentElement.style` 上。同时主题需要推送到两个非 DOM 渲染面：`Engine.setTheme()`（记忆类型色）与 `Graph.setTheme()`（canvas 墨色），说明这套主题系统覆盖 **CSS / 数据 / Canvas 三个平面**，是"UI 与数据同色系"的关键取舍。文字透明度收敛为同一基色 ×87/60/38 三档，保证任何主题下信息层级一致。

**⑤ Themes override `:root` via inline styles — and thread through the data and canvas layers too.**
`applyTheme()` sets CSS custom properties one by one: instant, flicker-free, no DOM rebuild. A hard-earned lesson: editing `:root` alone gets overwritten — themes must be written onto `documentElement.style`. Themes also push into two non-DOM surfaces: `Engine.setTheme()` (memory-type colors) and `Graph.setTheme()` (canvas ink), meaning the theme system spans **CSS / data / Canvas planes** — the key trade-off that keeps UI and data in one color family. Text opacity is collapsed to one base color × three tiers (87/60/38) so the information hierarchy is identical under any theme.

**⑥ 测试数据双标记，互不误伤。**
`_test` 布尔（表记忆随机节点）与 `made[]` id 数组（里记忆场景数据）两套追踪并行，清理各自只删自己的节点并摘除悬空连线。更重要的是：引擎在摩擦候选池与 prompt 记忆清单中都过滤 `_test` 节点——**测试可以验证机制，但绝不污染真实对话体验**。可演示性与体验完整性并行不悖。

**⑥ Dual test markers that never cross-contaminate.**
A `_test` boolean (random surface nodes) and a `made[]` id list (deep-layer scenario data) track in parallel; each cleanup removes only its own nodes and detaches dangling links. More importantly, the engine filters `_test` nodes from both the friction pool and the prompt's memory list — **tests can verify mechanisms without ever polluting the real conversation experience**. Demonstrability and experiential integrity coexist.

**⑦ 快进机制 = 回拨一个时间戳。**
没有独立的模拟时钟。测试面板的"快进 12 天 / 3 小时"只是把 `decayTs` 回拨再结算一次；UI 的 240× 倍速调 `speed`；关页离线的补结算走同一条真实时间戳路径。**机制单一，测试即真实路径**——测出来的行为就是线上行为。

**⑦ Time-skipping = rewinding one timestamp.**
There is no separate simulated clock. The test panel's "skip 12 days / 3 hours" merely rewinds `decayTs` and settles once; the UI's 240× rate adjusts `speed`; offline catch-up runs the same real-timestamp path. **One mechanism; the test path is the production path** — what is tested is what ships.

---

## 7. 难点与解决
## 7. Difficulties & Solutions

| # | 难点 | 解决方案 |
|---|---|---|
| 1 | **逐帧全屏高斯 + 逐节点独立景深模糊的像素开销**（最贵的视觉特性） | 三重优化：`RDPR` 随画布宽度动态压低设备像素比（上限 1600px）；世界缓冲与节点 scratch 复用同一离屏画布；世界层只做一次 6px 全场高斯，节点层逐个短时模糊。全屏 2.5D 下仍流畅；`ctx.filter` 不支持时自动锐利回退 |
| 2 | **手绘感轮廓与逐帧稳定性矛盾** | 确定性 sin-hash `h1(n)`：轮廓、蛛丝起伏、颗粒全部基于稳定 seed，同一节点每帧形状一致——"有机感"与"不闪烁"兼得 |
| 3 | **中文无分词下的新颖度/话题统计** | 虚词字符切分 + 高频常用词黑名单 `COMMON_ZH` + 英文停用词表；bigram 相似度绕过分词依赖 |
| 4 | **AI 不可用时的功能完整性** | 三级降级链：AI 判定 → 词面兜底（测试场景刻意共享 "beach" 词面保证 similarity>0.45 可触发）→ 离线剧本台词库；云端失败自动切离线并在气泡内附注原因 |
| 5 | **旧存档兼容** | `load()` 做缺省字段合并与迁移（补 `deep/lit` 字段、`decayTs` 从加载时刻起算），旧档无缝升级 |
| 6 | **摩擦事件引用测试节点说胡话** | 候选池过滤 `_test`；测试节点没有真实聊天历史支撑，不参与摩擦 |
| 7 | **静态服务器缓存导致改动不生效** | 自写 `serve.py` 每个响应发 `no-store`；普通刷新即可拿到最新代码 |
| 8 | **prompt 约束不生效**（模型输出舞台指令、超长） | 客户端 `sanitizeReply()` 硬净化：剥星号动作、压 3 行上限 |

| # | Difficulty | Solution |
|---|---|---|
| 1 | **Per-frame fullscreen gaussian + per-node depth-of-field blur cost** (the most expensive visual feature) | Triple optimization: `RDPR` dynamically lowers device pixel ratio with canvas width (cap 1600px); world buffer and node scratch reuse one offscreen canvas; the world layer takes one 6px fullscreen gaussian while nodes blur individually and briefly. Smooth even in fullscreen 2.5D; automatic sharp fallback when `ctx.filter` is unsupported |
| 2 | **Hand-drawn rims vs. frame-to-frame stability** | Deterministic sin-hash `h1(n)`: rims, silk undulation, and grain all use stable seeds — identical shape every frame. "Organic feel" without flicker |
| 3 | **Novelty/topic statistics without Chinese tokenization** | Function-word chunking + a high-frequency blacklist `COMMON_ZH` + English stopwords; bigram similarity sidesteps tokenization entirely |
| 4 | **Full functionality without AI** | A three-level fallback chain: AI judge → lexical overlap (test scenarios deliberately share the "beach" surface so similarity>0.45 can trigger) → offline script bank; cloud failures switch to offline automatically and annotate the reason in the bubble |
| 5 | **Old save compatibility** | `load()` merges missing fields and migrates (adds `deep/lit`, starts `decayTs` at load time); old saves upgrade seamlessly |
| 6 | **Friction events quoting test nodes** | The candidate pool filters `_test`; test nodes lack real chat history and never enter friction |
| 7 | **Stale static-server cache** | A custom `serve.py` sends `no-store` on every response; a normal refresh always loads the newest code |
| 8 | **Prompt constraints being ignored** (stage directions, overlong output) | Client-side `sanitizeReply()` hard-sanitizes: strips asterisk actions, caps at 3 lines |

---

## 8. 测试与验证
## 8. Testing & Verification

**中文**：统一测试面板（右下角 TEST 按钮）分两组覆盖全部核心机制：

| 组 | 场景 | 验证点 |
|---|---|---|
| 表记忆 | ⤲ 随机加 8 节点 / − 清除 | 编码链路、图布局、清晰度→模糊映射 |
| 里记忆 | ① 点亮沉入（挽留×3） | `lit≥3 → promoteToDeep`，weight 巩固到 ≥0.85 |
| 里记忆 | ② 关联沉入（同主题×4 条） | AI 判定 / 词面兜底、≥3 标记沉入、双向建边 |
| 里记忆 | ③ 快进 12 天 | 表/里层褪色比 ≈ 1/12（emotion/conflict 的 ×0.5 加成除外） |
| 里记忆 | ③⁺ 快进 3 小时 | `lowHs` 低位计时：表 72h / 里 864h 删除上限 |
| 里记忆 | ④ 状态总览 | `console.table` 明细 + `weakest()` 排除里层的断言 |
| 里记忆 | ⑤ 清理 | 只删 `made[]` 节点并摘除悬空连线 |

**English**: The unified test panel (TEST button, bottom-right) covers every core mechanism in two groups:

| Group | Scenario | What it verifies |
|---|---|---|
| Surface | ⤲ add 8 random nodes / − clear | Encoding chain, graph layout, clarity→blur mapping |
| Deep | ① Recall sinking (hold ×3) | `lit≥3 → promoteToDeep`, weight consolidated to ≥0.85 |
| Deep | ② Association sinking (4 same-topic) | AI judge / lexical fallback, ≥3 marks sinks, bidirectional edges |
| Deep | ③ Skip 12 days | Surface/deep fade ratio ≈ 1/12 (except the emotion/conflict ×0.5 bonus) |
| Deep | ③⁺ Skip 3 hours | `lowHs` low-weight timer: surface 72h / deep 864h deletion caps |
| Deep | ④ Status overview | `console.table` details + the assertion that `weakest()` excludes deep nodes |
| Deep | ⑤ Cleanup | Removes only `made[]` nodes and detaches dangling links |

---

## 9. 总结
## 9. Conclusion

**中文**：Offscript 把"遗忘"从一个产品缺陷翻转成核心体验：显著性过滤决定什么值得记，指数衰减决定什么正在消失，双通道沉入决定什么成为人格，摩擦事件让遗忘有了戏剧表达，而记忆网络的可视化把这一切变成可以直接触摸、挽留、抹除的东西。技术上，项目在零后端约束下完成了一套完整的类人记忆管线（编码 → 巩固 → 衰减 → 删除），并用"信息源头截断"这一工程决策让 LLM 的"健忘"变得可验证。最核心的经验是：**当一个系统的状态是真实演化的（真实时间戳、真实删除、真实截断），角色行为就不需要"表演"——它会自然地涌现。**

**English**: Offscript flips "forgetting" from a product flaw into the core experience: salience filtering decides what is worth remembering; exponential decay decides what is fading; two-channel sinking decides what becomes personality; friction events give forgetting its dramatic expression; and the memory-network visualization turns all of it into something you can touch, hold on to, and erase directly. Technically, the project builds a complete human-like memory pipeline (encoding → consolidation → decay → deletion) under a zero-back-end constraint, and makes the LLM's "forgetfulness" verifiable through one engineering decision: truncation at the information source. The deepest lesson: **when a system's state genuinely evolves (real timestamps, real deletion, real truncation), character behavior needs no "acting" — it emerges naturally.**

---

## 附录 A：文件清单
## Appendix A: File Manifest

| 文件 | 大小 | 说明 |
|---|---|---|
| `index.html` | ~53 KB | UI、i18n、主题、聊天、模态框、衰减循环 |
| `engine.js` | ~25 KB | 记忆引擎（509 行） |
| `graph.js` | ~49 KB | 可视化（1074 行） |
| `dialogue.js` | ~18 KB | 对话层（301 行） |
| `test-deep.js` | ~17 KB | 统一测试面板 |
| `serve.py` | 1 KB | 无缓存静态服务器 |
| `fonts/` | — | VT323（OFL）+ 缝合像素中文字体（OFL） |

| File | Size | Notes |
|---|---|---|
| `index.html` | ~53 KB | UI, i18n, themes, chat, modals, decay loop |
| `engine.js` | ~25 KB | Memory engine (509 lines) |
| `graph.js` | ~49 KB | Visualization (1074 lines) |
| `dialogue.js` | ~18 KB | Conversation layer (301 lines) |
| `test-deep.js` | ~17 KB | Unified test panel |
| `serve.py` | 1 KB | No-cache static server |
| `fonts/` | — | VT323 (OFL) + Fusion Pixel Chinese (OFL) |
