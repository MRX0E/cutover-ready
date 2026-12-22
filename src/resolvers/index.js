/**
 * Cutover Ready — Forge Backend Resolvers (src/resolvers/index.js)
 *
 * Implements all backend endpoints invoked via `@forge/bridge` from the Issue Panel
 * (`jira:issuePanel`) and Global Page (`jira:globalPage`).
 *
 * Security & Reliability Guarantees:
 * 1. User-Context Authorization: All Jira Cloud REST API v3 calls use `api.asUser().requestJira(...)`
 *    so Jira natively enforces project and issue browse permissions for the current user.
 * 2. Safe URL Construction: Uses `@forge/api` `route` tagged templates without manual
 *    `encodeURIComponent()` wrapping to avoid double-encoding 400 errors.
 * 3. Idempotent Validated Checklist Saves: `saveIssueChecklist` never trusts client-supplied
 *    `issueType` or `projectKey`. It fetches live issue metadata from Jira first, validates every
 *    submitted `itemId` and state against the authentic template, and overwrites the full KVS
 *    record atomically to eliminate read-modify-write race conditions during rapid clicks.
 * 4. Triple-Guarded JQL Pagination: `POST /rest/api/3/search/jql` uses `nextPageToken` (never the
 *    removed `/rest/api/3/search` or deprecated `startAt`) with a 10-page cap, `seenTokens` cycle
 *    detection, and `issueMap` deduplication (`addedThisPage === 0` break).
 * 5. Full KVS Prefix Scan: Uses `@forge/kvs` `WhereConditions.beginsWith('cutover:issue:')` with
 *    `.limit(100)` and `nextCursor` pagination before performing an in-memory Left Join.
 */

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import {
  ITEM_STATES,
  VALID_ITEM_STATE_SET,
  resolveChecklistTemplate
} from '../config/checklists';
import {
  SCOPE_MODES,
  aggregateGlobalReadiness,
  evaluateIssueReadiness,
  getTodayDateString
} from '../utils/readiness';

const resolver = new Resolver();

/**
 * Key prefix for per-issue cutover records in Forge Key-Value Store (`@forge/kvs`).
 * Full key format: `cutover:issue:${issue.id}` (using Jira's immutable numeric string ID).
 */
const KVS_ISSUE_PREFIX = 'cutover:issue:';

/**
 * Builds the canonical KVS storage key for a Jira issue ID.
 *
 * @param {string | number} issueId - Immutable Jira `issue.id`.
 * @returns {string}
 */
function buildIssueKvsKey(issueId) {
  return `${KVS_ISSUE_PREFIX}${String(issueId).trim()}`;
}

/**
 * Extracts and validates the target Jira issue identifier from either the Forge UI extension
 * context (`req.context.extension.issue.id`) or an explicit fallback payload parameter.
 *
 * @param {object} req - Forge resolver request object.
 * @returns {string} Non-empty issue ID or key string.
 */
function resolveTargetIssueId(req) {
  const contextIssueId = req?.context?.extension?.issue?.id;
  const payloadIssueId = req?.payload?.issueId;
  const candidate = String(contextIssueId ?? payloadIssueId ?? '').trim();

  if (!candidate) {
    throw new Error('Unable to determine target Jira issue ID from extension context or payload.');
  }
  return candidate;
}

/**
 * Escapes double quotes and backslashes before embedding a project key inside a JQL string literal.
 *
 * @param {string} rawValue - Raw project key string.
 * @returns {string} JQL-safe escaped string.
 */
function escapeJqlLiteral(rawValue) {
  return String(rawValue || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

/**
 * Fetches authentic metadata (`summary`, `issuetype`, `status`, `duedate`, `priority`, `project`)
 * for a single Jira issue as the current user.
 *
 * @param {string} issueIdOrKey - Jira issue ID or issue key.
 * @returns {Promise<object>} Raw Jira REST API v3 issue object.
 */
async function fetchLiveJiraIssue(issueIdOrKey) {
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${issueIdOrKey}?fields=summary,issuetype,status,duedate,priority,project`,
      {
        headers: {
          Accept: 'application/json'
        }
      }
    );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to fetch Jira issue ${issueIdOrKey} (${res.status}): ${errText}`);
  }

  return res.json();
}

