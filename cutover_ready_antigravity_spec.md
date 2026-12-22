# Cutover Ready — Codegeist 2026 最终定稿实施规格书（Merged v2，发给 Antigravity）

> **版本说明**：本规格书已完整合并 Muse 的 5 项核对补充与防并发丢勾、防 JQL 分页死循环、防全标 `N/A` 虚高百分比等工程补丁，全文无前后冲突，Antigravity 直接以本单一文档作为唯一实施依据。

## 1. 项目定位与硬性边界

- **应用名称**：`Cutover Ready`（Manufacturing ERP & MES Go-Live Gatekeeper）
- **参赛赛道**：Atlassian Codegeist 2026 — **Apps for Specialized Industries**（制造业 ERP / MES / 车间系统切换上线门禁）
- **宿主产品与测试站点**：Jira Cloud（`https://one-atlas-tneh.atlassian.net`）
- **核心技术栈**：
  - **纯 Forge UI Kit**（`@forge/react` 最新版 v11.2+，`render: native`），**严禁使用 Custom UI**。
  - **纯 `@forge/kvs` 存储** + **Jira Cloud REST API v3**（通过 `@forge/api` 调用）。
  - **零 Forge LLM、零外部 API 调用**（`manifest.yml` 中严禁声明任何 `external.fetch` 或 `llm` 模块，保持 100% Runs on Atlassian 原生零外流架构）。
  - **全英文界面**：所有 UI 标签、按钮、图表、提示语、风险摘要输出均使用地道制造业英文。

## 2. 工作流要求与硬性红线（给 Antigravity 的执行纪律）

1. **分步确认**：先核对本地 `forge create` 生成的工程并**原样保留现有 `manifest.yml` 中的真实 `app.id`**，按本文档第 3、4 节对齐 `package.json`、`manifest.yml` 和文件目录结构，跑通 `forge lint` 无报错后，再编写业务代码。
2. **禁止编造过期 API**：
   - Jira JQL 搜索接口必须使用 **`/rest/api/3/search/jql`**（旧版 `/rest/api/3/search` 已被 Atlassian 彻底下线移除，严禁调用；翻页严禁传已废弃的 `startAt`）。
   - 使用 `@forge/api` 的 `` route`...` `` 模板字符串拼接 GET URL 时，**严禁在插值变量外手动套 `encodeURIComponent()`**（`route` 会自动编码，双重编码会导致报 400 错误）。JQL 搜索优先推荐使用 `POST /rest/api/3/search/jql` 传 JSON Body。
   - 存储必须使用 **`@forge/kvs`** 包的 `kvs` 与 `WhereConditions.beginsWith`（严禁使用旧版 `@forge/api` 的 legacy `storage` 或 `startsWith`）。
3. **UI Kit 原生标签禁令与入口规范**：
   - 在 `src/frontend/*.jsx` 中，**严禁出现任何小写原生 HTML 标签**（如 `<div>`、`<span>`、`<p>`、`<table>`、`<button>`、`<input>`）。所有布局与控件必须 100% 使用 `@forge/react` 官方大写组件（`Box`、`Stack`、`Inline`、`Text`、`Strong`、`Heading`、`Checkbox`、`Button`、`ButtonGroup`、`Lozenge`、`Badge`、`ProgressBar`、`DynamicTable`、`Select`、`SectionMessage`、`EmptyState`、`TextArea`、`CodeBlock`、`HorizontalBarChart`、`Spinner`）。
   - 两个前端入口文件（`src/frontend/issue-panel.jsx` 与 `src/frontend/global-page.jsx`）底部**都必须使用 `ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>)` 挂载**；前后端通信统一使用 `@forge/bridge` 的 `invoke`。

## 3. 目录与文件结构方案

在 `forge create --template jira-issue-panel-ui-kit` 生成的工程基础上，采用以下文件结构：

