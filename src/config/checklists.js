/**
 * Manufacturing ERP & MES Cutover Checklist Configuration (src/config/checklists.js)
 *
 * This shared module defines the domain-specific go-live readiness checklists used by both
 * the Forge backend resolvers and the Forge UI Kit frontends (`issue-panel.jsx` and `global-page.jsx`).
 *
 * Design principles:
 * 1. Unified 4 Manufacturing Groups: Every issue template maps its checks into the exact same
 *    four `groupId` buckets so global readiness charts and cross-issue aggregations remain consistent.
 * 2. Two-Tier Gatekeeping Severity:
 *    - `BLOCKER`: Hard go-live gate. Any pending `BLOCKER` triggers a `NO-GO` verdict.
 *    - `STANDARD`: Operational follow-up check. Pending `STANDARD` items (when all `BLOCKER`s pass)
 *      yield a `CONDITIONAL GO` verdict.
 * 3. Safe Default Fallback: Unrecognized Jira issue types (e.g. `Epic`, `Sub-task`, or custom plant
 *    issue types) automatically fall back to the comprehensive 9-item `Story` template and display
 *    `Default (Story) Template` so no work item slips through cutover governance.
 */

/**
 * Valid checklist item states stored in Forge Key-Value Store (`@forge/kvs`).
 */
export const ITEM_STATES = Object.freeze({
  PENDING: 'PENDING',
  DONE: 'DONE',
  NA: 'NA'
});

/**
 * Set of valid item state strings for fast O(1) payload validation in backend resolvers.
 */
export const VALID_ITEM_STATE_SET = new Set([
  ITEM_STATES.PENDING,
  ITEM_STATES.DONE,
  ITEM_STATES.NA
]);

/**
 * Check severity levels:
 * - `BLOCKER`: One-veto hard stop for plant/ERP cutover.
 * - `STANDARD`: Non-blocking hypercare / operational readiness item.
 */
export const ITEM_LEVELS = Object.freeze({
  BLOCKER: 'BLOCKER',
  STANDARD: 'STANDARD'
});

/**
 * Unified four manufacturing cutover readiness groups (`CHECKLIST_GROUPS`).
 * Order here controls the display order in both the Issue Panel and Global Page charts.
 */
export const CHECKLIST_GROUPS = Object.freeze([
  Object.freeze({
    id: 'data_migration',
    label: 'Data Migration & Balances',
    shortLabel: 'Data Migration'
  }),
  Object.freeze({
    id: 'shop_floor_uat',
    label: 'Shop-Floor & UAT Validation',
    shortLabel: 'Shop-Floor & UAT'
  }),
  Object.freeze({
    id: 'training_access',
    label: 'Training & Role Access',
    shortLabel: 'Training & Access'
  }),
  Object.freeze({
    id: 'cutover_fallback',
    label: 'Cutover & Fallback Readiness',
    shortLabel: 'Cutover & Fallback'
  })
]);

/**
 * Lookup map from `groupId` to group metadata for O(1) access during aggregation.
 */
export const GROUP_BY_ID = Object.freeze(
  CHECKLIST_GROUPS.reduce((acc, group) => {
    acc[group.id] = group;
    return acc;
  }, {})
);

/**
 * Story (& Default Fallback) Checklist — 9 items total (6 BLOCKER + 3 STANDARD).
 * Covers end-to-end business process cutover across master data, inventory/GL reconciliation,
 * shop-floor hardware & UAT, operator training/roles, and rollback fallback plans.
 */
