/**
 * Cutover Ready — Idempotent Jira Demo Data Seeder (scripts/seed-demo.mjs)
 *
 * Provisions the Codegeist 2026 manufacturing demo dataset on Jira Cloud via REST API v3:
 * 1. Creates Jira Software project `CUTOVER` ("Cutover Demo") if it does not already exist.
 * 2. Seeds `CUTOVER-1` through `CUTOVER-10` sequentially (preserving exact 1..10 key numbering)
 *    with issue types, manufacturing summaries, and relative due dates matching Section 9 of
 *    `cutover_ready_antigravity_spec.md` (`CUTOVER-10` due date = yesterday).
 * 3. Automatically ensures the `duedate` field is enabled on project screens if Jira rejects
 *    `duedate` during issue creation.
 * 4. Idempotent across repeated runs: checks existing issues in `CUTOVER` via
 *    `POST /rest/api/3/search/jql` (`nextPageToken`), skips duplicates (refreshing `duedate`
 *    if run on a later calendar day), and prints `key` and `id` for all 10 issues.
 * 5. Does NOT write to Forge KVS — checklist states are left untouched for manual UI interaction.
 *
 * Required Environment Variables:
 *   - JIRA_EMAIL      : Atlassian account email address
 *   - JIRA_API_TOKEN  : Atlassian API token (https://id.atlassian.com/manage-profile/security/api-tokens)
 * Optional Environment Variables:
 *   - JIRA_BASE_URL   : Defaults to "https://one-atlas-tneh.atlassian.net"
 */

const DEFAULT_BASE_URL = 'https://one-atlas-tneh.atlassian.net';
const PROJECT_KEY = 'CUTOVER';
const PROJECT_NAME = 'Cutover Demo';

