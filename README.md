# Cutover Ready — Manufacturing ERP & MES Go-Live Gatekeeper

**Cutover Ready** is an Atlassian Forge application for **Jira Cloud** built to govern high-stakes manufacturing ERP, MES, and shop-floor system cutovers. Instead of relying on scattered spreadsheets during a weekend plant shutdown, Cutover Ready embeds structured, domain-specific go-live checklists directly into every Jira issue and aggregates item-weighted readiness, unassessed blind spots, schedule risks, and hard-blocker waivers into a single plant-level go-live gatekeeper dashboard.

---

## Key Features

- **Issue Panel Four-State Gatekeeping (`jira:issuePanel`)**
  - Automatically matches Jira issues to manufacturing cutover templates by unlocalized / bilingual issue type: **Story** (9 checks), **Task** (6 checks), **Bug** (4 checks), and a safe **Default (Story) Template** fallback for unrecognized types.
  - Organizes every check across four unified manufacturing domains:
    1. *Data Migration & Balances*
    2. *Shop-Floor & UAT Validation*
    3. *Training & Role Access*
    4. *Cutover & Fallback Readiness*
  - Evaluates a strict four-state single-issue verdict: **`UNASSESSED`**, **`NO-GO`**, **`CONDITIONAL GO`**, or **`READY`**.
  - Built-in **All-`N/A` Anti-Cheat Guard**: marking every item on an issue as `N/A` forces `0%` readiness and a **`NO-GO` (`INVALID (ALL N/A)`)** status rather than inflating completion to `100%`.
  - **Optimistic Serial Save Queue**: instant client-side UI updates backed by a serialized Promise queue and idempotent server-side full-record validation to prevent lost checkmarks during rapid clicks.

- **Global Cutover Command Center (`jira:globalPage`)**
  - **Item-Weighted Readiness Engine**: computes project-wide and domain-level readiness weighted by applicable checklist items (never a naive average of per-issue percentages), charging full template weight against unassessed and invalid all-`N/A` issues.
  - **Project-Wide Four-State Verdict Machine**: **`NOT ASSESSED`**, **`NO-GO`**, **`CONDITIONAL GO`**, and **`CUTOVER READY`** (plus dedicated `EmptyState` detection when a Jira project has zero issues).
  - **Scope Mode Toggle**: switch between *All Project Issues* (default, treating untouched issues as full blind-spot risk) and *Assessed Issues Only*.
  - **Executive KPIs & Visualizations**: six KPI cards, a domain readiness `HorizontalBarChart`, a domain breakdown table, and a sortable `DynamicTable` with direct links to every Jira issue.

- **Unassessed Blind-Spot & 72-Hour Schedule Risk Detection**
  - Surfaces untouched Jira issues (*Unassessed Blind Spots*) that have never been opened for readiness verification so forgotten plant cutover tasks block premature go-live in `ALL` scope.
  - Flags non-`READY` issues as **`OVERDUE`** (`duedate < today`) or **`DUE SOON`** (due within 72 hours) in a dedicated high-priority watchlist.

- **`Blockers Marked N/A` Waiver Auditing**
  - Explicitly counts and lists every one-veto `BLOCKER` check waived via `Mark N/A` across the issue panel, global KPI bar, watchlist, and exported risk brief for complete audit transparency.

- **One-Click Executive Cutover Risk Brief**
  - Generates a deterministic, rule-based 5-section English go-live readiness brief (*Header & Verdict*, *Open Hard Blockers*, *Unassessed Blind-Spot Issues*, *Overdue & Due-Soon Schedule Risks*, and *Waived Hard Blockers & Pending Standard Follow-ups*).
  - Provides a **Copy to Clipboard** action alongside an always-rendered read-only `TextArea` fallback for strict browser sandboxes.

---

## Tech Stack & Architecture