export const STORY_CHECKLIST_ITEMS = Object.freeze([
  Object.freeze({
    id: 'S1',
    groupId: 'data_migration',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Master data dry-run verified (Item Master, multi-level BOM & routings)'
  }),
  Object.freeze({
    id: 'S2',
    groupId: 'data_migration',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Stocktake freeze & opening inventory / GL balances reconciled'
  }),
  Object.freeze({
    id: 'S3',
    groupId: 'shop_floor_uat',
    level: ITEM_LEVELS.BLOCKER,
    label: 'End-to-end UAT signed off; critical defects cleared'
  }),
  Object.freeze({
    id: 'S4a',
    groupId: 'shop_floor_uat',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Shop-floor terminals, barcode scanners & label printers verified'
  }),
  Object.freeze({
    id: 'S4b',
    groupId: 'shop_floor_uat',
    level: ITEM_LEVELS.STANDARD,
    label: 'Management reports & shop-floor KPI dashboards reconciled'
  }),
  Object.freeze({
    id: 'S5',
    groupId: 'training_access',
    level: ITEM_LEVELS.STANDARD,
    label: 'Key users & line operators trained; shop-floor SOP cards distributed'
  }),
  Object.freeze({
    id: 'S6',
    groupId: 'training_access',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Production user roles & data permissions configured'
  }),
  Object.freeze({
    id: 'S7',
    groupId: 'cutover_fallback',
    level: ITEM_LEVELS.STANDARD,
    label: 'Plant cutover window & hypercare floor-support roster confirmed'
  }),
  Object.freeze({
    id: 'S8',
    groupId: 'cutover_fallback',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Database rollback snapshot & offline paper-ticket fallback plan ready'
  })
]);

/**
 * Task Checklist — 6 items total (4 BLOCKER + 2 STANDARD).
 * Tailored for technical cutover tasks, data migration scripts, shop-floor device dry-runs,
 * downstream reporting feeds, and runbook execution steps.
 */
export const TASK_CHECKLIST_ITEMS = Object.freeze([
  Object.freeze({
    id: 'T1',
    groupId: 'data_migration',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Migration script or config package tested on staging snapshot'
  }),
  Object.freeze({
    id: 'T2',
    groupId: 'data_migration',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Row counts & control totals reconciled against legacy source'
  }),
  Object.freeze({
    id: 'T3',
    groupId: 'shop_floor_uat',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Shop-floor hardware connectivity verified (PDA, scanner, label printer)'
  }),
  Object.freeze({
    id: 'T4',
    groupId: 'shop_floor_uat',
    level: ITEM_LEVELS.STANDARD,
    label: 'Downstream report & shop-floor dashboard data feed checked'
  }),
  Object.freeze({
    id: 'T5',
    groupId: 'training_access',
    level: ITEM_LEVELS.STANDARD,
    label: 'Service accounts & operator role permissions granted'
  }),
  Object.freeze({
    id: 'T6',
    groupId: 'cutover_fallback',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Cutover execution timing & rollback steps verified in runbook'
  })
]);

/**
 * Bug Checklist — 4 items total (3 BLOCKER + 1 STANDARD).
 * Tailored for defects & hotfixes prior to plant cutover, verifying zero data corruption,
 * key-user regression sign-off, shift-lead notification, and hotfix revert steps.
 */
export const BUG_CHECKLIST_ITEMS = Object.freeze([
  Object.freeze({
    id: 'B1',
    groupId: 'data_migration',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Verified zero corruption to master data, inventory, or GL postings'
  }),
  Object.freeze({
    id: 'B2',
    groupId: 'shop_floor_uat',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Regression-tested by key user (or signed shop-floor workaround ready)'
  }),
  Object.freeze({
    id: 'B3',
    groupId: 'training_access',
    level: ITEM_LEVELS.STANDARD,
    label: 'Affected shift leads & operators notified of fix or workaround'
  }),
  Object.freeze({
    id: 'B4',
    groupId: 'cutover_fallback',
    level: ITEM_LEVELS.BLOCKER,
    label: 'Hotfix deployment sequence & revert step added to cutover runbook'
  })
]);

/**
 * Registry of canonical checklist templates keyed by normalized issue type (`story`, `task`, `bug`).
 */