| 文件路径 | 层级 | 职责说明 |
| :--- | :--- | :--- |
| `manifest.yml` | 根目录 | 声明 `jira:issuePanel`、`jira:globalPage`、2 个前端 UI 资源、1 个后端 `resolver` 函数及 2 个最小权限 |
| `package.json` | 根目录 | 依赖声明（含 `@forge/react`、`@forge/bridge`、`@forge/resolver`、`@forge/api`、`@forge/kvs`、`react`） |
| `src/index.js` | 后端入口 | 导出 `handler`（转发 `src/resolvers/index.js` 的 `resolver.getDefinitions()`） |
| `src/config/checklists.js` | 共享配置 | 独立配置文件：定义统一四大制造业分组，以及 `Story`（9 项）、`Task`（6 项）、`Bug`（4 项）与默认回退清单 |
| `src/utils/readiness.js` | 纯函数逻辑 | 计算单 Issue 与全局/分组加权就绪率、四态裁决状态机、`Blockers Marked N/A` 审计计数、全标 `N/A` 防作弊校验、临期风险识别、英文风险摘要拼接 |
| `src/resolvers/index.js` | 后端函数 | 实现所有 Resolver（基于真实 Jira Issue 元数据校验并整表幂等保存清单、安全分页查询项目工单、分页扫描 KVS 并做内存左连接聚合） |
| `src/frontend/issue-panel.jsx` | 前端模块 1 | `jira:issuePanel` 界面：乐观更新 + 串行保存防连点丢勾、顶部进度条与单点状态标签、分组勾选与 `Mark N/A` 切换 |
| `src/frontend/global-page.jsx` | 前端模块 2 | `jira:globalPage` 界面：项目下拉框、范围切换、四态总裁决横幅、含 `Blockers Marked N/A` 的 KPI 栏、按组条形图、高危/全量工单表、只读文本框兜底的风险简报导出 |

## 4. `manifest.yml` 定稿方案

**重要**：务必保留本地 `forge create` 生成的真实 `app.id`，切勿覆盖成示例占位文字。

```yaml
modules:
  jira:issuePanel:
    - key: cutover-ready-issue-panel
      resource: issue-panel-resource
      resolver:
        function: resolver
      render: native
      title: Cutover Ready
      icon: https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg

  jira:globalPage:
    - key: cutover-ready-global-page
      resource: global-page-resource
      resolver:
        function: resolver
      render: native
      title: Cutover Ready

  function:
    - key: resolver
      handler: index.handler

resources:
  - key: issue-panel-resource
    path: src/frontend/issue-panel.jsx
  - key: global-page-resource
    path: src/frontend/global-page.jsx

app:
  runtime:
    name: nodejs22.x
  id: ari:cloud:ecosystem::app/KEEP_YOUR_GENERATED_APP_ID_HERE

permissions:
  scopes:
    # Read Jira projects and issue metadata (summary, issuetype, status, duedate, priority) for checklist matching and global readiness aggregation
    - read:jira-work
    # Persist and query per-issue cutover checklist states in Forge Key-Value Store (@forge/kvs)
    - storage:app
```

依赖安装与版本对齐命令（工程根目录执行）：

```bash
npm install @forge/kvs@latest @forge/react@latest @forge/bridge@latest @forge/api@latest @forge/resolver@latest
```

## 5. 定稿制造业检查清单配置（`src/config/checklists.js`）

所有 Issue 类型共享完全一致的 **4 个 `groupId`**。匹配规则：按 Jira 返回的真实 `issueType.name`（转小写去空格）匹配 `'story'`、`'task'`、`'bug'`；任何未识别类型（如 `'epic'`、`'sub-task'` 或自定义类型）一律自动回退使用 `Story`（9 项完整清单），并在面板显示 `Default (Story) Template`。

### 5.1 统一四大分组定义（`CHECKLIST_GROUPS`）

1. `data_migration`: **`Data Migration & Balances`**
2. `shop_floor_uat`: **`Shop-Floor & UAT Validation`**
3. `training_access`: **`Training & Role Access`**
4. `cutover_fallback`: **`Cutover & Fallback Readiness`**

### 5.2 `Story` 及默认回退清单（共 9 项：6 个 `BLOCKER` + 3 个 `STANDARD`）