- **Frontend**: 100% native **Atlassian Forge UI Kit** (`@forge/react` v12+, `render: native`) across both `jira:issuePanel` and `jira:globalPage`, communicating with backend resolvers via `@forge/bridge`.
- **Storage**: **Forge Key-Value Store (`@forge/kvs`)** using `cutover:issue:${issueId}` keys, idempotent validated full-record writes, and cursor-paginated `WhereConditions.beginsWith('cutover:issue:')` scans (`.limit(100)` + `nextCursor`).
- **Product APIs**: **Jira Cloud REST API v3** via `@forge/api` (`api.asUser().requestJira(...)`), utilizing `POST /rest/api/3/search/jql` with `nextPageToken` cursor pagination and triple loop/deduplication protection.
- **100% Runs on Atlassian (Zero Data Egress)**: Zero external HTTP calls (`external.fetch` is not declared), zero third-party services, and zero LLM egress. Operates strictly within minimal Forge scopes (`read:jira-work` and `storage:app`).

---

## Deployment & Installation

### Prerequisites

- Node.js `22.x` and npm
- Atlassian Forge CLI (`npm install -g @forge/cli`) authenticated via `forge login`

Install project dependencies:

```bash
npm install
```

Validate manifest and source code:

```bash
npm run lint
forge lint
```

### 1. Development Environment

Deploy and install to a Jira Cloud test site in the `development` environment:

```bash
forge deploy --non-interactive -e development

forge install --non-interactive --site <your-site.atlassian.net> --product jira --environment development
```

### 2. Production Environment

Deploy and install to a Jira Cloud site in the `production` environment:

```bash
forge deploy --non-interactive -e production

forge install --non-interactive --site <your-site.atlassian.net> --product jira --environment production
```

> **Note**: Once installed on a site, code-only updates require only `forge deploy --non-interactive -e <environment>`. If scopes or permissions in `manifest.yml` are modified later, add `--upgrade` to the `forge install` command.

---

## Seeding Demo Data (`scripts/seed-demo.mjs`)

An idempotent Node.js seeding script (`scripts/seed-demo.mjs`) is included to create the **`CUTOVER`** (*Cutover Demo*) Jira Software project and populate **`CUTOVER-1` through `CUTOVER-10`** with realistic manufacturing ERP/MES summaries, issue types (`Story`, `Task`, `Bug`), and relative due dates (including `CUTOVER-10` set to **yesterday** to demonstrate `UNASSESSED` + `OVERDUE` blind-spot detection).

The script only creates Jira project/issue records via REST API v3 and intentionally leaves Forge KVS untouched so checklist states can be demonstrated interactively in the Jira UI. Re-running the script will skip existing issues without creating duplicates and print each issue's `key` and `id`.

### Environment Variables

| Variable | Required | Description |
| :--- | :--- | :--- |
| `JIRA_EMAIL` | **Yes** | Your Atlassian account email address |
| `JIRA_API_TOKEN` | **Yes** | Your Atlassian API token (create at `id.atlassian.com/manage-profile/security/api-tokens`) |
| `JIRA_BASE_URL` | No | Target Jira Cloud site URL (defaults to `https://one-atlas-tneh.atlassian.net`) |

### Run Commands

**PowerShell (Windows):**

```powershell
$env:JIRA_EMAIL="your-email@example.com"
$env:JIRA_API_TOKEN="<YOUR_JIRA_API_TOKEN>"
$env:JIRA_BASE_URL="https://your-site.atlassian.net"
node scripts/seed-demo.mjs
```

**Bash (macOS / Linux / WSL):**

```bash
JIRA_EMAIL="your-email@example.com" \
JIRA_API_TOKEN="<YOUR_JIRA_API_TOKEN>" \
JIRA_BASE_URL="https://your-site.atlassian.net" \
node scripts/seed-demo.mjs
```

---

## Known Limitations

1. **Project Selector Capacity (Up to 50 Projects)**: The Global Page project dropdown queries `GET /rest/api/3/project/search?maxResults=50&orderBy=name` and displays up to **50** accessible Jira projects ordered alphabetically.
2. **JQL Issue Pagination Cap (Up to 10 Pages / 1,000 Issues)**: Project-wide aggregation paginates `POST /rest/api/3/search/jql` (`maxResults: 100` per page) with a hard safety ceiling of **10 pages** (up to **1,000 issues** per project) to stay well within Forge function execution timeouts.