export const CHECKLIST_TEMPLATES = Object.freeze({
  story: Object.freeze({
    templateKey: 'story',
    templateLabel: 'Story Template',
    isFallback: false,
    items: STORY_CHECKLIST_ITEMS
  }),
  task: Object.freeze({
    templateKey: 'task',
    templateLabel: 'Task Template',
    isFallback: false,
    items: TASK_CHECKLIST_ITEMS
  }),
  bug: Object.freeze({
    templateKey: 'bug',
    templateLabel: 'Bug Template',
    isFallback: false,
    items: BUG_CHECKLIST_ITEMS
  }),
  default: Object.freeze({
    templateKey: 'story',
    templateLabel: 'Default (Story) Template',
    isFallback: true,
    items: STORY_CHECKLIST_ITEMS
  })
});

/**
 * Normalized lookup table mapping unlocalized English identifiers and localized Chinese
 * Jira issue type names (lowercased, whitespace-stripped) to canonical template keys.
 *
 * Exact token matching guarantees `'子任务'` / `'sub-task'` never falsely matches `'任务'` / `'task'`.
 */
export const ISSUE_TYPE_ALIAS_MAP = Object.freeze({
  story: 'story',
  task: 'task',
  bug: 'bug',
  // Simplified & Traditional Chinese Jira issue type translations
  故事: 'story',
  用户故事: 'story',
  用戶故事: 'story',
  任务: 'task',
  任務: 'task',
  缺陷: 'bug',
  故障: 'bug'
});

/**
 * Normalizes a raw issue type string by trimming, lowercasing, and removing all whitespace.
 *
 * @param {string | undefined | null} rawValue
 * @returns {string}
 */
function normalizeIssueTypeToken(rawValue) {
  return String(rawValue || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

/**
 * Resolves the canonical checklist template from a Jira `issuetype` object or type-name string.
 *
 * Matching priority:
 * 1. If `issueTypeInput` is an object providing Jira's unlocalized `untranslatedName`
 *    (e.g. from `/rest/api/3/issuetype` or `fields.issuetype`), evaluate `untranslatedName` FIRST.
 * 2. Otherwise evaluate the localized `name` (supporting both English `Story`/`Task`/`Bug` and
 *    Chinese `故事`/`任务`/`缺陷`, case-insensitively).
 * 3. Any unrecognized type (e.g. `Epic`/`史诗`, `Sub-task`/`子任务`, or custom types) safely falls
 *    back to the 9-item Story checklist (`Default (Story) Template`).
 *
 * @param {string | { untranslatedName?: string, name?: string, issueType?: string } | undefined | null} issueTypeInput
 * @returns {{
 *   templateKey: string,
 *   templateLabel: string,
 *   isFallback: boolean,
 *   items: ReadonlyArray<{ id: string, groupId: string, level: string, label: string }>,
 *   validItemIdSet: Set<string>
 * }}
 */
export function resolveChecklistTemplate(issueTypeInput) {
  let unlocalizedToken = '';
  let localizedToken = '';

  if (issueTypeInput && typeof issueTypeInput === 'object') {
    unlocalizedToken = normalizeIssueTypeToken(issueTypeInput.untranslatedName);
    localizedToken = normalizeIssueTypeToken(
      issueTypeInput.name ?? issueTypeInput.issueType
    );
  } else {
    localizedToken = normalizeIssueTypeToken(issueTypeInput);
  }

  // Prefer the unlocalized API identifier (`untranslatedName`) whenever available;
  // fall back to localized `name` matching only when `untranslatedName` is absent.
  const effectiveToken = unlocalizedToken || localizedToken;
  const matchedKey = effectiveToken ? ISSUE_TYPE_ALIAS_MAP[effectiveToken] || null : null;
  const baseTemplate = matchedKey
    ? CHECKLIST_TEMPLATES[matchedKey]
    : CHECKLIST_TEMPLATES.default;

  return {
    templateKey: baseTemplate.templateKey,
    templateLabel: baseTemplate.templateLabel,
    isFallback: baseTemplate.isFallback,
    items: baseTemplate.items,
    validItemIdSet: new Set(baseTemplate.items.map((item) => item.id))
  };
}