| ID | Group ID | 级别 | 英文界面文案（`label`） |
| :--- | :--- | :--- | :--- |
| `S1` | `data_migration` | `BLOCKER` | `Master data dry-run verified (Item Master, multi-level BOM & routings)` |
| `S2` | `data_migration` | `BLOCKER` | `Stocktake freeze & opening inventory / GL balances reconciled` |
| `S3` | `shop_floor_uat` | `BLOCKER` | `End-to-end UAT signed off; critical defects cleared` |
| `S4a` | `shop_floor_uat` | `BLOCKER` | `Shop-floor terminals, barcode scanners & label printers verified` |
| `S4b` | `shop_floor_uat` | `STANDARD` | `Management reports & shop-floor KPI dashboards reconciled` |
| `S5` | `training_access` | `STANDARD` | `Key users & line operators trained; shop-floor SOP cards distributed` |
| `S6` | `training_access` | `BLOCKER` | `Production user roles & data permissions configured` |
| `S7` | `cutover_fallback` | `STANDARD` | `Plant cutover window & hypercare floor-support roster confirmed` |
| `S8` | `cutover_fallback` | `BLOCKER` | `Database rollback snapshot & offline paper-ticket fallback plan ready` |

### 5.3 `Task` 清单（共 6 项：4 个 `BLOCKER` + 2 个 `STANDARD`）

| ID | Group ID | 级别 | 英文界面文案（`label`） |
| :--- | :--- | :--- | :--- |
| `T1` | `data_migration` | `BLOCKER` | `Migration script or config package tested on staging snapshot` |
| `T2` | `data_migration` | `BLOCKER` | `Row counts & control totals reconciled against legacy source` |
| `T3` | `shop_floor_uat` | `BLOCKER` | `Shop-floor hardware connectivity verified (PDA, scanner, label printer)` |
| `T4` | `shop_floor_uat` | `STANDARD` | `Downstream report & shop-floor dashboard data feed checked` |
| `T5` | `training_access` | `STANDARD` | `Service accounts & operator role permissions granted` |
| `T6` | `cutover_fallback` | `BLOCKER` | `Cutover execution timing & rollback steps verified in runbook` |

### 5.4 `Bug` 清单（共 4 项：3 个 `BLOCKER` + 1 个 `STANDARD`）

| ID | Group ID | 级别 | 英文界面文案（`label`） |
| :--- | :--- | :--- | :--- |
| `B1` | `data_migration` | `BLOCKER` | `Verified zero corruption to master data, inventory, or GL postings` |
| `B2` | `shop_floor_uat` | `BLOCKER` | `Regression-tested by key user (or signed shop-floor workaround ready)` |
| `B3` | `training_access` | `STANDARD` | `Affected shift leads & operators notified of fix or workaround` |
| `B4` | `cutover_fallback` | `BLOCKER` | `Hotfix deployment sequence & revert step added to cutover runbook` |

## 6. 存储容错、加权就绪率口径与四态裁决状态机（`src/utils/readiness.js`）

### 6.1 `@forge/kvs` 存储结构与脏数据容错

- **Key 命名规范**：`cutover:issue:${issueId}`（使用不可变的数字字符串 `issue.id`）。
- **Value JSON 结构**：

```json
{
  "issueId": "10012",
  "issueKey": "CUTOVER-2",
  "projectKey": "CUTOVER",
  "issueType": "Story",
  "templateKey": "story",
  "items": {
    "S1": "DONE",
    "S2": "PENDING",
    "S4b": "NA"
  },
  "updatedAt": "2026-12-18T09:30:00.000Z"
}
```

- **合法状态枚举**：每个检查项仅允许 `'PENDING'` | `'DONE'` | `'NA'` 三种值。
- **读取与容错规则（防 Issue 改类型报错）**：
  - 已存记录 `items` 中**缺失**的当前模板检查项，一律按 `'PENDING'` 处理；
  - 已存记录 `items` 中存在、但**不属于当前 Issue 最新匹配模板**的旧 `itemId`（例如该工单曾在 Jira 里从 `Story` 被改成了 `Task`），在计算与展示时**直接忽略**，不报错、不计入分子或分母。

