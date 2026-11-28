<div align="center">

<!-- [占位] 顶部主视觉横幅：宽屏 1200x420，制作方法见 assets/README.md -->
<!-- <img src="assets/hero-banner.png" alt="Hero Banner" width="100%" /> -->

# 降本增笑计算器

<p align="center">
  <b>算清「合规降薪」这笔账：企业总成本不变时该降多少，钱最终落进谁的口袋</b><br>
  社保公积金足额缴纳测算 · 单文件 HTML · 浏览器打开即用
</p>

<p align="center">
  <a href="https://github.com/guxiao7538/jiangben-zengxiao/releases/latest"><img src="https://img.shields.io/github/v/release/guxiao7538/jiangben-zengxiao?style=flat&color=8250df&labelColor=161b22&logo=github&logoColor=white" alt="Release" /></a>
  <img src="https://img.shields.io/badge/交付-Single_File_HTML-e34c26?style=flat&labelColor=161b22&logo=html5&logoColor=white" alt="Single File HTML" />
  <img src="https://img.shields.io/badge/Dependencies-Zero-10B981?style=flat&labelColor=161b22" alt="Zero Dependencies" />
</p>

<p align="center">
  <a href="#核心优势"><b>核心优势</b></a> ·
  <a href="#界面预览"><b>界面预览</b></a> ·
  <a href="#它怎么算"><b>它怎么算</b></a> ·
  <a href="#快速开始"><b>快速开始</b></a> ·
  <a href="#本地校验"><b>本地校验</b></a> ·
  <a href="#口径与假设"><b>口径与假设</b></a>
</p>

</div>

---

## 核心优势

| 核心维度 | 传统做法 | 本工具的做法 | 核心收益 |
| :--- | :--- | :--- | :--- |
| **指标口径** | ❌ 只报「到手少了多少」，把双边公积金算成纯损失 | ✅ 税后现金、双边公积金、综合所得三个数并列，两笔公积金都归员工 | 不再高估员工损失 |
| **基数口径** | ❌ 一律按当前基数推算 | ✅ 长期（基数随薪）与当年（基数锁定）分开给出 | 长期协议按长期数签，避免次年二次获益 |
| **结果可信度** | ❌ 公式散在聊天记录里，没人复核 | ✅ 独立 Python 参考实现对拍 + 真实浏览器测试，固定用例禁止手抄小数 | 数值可复现、可对拍 |

---

## 界面预览

桌面端 1440px 整页截图，由 `cdp_shot.mjs` 生成，无横向溢出：

<p align="center">
  <img src="assets/screenshot-desktop.png" alt="整页截图（桌面端 1440px）" width="100%" />
</p>

---

## 它怎么算

```mermaid
flowchart TD
    subgraph Calc ["计算流程（浏览器内，纯前端）"]
        A["输入：月薪 / 基数与缴费 / 各方费率 / 专项附加扣除"] --> B["反推等效基数并钳制到上下限"]
        B --> C["计算引擎：分段线性解析解，复杂区间二分"]
        C --> D["理论应降薪额与企业侧成本拆解"]
        D --> E["口径切换：长期（基数随薪）/ 当年（基数锁定）"]
    end
    subgraph Check ["校验链路（本地 tools 目录）"]
        F["ref_model.py 独立参考实现"] --> G["ref_cases.json 固定用例"]
        G --> H["sync_fixtures.py 注入 HTML"]
        H --> I["engine_check.mjs 对拍与回归"]
        H --> J["dom_test.mjs 真实浏览器联动"]
    end
```

员工侧永远同时给三个数，只看其中一个会误判：

- **税后现金** = 税前 − 个人社保 − 个人公积金 − 个税
- **双边公积金** = 个人 + 单位两笔缴存，都归员工
- **综合所得** = 税后现金 + 双边公积金，衡量真实得失

> [!IMPORTANT]
> 只盯「到手」会把双边公积金当成纯损失：员工实际损失远小于现金列，企业却可能还在多降。三个数要放一起看。

---

## 快速开始

从 [Releases](https://github.com/guxiao7538/jiangben-zengxiao/releases/latest) 下载 HTML 附件（页面显示为「降本增笑计算器.html」），用任意现代浏览器打开即可。

没有安装步骤，没有依赖，断网也能用。

> [!TIP]
> 想改算法或跑校验？克隆本仓库直接改 HTML，方法见下文「本地校验」。

---

## 本地校验

交付物只有那一个 HTML；`tools/` 是校验脚本，需要 Node 22+（`cdp_shot` 用到内置 WebSocket）和 Python 3，Chrome/Edge 任一即可：

```bash
python3 tools/ref_model.py     # 独立 Python 参考实现，产出 ref_cases.json
python3 tools/sync_fixtures.py # 把固定用例精确注入 HTML（禁止手抄小数）
node tools/engine_check.mjs    # 固定用例 + 随机对拍 + 恒等式 + 个税表 + 回归
node tools/dom_test.mjs        # 真实浏览器 DOM 联动测试
node tools/cdp_shot.mjs        # 真实视口截图 + 横向溢出探测
```

改算法从 `ref_model.py` 入手：重新生成 `ref_cases.json`、用 `sync_fixtures.py` 注入，再跑两个 node 测试。

> [!NOTE]
> WSL 环境下，`dom_test` 与 `cdp_shot` 优先找 Linux 侧的 Chrome/Chromium；找不到时回退到 Windows 侧浏览器（路径自动转成 `wsl.localhost` 形式），也可用 `CHROME_BIN` 环境变量指定。

---

## 口径与假设

未明确的一律在这里交代，改口径先改这里再改代码：

<details>
<summary><b>展开查看完整假设清单</b></summary>

- **月度口径**：只算当月。不含年终奖、提成跨期、加班费波动、残保金、招聘培训、工位水电等。
- **两种基数口径**：长期假设次年基数按新工资重新核定（签约应按这个）；当年假设基数已核定、不随薪调整（只适用于不满一年的过渡安排）。
- **个税为估算**：按月度换算的综合所得税率表、扣除 5000 元起征点与专项附加扣除；未计累计预扣、年终奖、劳务报酬，实际节税以申报为准。
- **综合所得的边界**：只计入税后现金与双边公积金。养老/医保个人账户的钱未计入（锁定至退休或限定就医用途），若计入，员工侧损失会更小。
- **公积金可提取性**：账户是员工的，但提取受当地政策限制（购房、租房、离职等），所以现金列与综合所得列要一起看。
- **社保基数合并**：各险种基数可能不同，工具用「个人缴费 ÷ 个人合计比例」反推等效基数再统一计算，基数差异越大误差越大。
- **单位社保**：按与个人同一基数乘单位合计费率；工伤浮动费率、医保地方差异直接改合计比例。
- **合规前单位缴费**：假设企业过去也按单位费率缴、只是基数压低；若险种没缴齐，把对应费率改为 0 后重算。
- **公积金 5% / 12%**：示例值。当地要求单位与个人比例一致时，把「合规后单位比例」改为 12% 再看。
- **降薪的合法性**：调整劳动报酬属于劳动合同变更，需协商一致并书面确认。本工具只做算术，不评价方案是否可行。

</details>