/**
 * Fetches the site's issue type catalog (`GET /rest/api/3/issuetype`) as the current user
 * and builds a lookup map from immutable `issuetype.id` to its unlocalized `untranslatedName`.
 *
 * Why this matters:
 * Standard issue endpoints (`/rest/api/3/issue/{id}` and `/rest/api/3/search/jql`) localize
 * `fields.issuetype.name` to the caller's Jira profile language (e.g. "故事" / "任务" / "缺陷")
 * and often omit `untranslatedName`. Fetching `/rest/api/3/issuetype` (covered by existing
 * `read:jira-work` scope) provides Jira's official unlocalized `untranslatedName` ("Story",
 * "Task", "Bug") for every issue type ID. Non-fatal on error so bilingual name matching
 * still works as a seamless fallback.
 *
 * @returns {Promise<Map<string, string>>} Map of `issueTypeId -> untranslatedName`.
 */
async function fetchUnlocalizedIssueTypeMap() {
  const typeMap = new Map();
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issuetype`, {
      headers: {
        Accept: 'application/json'
      }
    });
    if (!res.ok) {
      return typeMap;
    }
    const list = await res.json();
    if (Array.isArray(list)) {
      for (const item of list) {
        const id = String(item?.id || '').trim();
        const untranslated = String(item?.untranslatedName || '').trim();
        if (id && untranslated) {
          typeMap.set(id, untranslated);
        }
      }
    }
  } catch {
    // Non-fatal: `resolveChecklistTemplate` falls back to bilingual zh/en name matching.
  }
  return typeMap;
}

/**
 * Enriches a raw Jira issue's `fields.issuetype` object with `untranslatedName` from
 * `issueTypeMap` when not already present on the issue payload.
 *
 * @param {object} jiraIssue - Raw Jira issue object.
 * @param {Map<string, string>} issueTypeMap - Lookup map from `fetchUnlocalizedIssueTypeMap`.
 * @returns {object} The enriched Jira issue object.
 */
function enrichIssueWithUnlocalizedType(jiraIssue, issueTypeMap) {
  const it = jiraIssue?.fields?.issuetype;
  if (!it || typeof it !== 'object') {
    return jiraIssue;
  }
  if (!it.untranslatedName && it.id && issueTypeMap.has(String(it.id))) {
    it.untranslatedName = issueTypeMap.get(String(it.id));
  }
  return jiraIssue;
}

/**
 * Fetches basic metadata (`key`, `name`) for a single Jira project as the current user.
 *
 * @param {string} projectKey - Jira project key.
 * @returns {Promise<{ key: string, name: string }>}
 */
async function fetchProjectMetadata(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`, {
    headers: {
      Accept: 'application/json'
    }
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to fetch Jira project "${projectKey}" (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return {
    key: String(data.key || projectKey),
    name: String(data.name || projectKey)
  };
}

/**
 * Fetches all issues in a Jira project via `POST /rest/api/3/search/jql` using `nextPageToken`
 * cursor pagination and triple infinite-loop protection (Spec Section 7.5):
 * 1. Hard page ceiling (`MAX_PAGES = 10`, up to 1,000 issues).
 * 2. `seenTokens` Set to halt immediately if a duplicate `nextPageToken` is ever returned.
 * 3. `issueMap` deduplication by immutable `String(issue.id)` + `addedThisPage === 0` early break.
 *
 * @param {string} projectKey - Jira project key (e.g., `'CUTOVER'`).
 * @returns {Promise<Array<object>>} Deduplicated array of Jira issue objects.
 */
async function fetchAllProjectIssues(projectKey) {
  const issueMap = new Map();
  const seenTokens = new Set();
  let nextPageToken = undefined;
  const MAX_PAGES = 10;
  const safeProjectKey = escapeJqlLiteral(projectKey);

  for (let page = 0; page < MAX_PAGES; page++) {
    const body = {
      jql: `project = "${safeProjectKey}" ORDER BY duedate ASC, created DESC`,
      maxResults: 100,
      fields: ['summary', 'issuetype', 'status', 'duedate', 'priority', 'project'],
      ...(nextPageToken ? { nextPageToken } : {})
    };

    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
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
        addedThisPage += 1;
      }
    }

    if (
      data.isLast ||
      !data.nextPageToken ||
      seenTokens.has(data.nextPageToken) ||
      addedThisPage === 0
    ) {
      break;
    }

    seenTokens.add(data.nextPageToken);
    nextPageToken = data.nextPageToken;
  }

  return Array.from(issueMap.values());
}