### 6.2 单 Issue 就绪度、文案统一与防作弊校验

设某 Issue 当前匹配模板共有 $N$ 项，其中有效记录中标为 `'NA'` 的有 $N_{\text{na}}$ 项，标为 `'DONE'` 的有 $N_{\text{done}}$ 项，适用项数 $N_{\text{app}} = N - N_{\text{na}}$：

1. **未评估态（`isAssessed === false`）**：当 `@forge/kvs` 中不存在该 `issue.id` 的记录时，`isAssessed = false`，所有模板项视为 `'PENDING'`（$N_{\text{done}} = 0$，$N_{\text{na}} = 0$，$N_{\text{app}} = N$），`completionPct = 0`，单 Issue 状态为 **`UNASSESSED`**。
2. **全标 `N/A` 防作弊拦截**：若 `isAssessed === true` 且 $N_{\text{app}} === 0$（用户将该工单全部检查项都标成了 `N/A`），严禁判定为 100%！强制 `completionPct = 0`，标记 `allNaInvalid = true`，单 Issue 状态为 **`NO-GO`**（附带 `INVALID (ALL N/A)` 警告提示 `"At least one check item must remain applicable."`）。
3. **正常单点计算**：当 $N_{\text{app}} > 0$ 时，`completionPct = Math.round((N_done / N_app) * 100)`。同时统计该工单的：
   - `openBlockers`：状态为 `'PENDING'` 且级别为 `'BLOCKER'` 的项数；
   - `openStandards`：状态为 `'PENDING'` 且级别为 `'STANDARD'` 的项数；
   - `waivedBlockers`：状态为 `'NA'` 且级别为 `'BLOCKER'` 的项列表（用于审计留痕）。
4. **单 Issue 状态文案全局统一（注意与全局总裁决区分）**：
   - **`UNASSESSED`**（KVS 无记录）
   - **`NO-GO`**（已评估，且 `openBlockers > 0` 或 `allNaInvalid === true`）
   - **`CONDITIONAL GO`**（已评估，`openBlockers === 0` 且 `openStandards > 0`）
   - **`READY`**（已评估，`openBlockers === 0`、`openStandards === 0` 且 `!allNaInvalid`。**注意**：单 Issue 完成统一显示 `READY`，`CUTOVER READY` 仅用于全局页整个项目的最终放行裁决！）

### 6.3 全局总就绪率与四大分组就绪率精确口径

全局页支持 `Scope Mode` 切换：
- **`ALL`（默认，`All Project Issues`）**：纳入该项目下全部 Jira Issue（含已评估与未评估工单）。
- **`ASSESSED_ONLY`（`Assessed Issues Only`）**：仅纳入 `isAssessed === true` 的已评估工单。

对当前 `scopedIssues` 集合，**全局总就绪率（Overall Readiness `%`）**与**四大分组各自的就绪率（Group Readiness `%`）**统一采用**按检查项数加权汇总口径**（严禁对各 Issue 百分比做简单算术平均）：

- **分子（`doneCount`）**：`scopedIssues` 中（或该分组下）状态为 `'DONE'` 的有效模板检查项总数。
- **分母（`applicableCount`）**：
  - 正常已评估 Issue：计入该 Issue（或该分组下）总项数减去 `'NA'` 项数（$N - N_{\text{na}}$）；
  - 未评估 Issue（仅在 `ALL` 范围出现）：全部模板项均按 `'PENDING'` 全额计入分母（即计入 $N$，分子贡献 `0`）；
  - 全标 `N/A` 违规 Issue（`allNaInvalid === true`）：**不承认其 `N/A` 豁免**，将其模板原始总项数 $N$ 全额计入分母（分子贡献 `0`），防止通过全标 `N/A` 把其他工单衬托成全局 `100%`。