const rawBaseUrl = (process.env.JIRA_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
const jiraEmail = (process.env.JIRA_EMAIL || '').trim();
const jiraApiToken = (process.env.JIRA_API_TOKEN || '').trim();

if (!jiraEmail || !jiraApiToken) {
  console.error('Error: Missing required environment variables JIRA_EMAIL and/or JIRA_API_TOKEN.');
  console.error('');
  console.error('PowerShell usage example:');
  console.error('  $env:JIRA_EMAIL="your-email@example.com"');
  console.error('  $env:JIRA_API_TOKEN="your-atlassian-api-token"');
  console.error('  node scripts/seed-demo.mjs');
  process.exit(1);
}

const authHeader = `Basic ${Buffer.from(`${jiraEmail}:${jiraApiToken}`).toString('base64')}`;

/**
 * Formats an offset in days from today's UTC date (`YYYY-MM-DD`) so relative due dates
 * align deterministically with the Forge backend resolver (`getTodayDateString()`).
 *
 * @param {string} baseDateStr - Base date in `YYYY-MM-DD` format.
 * @param {number} offsetDays - Integer day offset (e.g. -1 for yesterday, +1 for tomorrow).
 * @returns {string} Shifted `YYYY-MM-DD` string.
 */
function addDays(baseDateStr, offsetDays) {
  const [year, month, day] = baseDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return dt.toISOString().slice(0, 10);
}

const todayStr = new Date().toISOString().slice(0, 10);

/**
 * Canonical 10 manufacturing cutover demo issues from Spec Section 9.
 * Ordered 1..10 so sequential creation in a fresh `CUTOVER` project yields `CUTOVER-1`..`CUTOVER-10`.
 */
const DEMO_ISSUES_SPEC = [
  {
    expectedKey: 'CUTOVER-1',
    type: 'Story',
    summary: 'CNC Machining & Assembly BOM Master Cutover',
    dueOffsetDays: 5,
    descriptionText:
      'Verify multi-level BOM structures, CNC work-center routings, and assembly master data cutover readiness.'
  },
  {
    expectedKey: 'CUTOVER-2',
    type: 'Story',
    summary: 'Warehouse Stocktake Freeze & Opening GL Balance',
    dueOffsetDays: 1,
    descriptionText:
      'Coordinate physical warehouse stocktake freeze window and reconcile opening ERP inventory subledger against General Ledger balances.'
  },
  {
    expectedKey: 'CUTOVER-3',
    type: 'Story',
    summary: 'Packing Line Barcode Printing & Shop-Floor Terminals',
    dueOffsetDays: 1,
    descriptionText:
      'Validate end-of-line packing workstations, barcode scanners, label printers, and shop-floor KPI dashboard feeds.'
  },
  {
    expectedKey: 'CUTOVER-4',
    type: 'Story',
    summary: 'Procurement & Subcontracting Role Permissions',
    dueOffsetDays: 3,
    descriptionText:
      'Configure production buyer, subcontracting coordinator, and material planner role access controls.'
  },
  {
    expectedKey: 'CUTOVER-5',
    type: 'Task',
    summary: 'Migrate 42,000 Active Item Masters & Costing Layers',
    dueOffsetDays: 0,
    descriptionText:
      'Execute staging dry-run and row-count / valuation control-total reconciliation for 42,000 active SKU records.'
  },
  {
    expectedKey: 'CUTOVER-6',
    type: 'Task',
    summary: 'Line-3 Industrial PDA & Zebra Printer Dry-Run',
    dueOffsetDays: 2,
    descriptionText:
      'Verify Wi-Fi roaming, RF scanner latency, and ZPL pallet-tag printing on Assembly Line 3.'
  },
  {
    expectedKey: 'CUTOVER-7',
    type: 'Task',
    summary: 'FineReport Shop-Floor Andon & OEE Feed Validation',
    dueOffsetDays: 5,
    descriptionText:
      'Check downstream reporting pipeline feeding real-time Andon boards and plant OEE dashboards.'
  },
  {
    expectedKey: 'CUTOVER-8',
    type: 'Bug',
    summary: 'WIP Backflush Rounding Variance on Work Center B2',
    dueOffsetDays: 0,
    descriptionText:
      'Fix 4-decimal component backflush rounding discrepancy on Work Center B2 and verify zero GL posting corruption.'
  },
  {
    expectedKey: 'CUTOVER-9',
    type: 'Bug',
    summary: 'Pallet Label QR Truncation for Long Batch Numbers',
    dueOffsetDays: 1,
    descriptionText:
      'Prevent 24-character supplier lot/batch codes from truncating on GS1-128 / QR pallet labels.'
  },
  {
    expectedKey: 'CUTOVER-10',
    type: 'Task',
    summary: 'Weekend Plant Downtime Notice & Paper Ticket Kit',
    dueOffsetDays: -1,
    descriptionText:
      'Distribute plant cutover downtime notice and prepare offline emergency paper move-ticket kits at each work center.'
  }
];

/**
 * Helper wrapper around Node's native `fetch` for Jira Cloud REST API v3 requests.
 *
 * @param {string} path - API path beginning with `/rest/...`
 * @param {object} [options]
 * @param {string} [options.method='GET']
 * @param {object} [options.body]
 * @param {Array<number>} [options.allowStatuses=[]] - Non-2xx HTTP status codes to return without throwing.
 * @returns {Promise<{ status: number, ok: boolean, data: any, rawText: string }>}
 */
async function jiraRequest(path, { method = 'GET', body, allowStatuses = [] } = {}) {
  const url = `${rawBaseUrl}${path}`;
  const headers = {
    Authorization: authHeader,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  const rawText = await res.text();
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!res.ok && !allowStatuses.includes(res.status)) {
    throw new Error(`Jira API ${method} ${path} failed (${res.status}): ${rawText}`);
  }

  return { status: res.status, ok: res.ok, data, rawText };
}

/**
 * Builds a minimal Atlassian Document Format (ADF) description payload required by Jira REST API v3.
 *
 * @param {string} text - Plain text paragraph content.
 * @returns {object} ADF document object.
 */
function toAdfDescription(text) {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text
          }
        ]
      }
    ]
  };
}

/**
 * Ensures the Jira Software project `CUTOVER` ("Cutover Demo") exists, creating it if absent.
 *
 * @param {string} leadAccountId - Authenticated user's Atlassian `accountId`.
 * @returns {Promise<object>} Full project details from `GET /rest/api/3/project/CUTOVER`.
 */