/**
 * Scans all stored cutover checklist records in Forge Key-Value Store (`@forge/kvs`)
 * using `WhereConditions.beginsWith('cutover:issue:')` with `.limit(100)` and `nextCursor`
 * cursor pagination.
 *
 * @returns {Promise<Map<string, object>>} Map keyed by immutable `issueId` string to stored KVS record.
 */
async function fetchAllKvsChecklistRecords() {
  const recordMap = new Map();
  const seenCursors = new Set();
  let nextCursor = undefined;
  const MAX_KVS_PAGES = 50;

  for (let page = 0; page < MAX_KVS_PAGES; page++) {
    let queryBuilder = kvs
      .query()
      .where('key', WhereConditions.beginsWith(KVS_ISSUE_PREFIX))
      .limit(100);

    if (nextCursor) {
      queryBuilder = queryBuilder.cursor(nextCursor);
    }

    const pageResult = await queryBuilder.getMany();

    for (const entry of pageResult.results || []) {
      const rawKey = String(entry.key || '');
      const issueIdFromKey = rawKey.startsWith(KVS_ISSUE_PREFIX)
        ? rawKey.slice(KVS_ISSUE_PREFIX.length)
        : String(entry.value?.issueId || '');

      if (issueIdFromKey && entry.value && typeof entry.value === 'object') {
        recordMap.set(issueIdFromKey, entry.value);
      }
    }

    if (!pageResult.nextCursor || seenCursors.has(pageResult.nextCursor)) {
      break;
    }

    seenCursors.add(pageResult.nextCursor);
    nextCursor = pageResult.nextCursor;
  }

  return recordMap;
}

/**
 * 1. `getIssueChecklist`
 * Loads live Jira issue metadata + existing KVS checklist state (if any) for the Issue Panel.
 */
resolver.define('getIssueChecklist', async (req) => {
  const targetIssueId = resolveTargetIssueId(req);
  const [rawIssue, issueTypeMap] = await Promise.all([
    fetchLiveJiraIssue(targetIssueId),
    fetchUnlocalizedIssueTypeMap()
  ]);
  const jiraIssue = enrichIssueWithUnlocalizedType(rawIssue, issueTypeMap);
  const kvsKey = buildIssueKvsKey(jiraIssue.id);
  const kvsRecord = await kvs.get(kvsKey);

  return evaluateIssueReadiness(jiraIssue, kvsRecord);
});

/**
 * 2. `saveIssueChecklist`
 * Idempotent full-table validated checklist write.
 *
 * Why full-table replacement instead of single-item read-modify-write:
 * Rapid user clicks on 3 checkboxes within 1 second would cause concurrent `kvs.get` + `kvs.set`
 * calls to overwrite each other with stale snapshots. By validating and persisting the complete
 * `items` map sent from the client's serial optimistic queue against live Jira issue metadata,
 * every write is self-contained, authenticated, and free of lost checkmarks.
 */
resolver.define('saveIssueChecklist', async (req) => {
  const targetIssueId = resolveTargetIssueId(req);
  const incomingItems = req?.payload?.items;

  if (!incomingItems || typeof incomingItems !== 'object' || Array.isArray(incomingItems)) {
    throw new Error('Invalid checklist payload: `items` must be a non-empty key-value object.');
  }

  const submittedEntries = Object.entries(incomingItems);
  if (submittedEntries.length === 0) {
    throw new Error('Invalid checklist payload: `items` cannot be empty.');
  }

  // Always fetch authentic `issuetype` (enriched with unlocalized `untranslatedName`), `issue.key`, and `project.key` directly from Jira.
  const [rawIssue, issueTypeMap] = await Promise.all([
    fetchLiveJiraIssue(targetIssueId),
    fetchUnlocalizedIssueTypeMap()
  ]);
  const jiraIssue = enrichIssueWithUnlocalizedType(rawIssue, issueTypeMap);
  const issueTypeField = jiraIssue.fields?.issuetype;
  const realIssueType = String(
    issueTypeField?.untranslatedName || issueTypeField?.name || 'Unknown'
  );
  const template = resolveChecklistTemplate(issueTypeField || realIssueType);

  // Strictly validate every submitted itemId and state value against the authentic template.
  for (const [itemId, stateValue] of submittedEntries) {
    if (!template.validItemIdSet.has(itemId)) {
      throw new Error(
        `Invalid checklist item "${itemId}" for Jira issue type "${realIssueType}" (${template.templateLabel}).`
      );
    }
    if (!VALID_ITEM_STATE_SET.has(stateValue)) {
      throw new Error(
        `Invalid state "${String(stateValue)}" for item "${itemId}". Allowed states: DONE, PENDING, NA.`
      );
    }
  }

  // Materialize a clean, complete items dictionary covering every item in the active template.
  const cleanItems = {};
  for (const templateItem of template.items) {
    cleanItems[templateItem.id] = Object.prototype.hasOwnProperty.call(
      incomingItems,
      templateItem.id
    )
      ? incomingItems[templateItem.id]
      : ITEM_STATES.PENDING;
  }

  const record = {
    issueId: String(jiraIssue.id),
    issueKey: String(jiraIssue.key),
    projectKey: String(jiraIssue.fields?.project?.key || ''),
    issueType: realIssueType,
    templateKey: template.templateKey,
    items: cleanItems,
    updatedAt: new Date().toISOString()
  };

  await kvs.set(buildIssueKvsKey(jiraIssue.id), record);

  return evaluateIssueReadiness(jiraIssue, record);
});