- **零分母保护**：当分母 `applicableCount === 0` 时（例如 `ASSESSED_ONLY` 下尚无已评估工单，或某分组下所有合法工单均将该组标为 `N/A`），就绪率一律显示 **`0%`**，严禁出现 `NaN` 或 `100%`。
- **豁免阻塞项审计计数（`Blockers Marked N/A`）**：汇总 `scopedIssues`（不含全标 `N/A` 违规单）中所有被标为 `'NA'` 的 `'BLOCKER'` 项总数 `totalWaivedBlockers` 及明细列表，在全局页 KPI 栏和英文风险摘要中显式展示，防止一票否决项被悄悄标 `N/A` 放绿灯而无迹可寻。

### 6.4 全局页四态裁决状态机与空项目区分

1. **真·空项目（仅渲染 `EmptyState`）**：
   - 当该项目在 Jira 中本身没有任何工单（`totalProjectIssues === 0`）时，全局页主内容区**只显示 `<EmptyState>`** 引导用户先去项目创建 Issue，**不再叠加显示 `NOT ASSESSED` 横幅、KPI 卡或空表**。
2. **`NOT ASSESSED`**（Lozenge `appearance="inprogress"`）：
   - 触发条件：`totalProjectIssues > 0`，但当前范围内没有任何已评估工单（`assessedCount === 0`，含全项目 0 评估或切到 `ASSESSED_ONLY` 时列表为空的情况）。显示温和引导横幅 `"Assessment not started — open any Jira issue panel to begin cutover readiness checks."`。
3. **`NO-GO`**（Lozenge `appearance="removed"`，红灯）：
   - 触发条件：`assessedCount > 0`，且满足任一条件：`totalOpenBlockers > 0`、`invalidAllNaCount > 0`、或（`scopeMode === 'ALL'` 且 `unassessedCount > 0`）。
4. **`CONDITIONAL GO`**（Lozenge `appearance="moved"`，黄灯）：
   - 触发条件：`assessedCount > 0`、`totalOpenBlockers === 0`、`invalidAllNaCount === 0`、当前范围内 `unassessedCount === 0`，且 `totalOpenStandards > 0`。
5. **`CUTOVER READY`**（Lozenge `appearance="success"`，绿灯）：
   - 触发条件：`assessedCount > 0`、`totalOpenBlockers === 0`、`totalOpenStandards === 0`、`invalidAllNaCount === 0` 且当前范围内 `unassessedCount === 0`。

### 6.5 临近截止与逾期风险识别（Schedule Risk）

读取 Jira Issue 的 `fields.duedate`（`YYYY-MM-DD`，按当天 UTC/本地日期字符串比对）：
- **仅当该 Issue 的单点状态不是 `READY` 时**才标记排期风险（已 `READY` 的工单即使截止日在过去也绝不标逾期）：
  - `duedate < today`：标记 **`OVERDUE`**；
  - `today <= duedate <= today + 3 days`（未来 72 小时内）：标记 **`DUE SOON`**。

## 7. 后端 Resolver 接口契约与防并发/分页规范（`src/resolvers/index.js`）

统一使用 `import Resolver from '@forge/resolver'`、`import api, { route } from '@forge/api'`、`import { kvs, WhereConditions } from '@forge/kvs'`：

1. **`getIssueChecklist`**
   - 从 `req.context?.extension?.issue?.id`（或回退参数）获取当前工单 ID，调用 `` api.asUser().requestJira(route`/rest/api/3/issue/${issueId}?fields=summary,issuetype,status,duedate,priority,project`) `` 获取真实类型与项目信息；读取 `kvs.get('cutover:issue:' + issue.id)` 并调用 `readiness.js` 返回标准化单点数据。
2. **`saveIssueChecklist`（幂等整表校验保存，彻底消灭连点丢勾与前端伪造）**
   - **为什么不用单项读改写**：若每次点勾先调 Jira API 再 `kvs.get` 改单项写回，用户 1 秒内连点 3 个勾会产生并发竞争（后发请求读到旧快照把前一个勾覆盖丢失）。
   - **标准实现**：
     - **不信任前端传来的 `issueType` 或 `projectKey`**：优先从 `req.context?.extension?.issue?.id` 取工单 ID（若无则校验 `payload.issueId`），先调 Jira `/rest/api/3/issue/${issueId}?fields=summary,issuetype,status,duedate,priority,project` 获取**真实 `issueType.name`、`issue.key` 与 `project.key`**。
     - 根据真实 `issueType` 拿到当前合法模板的 `validItemIds` 集合。
     - 校验前端传入的 `payload.items` 对象：每个 `itemId` 必须属于 `validItemIds`，且每个状态值必须严格属于 `['DONE', 'PENDING', 'NA']`（若包含非法状态值或无任何合法键值则直接抛错拒绝写入）。
     - 构造干净的记录写入 `await kvs.set('cutover:issue:' + issue.id, record)` 并返回最新计算结果。