async function ensureCutoverProject(leadAccountId) {
  const existing = await jiraRequest(`/rest/api/3/project/${PROJECT_KEY}`, {
    allowStatuses: [404]
  });

  if (existing.ok && existing.data) {
    console.log(
      `[PROJECT] Skipped creation — project ${existing.data.key} ("${existing.data.name}", id=${existing.data.id}) already exists.`
    );
    return existing.data;
  }

  console.log(`[PROJECT] Creating Jira Software project ${PROJECT_KEY} ("${PROJECT_NAME}")...`);

  // Prefer Company-managed Scrum (includes Story, Task, Bug and standard configurable Screens),
  // with automatic fallback to Team-managed Scrum if classic templates are restricted on the site.
  const candidateTemplates = [
    'com.pyxis.greenhopper.jira:gh-simplified-scrum-classic',
    'com.pyxis.greenhopper.jira:gh-simplified-agility-scrum'
  ];

  let createdOk = false;
  let lastErrorText = '';

  for (const templateKey of candidateTemplates) {
    const createRes = await jiraRequest('/rest/api/3/project', {
      method: 'POST',
      body: {
        key: PROJECT_KEY,
        name: PROJECT_NAME,
        projectTypeKey: 'software',
        projectTemplateKey: templateKey,
        description:
          'Manufacturing ERP & MES Go-Live Gatekeeper demo project for Cutover Ready.',
        leadAccountId,
        assigneeType: 'PROJECT_LEAD'
      },
      allowStatuses: [400]
    });

    if (createRes.ok) {
      createdOk = true;
      console.log(
        `[PROJECT] Created project ${PROJECT_KEY} (id=${createRes.data?.id}) using template ${templateKey}.`
      );
      break;
    }
    lastErrorText = createRes.rawText;
  }

  if (!createdOk) {
    throw new Error(
      `Unable to create project ${PROJECT_KEY} (check if ${PROJECT_KEY} is sitting in Jira Project Trash): ${lastErrorText}`
    );
  }

  // Re-fetch full project payload so `issueTypes` metadata is populated.
  const fullProject = await jiraRequest(`/rest/api/3/project/${PROJECT_KEY}`);
  return fullProject.data;
}

/**
 * Resolves project-scoped Issue Type IDs for `Story`, `Task`, and `Bug` from the project object.
 * Using project-scoped `issuetype.id` avoids global duplicate-name collisions in Jira Cloud.
 *
 * @param {object} projectData - Project JSON returned by `GET /rest/api/3/project/CUTOVER`.
 * @returns {Record<string, { id: string, name: string }>}
 */
function buildIssueTypeLookup(projectData) {
  const availableTypes = (projectData.issueTypes || []).filter((t) => !t.subtask);
  const byLowerName = new Map();

  // Support both English names, Jira Cloud's `untranslatedName`, and common zh-CN aliases.
  const aliasMap = {
    故事: 'story',
    任务: 'task',
    缺陷: 'bug',
    故障: 'bug'
  };

  for (const it of availableTypes) {
    const entry = {
      id: String(it.id),
      name: String(it.name)
    };
    const rawName = String(it.name || '').trim().toLowerCase();
    const untranslated = String(it.untranslatedName || '').trim().toLowerCase();

    if (rawName) {
      byLowerName.set(rawName, entry);
      if (aliasMap[rawName] && !byLowerName.has(aliasMap[rawName])) {
        byLowerName.set(aliasMap[rawName], entry);
      }
    }
    if (untranslated && !byLowerName.has(untranslated)) {
      byLowerName.set(untranslated, entry);
    }
  }

  const required = ['story', 'task', 'bug'];
  const lookup = {};

  for (const reqName of required) {
    if (byLowerName.has(reqName)) {
      lookup[reqName] = byLowerName.get(reqName);
    } else if (availableTypes.length > 0) {
      // Safe fallback if a custom localized project lacks one of the standard English names.
      const fallback = byLowerName.get('task') || availableTypes[0];
      console.warn(
        `[WARN] Issue type "${reqName}" not found in project ${PROJECT_KEY}; falling back to "${fallback.name}" (id=${fallback.id}).`
      );
      lookup[reqName] = { id: String(fallback.id), name: String(fallback.name) };
    } else {
      throw new Error(`Project ${PROJECT_KEY} has no non-subtask issue types available.`);
    }
  }

  return lookup;
}

/**
 * Self-healing helper: if Jira's default Scrum Create/Edit Screen does not yet include the
 * system `duedate` field, adds `duedate` to the default screen and all screens mapped to the project.
 *
 * @param {string} projectId - Numeric Jira project ID string.
 */