/**
 * 3. `resetIssueChecklist`
 * Deletes the issue's stored KVS record so it reverts cleanly to `UNASSESSED` state.
 * Fetches the live Jira issue via `.asUser()` first to enforce browse permissions and
 * return fresh `UNASSESSED` state data in a single round-trip.
 */
resolver.define('resetIssueChecklist', async (req) => {
  const targetIssueId = resolveTargetIssueId(req);
  const [rawIssue, issueTypeMap] = await Promise.all([
    fetchLiveJiraIssue(targetIssueId),
    fetchUnlocalizedIssueTypeMap()
  ]);
  const jiraIssue = enrichIssueWithUnlocalizedType(rawIssue, issueTypeMap);

  await kvs.delete(buildIssueKvsKey(jiraIssue.id));

  return evaluateIssueReadiness(jiraIssue, null);
});

/**
 * 4. `getProjects`
 * Lists up to 50 Jira projects accessible to the current user, ordered alphabetically by name.
 */
resolver.define('getProjects', async () => {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`, {
      headers: {
        Accept: 'application/json'
      }
    });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to list accessible Jira projects (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const projects = (data.values || []).map((proj) => ({
    id: String(proj.id),
    key: String(proj.key),
    name: String(proj.name)
  }));

  return {
    projects,
    total: typeof data.total === 'number' ? data.total : projects.length,
    hasMore: data.isLast === false
  };
});

/**
 * 5. `getGlobalReadiness`
 * Aggregates full manufacturing cutover readiness for a selected Jira project:
 * - Step A: Paginated `POST /rest/api/3/search/jql` with triple loop/dedup protection.
 * - Step B: Paginated `@forge/kvs` `beginsWith('cutover:issue:')` scan (`limit(100)` + `nextCursor`).
 * - Step C: In-memory Left Join + weighted readiness math + 4-state verdict + 5-section English Risk Brief.
 */
resolver.define('getGlobalReadiness', async (req) => {
  const projectKey = String(req?.payload?.projectKey || '').trim();
  if (!projectKey) {
    throw new Error('A valid `projectKey` is required to compute global cutover readiness.');
  }

  const requestedScope =
    req?.payload?.scopeMode === SCOPE_MODES.ASSESSED_ONLY
      ? SCOPE_MODES.ASSESSED_ONLY
      : SCOPE_MODES.ALL;

  // Execute Jira project lookup, JQL issue pagination, unlocalized issue-type catalog, and KVS prefix scan concurrently.
  const [projectMeta, projectIssues, issueTypeMap, kvsRecordMap] = await Promise.all([
    fetchProjectMetadata(projectKey),
    fetchAllProjectIssues(projectKey),
    fetchUnlocalizedIssueTypeMap(),
    fetchAllKvsChecklistRecords()
  ]);

  const todayStr = getTodayDateString();

  // In-memory Left Join: every live Jira issue in the project is enriched with unlocalized type metadata and matched with its optional KVS record.
  const evaluatedIssues = projectIssues.map((rawIssue) => {
    const jiraIssue = enrichIssueWithUnlocalizedType(rawIssue, issueTypeMap);
    const matchedRecord = kvsRecordMap.get(String(jiraIssue.id)) || null;
    return evaluateIssueReadiness(jiraIssue, matchedRecord, todayStr);
  });

  return aggregateGlobalReadiness({
    evaluatedIssues,
    project: projectMeta,
    scopeMode: requestedScope,
    todayStr,
    generatedAt: new Date().toISOString()
  });
});

export const handler = resolver.getDefinitions();