3. **`resetIssueChecklist`**
   - 从 `req.context?.extension?.issue?.id` 获取工单 ID，执行 `await kvs.delete('cutover:issue:' + issueId)`，恢复为 `UNASSESSED` 状态。
4. **`getProjects`**
   - 调用 `` api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`) ``，返回项目数组及 `hasMore: data.isLast === false`，前端在下拉框旁注明 `"Showing up to 50 accessible projects"`。
5. **`getGlobalReadiness`（含 JQL 安全分页去重 + KVS 循环分页 + 左连接）**
   - **步骤 A（`POST /rest/api/3/search/jql` 安全循环分页与三重防死循环保护）**：
     不能只取第一页 100 条；必须用 `nextPageToken` 循环翻页，同时加**页数上限（最多 10 页 = 1000 条）+ `seenTokens` 防重复 Token + `issueMap` 按 `issue.id` 去重防空转**（规避 Jira JQL 接口偶发重复页问题）：
     ```javascript
     async function fetchAllProjectIssues(projectKey) {
       const issueMap = new Map();
       const seenTokens = new Set();
       let nextPageToken = undefined;
       const MAX_PAGES = 10;

       for (let page = 0; page < MAX_PAGES; page++) {
         const body = {
           jql: `project = "${projectKey}" ORDER BY duedate ASC, created DESC`,
           maxResults: 100,
           fields: ['summary', 'issuetype', 'status', 'duedate', 'priority'],
           ...(nextPageToken ? { nextPageToken } : {})
         };
         const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
           method: 'POST',
           headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
           body: JSON.stringify(body)
         });
         if (!res.ok) {
           const errText = await res.text();
           throw new Error(`Jira JQL search failed (${res.status}): ${errText}`);
         }
         const data = await res.json();
         let addedThisPage = 0;
         for (const issue of data.issues || []) {
           const idStr = String(issue.id);
           if (!issueMap.has(idStr)) {
             issueMap.set(idStr, issue);
             addedThisPage++;
           }
         }
         if (data.isLast || !data.nextPageToken || seenTokens.has(data.nextPageToken) || addedThisPage === 0) {
           break;
         }
         seenTokens.add(data.nextPageToken);
         nextPageToken = data.nextPageToken;
       }
       return Array.from(issueMap.values());
     }
     ```
   - **步骤 B（KVS `beginsWith` 循环分页全量读取）**：使用 `kvs.query().where('key', WhereConditions.beginsWith('cutover:issue:')).limit(100)` 配合 `nextCursor` 循环取完所有存储记录存入 `Map<issueId, record>`。
   - **步骤 C（内存左连接与风险简报生成）**：合并计算全部指标、分组条形图数据、豁免 Blocker 清单及英文风险摘要文本返回前端。

## 8. 前端两个模块的界面交互细节

### 8.1 模块一：`src/frontend/issue-panel.jsx`

- **乐观更新与串行队列**：用户点击任意 `<Checkbox>` 或 `Mark N/A` 按钮时，前端立刻基于最新本地 `items` 字典乐观更新界面，并将整张 `items` 快照推入一个串行 `Promise` 保存队列（或使用递增 `requestSeq` 版本号只采纳最后一次返回），调用 `invoke('saveIssueChecklist', { issueId, items: nextItems })`，确保快速连点流畅不闪跳、绝不丢勾。
- **顶部状态栏**：显示单点状态 `<Lozenge>`（`UNASSESSED` / `NO-GO` / `CONDITIONAL GO` / `READY`）、当前匹配模板提示（如 `Story Template · 9 checks`）、剩余未完成数与豁免 Blocker 数，下方紧跟 `<ProgressBar value={completionPct / 100} />`（务必除以 100 传入 `0~1` 小数）。
- **分组清单行**：按四大分组展示；每行包含 `<Checkbox>`、`BLOCKER`（红）或 `STANDARD`（灰）`<Lozenge>`，以及 `Mark N/A` / `Undo N/A` 轻量按钮；底部提供 `Reset` 按钮与全标 `N/A` 警告提示。

### 8.2 模块二：`src/frontend/global-page.jsx`

- **顶部控制栏**：`Project` `<Select>`（下方附小字说明 `Showing up to 50 accessible projects`）、`Scope` 切换（`All Project Issues` / `Assessed Issues Only`）、`Refresh` 按钮、`Generate Cutover Risk Brief` 按钮。
- **空项目与总裁决展示**：
  - 若 `totalProjectIssues === 0`，直接渲染 `<EmptyState>` 结束，不叠横幅；
  - 若 `totalProjectIssues > 0`，顶部渲染四态总裁决 `<SectionMessage>`（`NOT ASSESSED` / `NO-GO` / `CONDITIONAL GO` / `CUTOVER READY`）。
- **6 项核心 KPI 指标栏**：
  1. `Overall Readiness`（加权百分比 + `done / applicable checks`）
  2. `Assessed Issues`（`assessed / total`）
  3. `Open Hard Blockers`（未完成一票否决项数）
  4. `Unassessed Blind Spots`（未点开核查工单数）
  5. `At-Risk / Overdue`（72h 内临期或已逾期且未 `READY` 的工单数）
  6. `Blockers Marked N/A`（被标为 `N/A` 豁免的一票否决项计数，提升审计透明度）
- **分组就绪度图表**：用 `@forge/react` 原生 `<HorizontalBarChart>` 展示四大分组加权就绪率（`0~100`），配简明分组明细表（Done / Open Blockers / Open Standards / Waived Blockers）。
- **高危预警与工单总表**：顶部单独高亮 `OVERDUE` 与 `DUE SOON` 的未就绪工单；下方用 `<DynamicTable>` 列出范围内所有工单（单点状态列统一显示 `UNASSESSED` / `NO-GO` / `CONDITIONAL GO` / `READY`）。
- **一键英文风险摘要（含沙箱复制兜底）**：
  - 纯规则拼接英文简报，必须包含 5 段：① Header & Overall Verdict；② Open Hard Blockers；③ Unassessed Blind-Spot Issues；④ Overdue & Due-Soon Schedule Risks；⑤ Waived Hard Blockers (`Marked N/A`) & Pending Standard Follow-ups。
  - 提供 `Copy to Clipboard` 按钮（`try/catch` 调 `navigator.clipboard.writeText`），**同时必须始终在下方渲染只读 `<TextArea value={summaryText} isReadOnly />`** 供手动全选复制兜底。

## 9. 演示数据准备方案（已修正 Overdue 闭环，共 10 条制造业工单）

在测试站点创建项目 **`MES & ERP Plant Cutover (Q4)`**（Key: `CUTOVER`），录入以下 10 条工单（注意 `CUTOVER-10` 设为**昨天到期且故意不点开**，使其同时触发 `UNASSESSED` + `OVERDUE` 双重警报）：

| Issue Key | Type | Summary（英文制造业真实工单标题） | Due Date 设置 | 初始勾选设计 |
| :--- | :--- | :--- | :--- | :--- |
| `CUTOVER-1` | Story | `CNC Machining & Assembly BOM Master Cutover` | 5 天后 | 已全部勾完（100% `READY`） |
| `CUTOVER-2` | Story | `Warehouse Stocktake Freeze & Opening GL Balance` | 明天（演示 `DUE SOON`） | 仅差 `S2` 期初账实核对未勾（关键 `NO-GO` 阻塞演示点） |
| `CUTOVER-3` | Story | `Packing Line Barcode Printing & Shop-Floor Terminals` | 明天（演示 `DUE SOON`） | Blocker 全勾，仅留 `S4b` KPI 看板未勾（演示 `CONDITIONAL GO`） |
| `CUTOVER-4` | Story | `Procurement & Subcontracting Role Permissions` | 3 天后 | 全勾，且将 `S4a` 车间硬件终端标为 `N/A`（演示 `Blockers Marked N/A = 1` 审计留痕 + `READY`） |
| `CUTOVER-5` | Task | `Migrate 42,000 Active Item Masters & Costing Layers` | 今天 | 全勾（100% `READY`） |
| `CUTOVER-6` | Task | `Line-3 Industrial PDA & Zebra Printer Dry-Run` | 2 天后 | 全勾（100% `READY`） |
| `CUTOVER-7` | Task | `FineReport Shop-Floor Andon & OEE Feed Validation` | 5 天后 | 仅留 `T4` 看板取数未勾（`CONDITIONAL GO`） |
| `CUTOVER-8` | Bug | `WIP Backflush Rounding Variance on Work Center B2` | 今天 | 全勾（100% `READY`） |
| `CUTOVER-9` | Bug | `Pallet Label QR Truncation for Long Batch Numbers` | 明天 | 全勾（100% `READY`） |
| `CUTOVER-10` | Task | `Weekend Plant Downtime Notice & Paper Ticket Kit` | **昨天（演示 `OVERDUE`）** | **故意不点开**（同时以 `UNASSESSED` + `OVERDUE` 出现在高危区！） |

*3 分钟演示视频闭环*：开场全局页红灯 `NO-GO`（揪出昨天到期却没人点开过的漏检盲区 `CUTOVER-10`，以及明天到期的平账硬阻塞 `CUTOVER-2`，同时 KPI 清楚展示 `Blockers Marked N/A: 1`） → 点进 `CUTOVER-10` 勾完（逾期与盲区同时清零！） → 点进 `CUTOVER-2` 勾上 `S2` 期初平账 → 回到全局页刷新，红灯瞬间翻为黄灯 `CONDITIONAL GO`（所有硬阻塞清零，仅剩 `S4b` 与 `T4` 两项看板对数待跟进） → 点开 `Generate Cutover Risk Brief` 一键复制出包含豁免留痕与待跟进项的英文上线简报。

## 10. 直接复制给 Antigravity 的开场指令

把本文件保存为工程根目录下的 `cutover-ready-antigravity-spec.md` 后，将下面这段话发给 Antigravity：

> 请先完整阅读工程根目录下的 `cutover-ready-antigravity-spec.md`（Merged v2 唯一实施基准）。我已经用 `forge create` 初始化了当前工程，**请务必保留现有 `manifest.yml` 里的真实 `app.id`**。
> 第一步：请先按规格书第 3、4 节向我展示你将修改的 `manifest.yml`、`package.json` 依赖和完整文件清单，**等我回复确认后**再开始编写全部业务代码。
> 硬性红线提醒：
> 1. 纯 `@forge/react` UI Kit（`render: native`），两个前端入口都必须用 `ForgeReconciler.render` 挂载，`.jsx` 严禁出现任何小写原生 HTML 标签（`div`/`span` 等），`ProgressBar` 的 `value` 必须传 `0~1` 小数。
> 2. Jira 搜索必须用 `POST /rest/api/3/search/jql` 并按规格书第 7 节实现 `nextPageToken` 分页与三重防死循环去重。
> 3. 存储必须用 `@forge/kvs` 的 `kvs` 和 `WhereConditions.beginsWith('cutover:issue:')`（带 `.limit(100)` 与 `nextCursor` 循环）；保存接口必须采用规格书第 7 节的 `saveIssueChecklist` 整表幂等校验写入 + 前端乐观更新串行队列，严禁单项读改写并发丢勾。
> 4. 严格按规格书第 6 节实现按项加权就绪率、`Blockers Marked N/A` 计数、空项目 `EmptyState` 区分以及单点 `READY` / 全局 `CUTOVER READY` 四态状态机。