async function ensureDueDateOnProjectScreens(projectId) {
  console.log(
    `[SCREEN] Ensuring "duedate" field is enabled on Create/Edit screens for project ${PROJECT_KEY}...`
  );

  // 1. Attempt shortcut endpoint for the site default screen.
  await jiraRequest('/rest/api/3/screens/addToDefault/duedate', {
    method: 'POST',
    allowStatuses: [400, 403, 404]
  });

  // 2. Discover project-specific Issue Type Screen Scheme -> Screen Schemes -> Screens -> Tabs.
  const itssRes = await jiraRequest(
    `/rest/api/3/issuetypescreenscheme/project?projectId=${encodeURIComponent(projectId)}`,
    { allowStatuses: [400, 403, 404] }
  );
  const itssValues = itssRes.data?.values || [];
  if (itssValues.length === 0) {
    return;
  }

  const itssId = itssValues[0]?.issueTypeScreenScheme?.id;
  if (!itssId) {
    return;
  }

  const mappingRes = await jiraRequest(
    `/rest/api/3/issuetypescreenscheme/mapping?issueTypeScreenSchemeId=${encodeURIComponent(itssId)}`,
    { allowStatuses: [400, 403, 404] }
  );

  const screenSchemeIds = [
    ...new Set(
      (mappingRes.data?.values || [])
        .map((m) => m.screenSchemeId)
        .filter(Boolean)
    )
  ];

  const screenIds = new Set();
  for (const ssId of screenSchemeIds) {
    const ssRes = await jiraRequest(
      `/rest/api/3/screenscheme?id=${encodeURIComponent(ssId)}`,
      { allowStatuses: [400, 403, 404] }
    );
    for (const scheme of ssRes.data?.values || []) {
      const screens = scheme.screens || {};
      for (const sid of [screens.default, screens.create, screens.edit, screens.view]) {
        if (sid) {
          screenIds.add(String(sid));
        }
      }
    }
  }

  for (const screenId of screenIds) {
    const tabsRes = await jiraRequest(`/rest/api/3/screens/${screenId}/tabs`, {
      allowStatuses: [400, 403, 404]
    });
    for (const tab of tabsRes.data || []) {
      await jiraRequest(`/rest/api/3/screens/${screenId}/tabs/${tab.id}/fields`, {
        method: 'POST',
        body: { fieldId: 'duedate' },
        allowStatuses: [400, 403, 404]
      });
    }
  }
}

/**
 * Fetches all existing issues in `CUTOVER` using `POST /rest/api/3/search/jql` (`nextPageToken`)
 * so repeated executions remain strictly idempotent and never create duplicate issues.
 *
 * @returns {Promise<Map<string, { id: string, key: string, summary: string, duedate: string | null, issueType: string }>>}
 */
async function fetchExistingProjectIssuesBySummary() {
  const summaryMap = new Map();
  const seenTokens = new Set();
  let nextPageToken = undefined;

  for (let page = 0; page < 10; page++) {
    const res = await jiraRequest('/rest/api/3/search/jql', {
      method: 'POST',
      body: {
        jql: `project = "${PROJECT_KEY}" ORDER BY created ASC`,
        maxResults: 100,
        fields: ['summary', 'issuetype', 'duedate'],
        ...(nextPageToken ? { nextPageToken } : {})
      }
    });

    const issues = res.data?.issues || [];
    for (const iss of issues) {
      const normSummary = String(iss.fields?.summary || '').trim().toLowerCase();
      if (normSummary && !summaryMap.has(normSummary)) {
        summaryMap.set(normSummary, {
          id: String(iss.id),
          key: String(iss.key),
          summary: String(iss.fields?.summary || ''),
          duedate: iss.fields?.duedate || null,
          issueType: String(iss.fields?.issuetype?.name || '')
        });
      }
    }

    if (
      res.data?.isLast ||
      !res.data?.nextPageToken ||
      seenTokens.has(res.data.nextPageToken) ||
      issues.length === 0
    ) {
      break;
    }
    seenTokens.add(res.data.nextPageToken);
    nextPageToken = res.data.nextPageToken;
  }

  return summaryMap;
}

/**
 * Creates a single demo issue (or skips creation if an issue with the same summary already exists).
 * If Jira initially rejects `duedate` due to screen configuration, self-heals the project screens once
 * and retries automatically.
 */
async function seedSingleIssue({
  spec,
  projectId,
  issueTypeLookup,
  existingBySummary,
  screenState
}) {
  const targetDueDate = addDays(todayStr, spec.dueOffsetDays);
  const normSummary = spec.summary.trim().toLowerCase();
  const existing = existingBySummary.get(normSummary);

  if (existing) {
    // Keep relative due dates fresh if the script is re-run on a new day before recording the demo.
    if (existing.duedate !== targetDueDate) {
      const updateRes = await jiraRequest(`/rest/api/3/issue/${existing.key}`, {
        method: 'PUT',
        body: { fields: { duedate: targetDueDate } },
        allowStatuses: [400]
      });

      if (!updateRes.ok && !screenState.healed) {
        await ensureDueDateOnProjectScreens(projectId);
        screenState.healed = true;
        await jiraRequest(`/rest/api/3/issue/${existing.key}`, {
          method: 'PUT',
          body: { fields: { duedate: targetDueDate } }
        });
      }

      return {
        key: existing.key,
        id: existing.id,
        type: existing.issueType || spec.type,
        dueDate: targetDueDate,
        action: 'EXISTS (DUE DATE REFRESHED)',
        summary: spec.summary
      };
    }

    return {
      key: existing.key,
      id: existing.id,
      type: existing.issueType || spec.type,
      dueDate: existing.duedate,
      action: 'SKIPPED (EXISTS)',
      summary: spec.summary
    };
  }

  const matchedType = issueTypeLookup[spec.type.toLowerCase()];
  const payload = {
    fields: {
      project: { key: PROJECT_KEY },
      summary: spec.summary,
      issuetype: { id: matchedType.id },
      duedate: targetDueDate,
      description: toAdfDescription(spec.descriptionText)
    }
  };

  let createRes = await jiraRequest('/rest/api/3/issue', {
    method: 'POST',
    body: payload,
    allowStatuses: [400]
  });

  // If `duedate` is blocked by the project's initial Create Screen, add `duedate` to project screens and retry.
  if (!createRes.ok && createRes.data?.errors?.duedate && !screenState.healed) {
    await ensureDueDateOnProjectScreens(projectId);
    screenState.healed = true;
    createRes = await jiraRequest('/rest/api/3/issue', {
      method: 'POST',
      body: payload,
      allowStatuses: [400]
    });
  }

  // Final fallback: if a custom field configuration still hides `duedate` on Create, create first and PUT `duedate`.
  if (!createRes.ok && createRes.data?.errors?.duedate) {
    const { duedate: _omitted, ...fieldsWithoutDue } = payload.fields;
    const fallbackCreate = await jiraRequest('/rest/api/3/issue', {
      method: 'POST',
      body: { fields: fieldsWithoutDue }
    });
    await jiraRequest(`/rest/api/3/issue/${fallbackCreate.data.key}`, {
      method: 'PUT',
      body: { fields: { duedate: targetDueDate } },
      allowStatuses: [400]
    });
    createRes = fallbackCreate;
  } else if (!createRes.ok) {
    throw new Error(
      `Failed to create issue "${spec.summary}" (${createRes.status}): ${createRes.rawText}`
    );
  }

  return {
    key: String(createRes.data.key),
    id: String(createRes.data.id),
    type: matchedType.name,
    dueDate: targetDueDate,
    action: 'CREATED',
    summary: spec.summary
  };
}

async function main() {
  console.log('====================================================================');
  console.log(`Cutover Ready — Demo Data Seeder (${rawBaseUrl})`);
  console.log(`Reference Date (UTC): ${todayStr}`);
  console.log('====================================================================');

  // 1. Authenticate and retrieve caller's Atlassian accountId for project lead assignment.
  const myselfRes = await jiraRequest('/rest/api/3/myself');
  const me = myselfRes.data;
  console.log(`[AUTH] Authenticated as ${me.displayName} (${me.emailAddress || jiraEmail})`);

  // 2. Ensure software project CUTOVER ("Cutover Demo") exists.
  const projectData = await ensureCutoverProject(me.accountId);
  const projectId = String(projectData.id);
  const issueTypeLookup = buildIssueTypeLookup(projectData);

  // 3. Query existing issues in CUTOVER for idempotency.
  const existingBySummary = await fetchExistingProjectIssuesBySummary();
  console.log(
    `[SCAN] Found ${existingBySummary.size} existing issue(s) in project ${PROJECT_KEY}.`
  );

  // 4. Sequentially seed CUTOVER-1 through CUTOVER-10 so issue numbers stay strictly ordered.
  const screenState = { healed: false };
  const results = [];

  for (const spec of DEMO_ISSUES_SPEC) {
    const itemResult = await seedSingleIssue({
      spec,
      projectId,
      issueTypeLookup,
      existingBySummary,
      screenState
    });
    results.push(itemResult);
    console.log(
      `[${itemResult.action}] key=${itemResult.key} | id=${itemResult.id} | type=${itemResult.type} | due=${itemResult.dueDate} | "${itemResult.summary}"`
    );
  }

  console.log('');
  console.log('====================================================================');
  console.log(`Seed Summary (${results.length} issues in ${PROJECT_KEY}):`);
  console.log('--------------------------------------------------------------------');
  for (const row of results) {
    console.log(
      `${row.key.padEnd(11)} | id: ${row.id.padEnd(8)} | ${row.type.padEnd(6)} | due: ${row.dueDate} | ${row.action}`
    );
  }
  console.log('====================================================================');
}

main().catch((err) => {
  console.error('');
  console.error('[FATAL] Demo seeding failed:');
  console.error(err?.message || err);
  process.exit(1);
});
