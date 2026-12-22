/**
 * Cutover Readiness Calculation Engine & Verdict State Machine (src/utils/readiness.js)
 *
 * Pure, side-effect-free JavaScript functions shared across backend Forge resolvers and
 * frontend UI Kit components. Keeping all readiness math, anti-cheat rules, schedule-risk
 * evaluation, and risk-brief generation in one pure module guarantees 100% consistency
 * between instant optimistic UI updates in the Issue Panel and server-side aggregations
 * on the Global Page.
 */

import {
  CHECKLIST_GROUPS,
  GROUP_BY_ID,
  ITEM_LEVELS,
  ITEM_STATES,
  VALID_ITEM_STATE_SET,
  resolveChecklistTemplate
} from '../config/checklists';

/**
 * Single-issue readiness status constants.
 * IMPORTANT: A completed single issue is ALWAYS labeled `'READY'`.
 * `'CUTOVER READY'` is strictly reserved for the Global Page project-wide verdict.
 */
export const ISSUE_STATUS = Object.freeze({
  UNASSESSED: 'UNASSESSED',
  NO_GO: 'NO-GO',
  CONDITIONAL_GO: 'CONDITIONAL GO',
  READY: 'READY'
});

/**
 * Global project-level readiness verdict constants.
 */
export const GLOBAL_VERDICT = Object.freeze({
  EMPTY_PROJECT: 'EMPTY_PROJECT',
  NOT_ASSESSED: 'NOT ASSESSED',
  NO_GO: 'NO-GO',
  CONDITIONAL_GO: 'CONDITIONAL GO',
  CUTOVER_READY: 'CUTOVER READY'
});

/**
 * Global scope filter modes supported by the Global Page.
 */
export const SCOPE_MODES = Object.freeze({
  ALL: 'ALL',
  ASSESSED_ONLY: 'ASSESSED_ONLY'
});

/**
 * Schedule risk flags for issues that are NOT yet `'READY'`.
 */
export const SCHEDULE_RISK = Object.freeze({
  OVERDUE: 'OVERDUE',
  DUE_SOON: 'DUE SOON'
});

/**
 * Returns today's calendar date formatted as `'YYYY-MM-DD'` in local/UTC calendar format.
 * When a `Date` instance is passed, uses UTC year/month/day (`YYYY-MM-DD`) so backend
 * evaluations remain deterministic across cloud runtimes.
 *
 * @param {Date} [now=new Date()] - Optional reference timestamp.
 * @returns {string} ISO calendar date string (`YYYY-MM-DD`).
 */
export function getTodayDateString(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * Adds an integer number of calendar days to a `'YYYY-MM-DD'` string using pure UTC date math
 * (immune to Daylight Saving Time shifts) and returns the resulting `'YYYY-MM-DD'` string.
 *
 * @param {string} dateStr - Base date in `'YYYY-MM-DD'` format.
 * @param {number} daysToAdd - Number of days to add (can be negative).
 * @returns {string} Shifted date in `'YYYY-MM-DD'` format.
 */
export function addDaysToDateString(dateStr, daysToAdd) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!match) {
    return '';
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, monthIndex, day + daysToAdd));
  return shifted.toISOString().slice(0, 10);
}

/**
 * Maps a single-issue status (`UNASSESSED`, `NO-GO`, `CONDITIONAL GO`, `READY`)
 * to its corresponding `@forge/react` `<Lozenge appearance="...">` semantic value.
 *
 * @param {string} status - Single-issue status string.
 * @returns {'inprogress' | 'removed' | 'moved' | 'success' | 'default'}
 */
export function getIssueStatusAppearance(status) {
  switch (status) {
    case ISSUE_STATUS.UNASSESSED:
      return 'inprogress';
    case ISSUE_STATUS.NO_GO:
      return 'removed';
    case ISSUE_STATUS.CONDITIONAL_GO:
      return 'moved';
    case ISSUE_STATUS.READY:
      return 'success';
    default:
      return 'default';
  }
}

/**
 * Maps a global four-state verdict (`NOT ASSESSED`, `NO-GO`, `CONDITIONAL GO`, `CUTOVER READY`)
 * to both `<Lozenge>` appearance and `<SectionMessage>` appearance tokens.
 *
 * @param {string} verdict - Global verdict string.
 * @returns {{ lozengeAppearance: string, sectionAppearance: string }}
 */
export function getGlobalVerdictAppearance(verdict) {
  switch (verdict) {
    case GLOBAL_VERDICT.NOT_ASSESSED:
      return { lozengeAppearance: 'inprogress', sectionAppearance: 'information' };
    case GLOBAL_VERDICT.NO_GO:
      return { lozengeAppearance: 'removed', sectionAppearance: 'error' };
    case GLOBAL_VERDICT.CONDITIONAL_GO:
      return { lozengeAppearance: 'moved', sectionAppearance: 'warning' };
    case GLOBAL_VERDICT.CUTOVER_READY:
      return { lozengeAppearance: 'success', sectionAppearance: 'success' };
    default:
      return { lozengeAppearance: 'default', sectionAppearance: 'information' };
  }
}

/**
 * Evaluates schedule risk (`OVERDUE` or `DUE SOON`) from an issue's Jira `duedate` (`YYYY-MM-DD`).
 *
 * Rule (Spec Section 6.5):
 * - Schedule risk is ONLY flagged when the issue's single-issue status is NOT `'READY'`.
 *   Once an issue reaches `'READY'`, it is never flagged as overdue or due soon, even if its
 *   historical due date is in the past.
 * - `duedate < today` -> `'OVERDUE'`
 * - `today <= duedate <= today + 3 days` (within next 72 hours) -> `'DUE SOON'`
 *
 * @param {string | null | undefined} dueDate - Jira `fields.duedate` (`YYYY-MM-DD`).
 * @param {string} issueStatus - Evaluated single-issue status.
 * @param {string} [todayStr] - Today's date string (`YYYY-MM-DD`).
 * @returns {'OVERDUE' | 'DUE SOON' | null}
 */
export function evaluateScheduleRisk(dueDate, issueStatus, todayStr = getTodayDateString()) {
  if (!dueDate || issueStatus === ISSUE_STATUS.READY) {
    return null;
  }

  const normalizedDue = String(dueDate).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDue)) {
    return null;
  }

  if (normalizedDue < todayStr) {
    return SCHEDULE_RISK.OVERDUE;
  }

  const dueSoonHorizon = addDaysToDateString(todayStr, 3);
  if (dueSoonHorizon && normalizedDue >= todayStr && normalizedDue <= dueSoonHorizon) {
    return SCHEDULE_RISK.DUE_SOON;
  }

  return null;
}

/**
 * Sanitizes a raw `items` dictionary against the currently matched template's items.
 *
 * Storage fault-tolerance rules (Spec Section 6.1):
 * 1. Any current template item missing from `rawItems` defaults to `'PENDING'`.
 * 2. Any stale `itemId` present in `rawItems` that does NOT belong to the issue's current
 *    template (e.g., if a user converted a Jira `Story` into a `Task`) is silently ignored
 *    and excluded from both numerator and denominator.
 * 3. Any unrecognized state value defaults safely to `'PENDING'`.
 *
 * @param {Record<string, string> | undefined | null} rawItems - Stored item states map.
 * @param {ReadonlyArray<{ id: string }>} templateItems - Active template checklist definitions.
 * @returns {Record<string, 'PENDING' | 'DONE' | 'NA'>} Clean map containing exclusively current template item IDs.
 */
export function sanitizeItemsForTemplate(rawItems, templateItems) {
  const source = rawItems && typeof rawItems === 'object' ? rawItems : {};
  const cleanItems = {};

  for (const item of templateItems) {
    const candidate = source[item.id];
    cleanItems[item.id] = VALID_ITEM_STATE_SET.has(candidate)
      ? candidate
      : ITEM_STATES.PENDING;
  }

  return cleanItems;
}

/**
 * Evaluates full cutover readiness metrics for a single Jira issue combined with its optional
 * Forge KVS checklist record.
 *
 * Handles:
 * - Unassessed state (`!kvsRecord` -> `isAssessed = false`, `0%`, `'UNASSESSED'`).
 * - All-`N/A` anti-cheat guard (`isAssessed && applicableCount === 0` -> `allNaInvalid = true`,
 *   forced `0%`, `'NO-GO'`, warning `"At least one check item must remain applicable."`).
 * - Normal single-issue status state machine (`'NO-GO'` / `'CONDITIONAL GO'` / `'READY'`).
 * - Audit trail extraction for `waivedBlockers` (`BLOCKER` items marked `'NA'`).
 * - Schedule risk detection (`'OVERDUE'` / `'DUE SOON'`) for non-`'READY'` issues.
 *
 * @param {object} jiraIssue - Jira issue metadata (supports either raw Jira REST response or normalized shape).
 * @param {object | null | undefined} kvsRecord - Stored KVS record for `cutover:issue:${issueId}`, or undefined.
 * @param {string} [todayStr] - Reference date (`YYYY-MM-DD`) for schedule risk calculation.
 * @returns {object} Standardized single-issue readiness evaluation payload.
 */
export function evaluateIssueReadiness(jiraIssue, kvsRecord, todayStr = getTodayDateString()) {
  const issueId = String(jiraIssue?.id ?? jiraIssue?.issueId ?? '');
  const issueKey = String(jiraIssue?.key ?? jiraIssue?.issueKey ?? '');
  const fields = jiraIssue?.fields || {};

  const summary = String(fields.summary ?? jiraIssue?.summary ?? '');
  const rawIssueTypeObj =
    fields.issuetype && typeof fields.issuetype === 'object' ? fields.issuetype : null;
  const untranslatedIssueType = String(
    rawIssueTypeObj?.untranslatedName ?? jiraIssue?.untranslatedIssueType ?? ''
  ).trim();
  const localizedIssueType = String(
    rawIssueTypeObj?.name ?? jiraIssue?.issueType ?? ''
  ).trim();
  const issueType = untranslatedIssueType || localizedIssueType || 'Unknown';
  const jiraStatus = String(fields.status?.name ?? jiraIssue?.jiraStatus ?? 'Unknown');
  const dueDate = fields.duedate ?? jiraIssue?.dueDate ?? null;
  const priority = String(fields.priority?.name ?? jiraIssue?.priority ?? 'None');
  const projectKey = String(fields.project?.key ?? jiraIssue?.projectKey ?? kvsRecord?.projectKey ?? '');

  const template = resolveChecklistTemplate({
    untranslatedName: untranslatedIssueType,
    name: localizedIssueType
  });
  const totalChecks = template.items.length;
  const isAssessed = Boolean(kvsRecord && typeof kvsRecord === 'object' && kvsRecord.items);

  // Build sanitized item state dictionary strictly scoped to the active template's items.
  const items = isAssessed
    ? sanitizeItemsForTemplate(kvsRecord.items, template.items)
    : sanitizeItemsForTemplate(null, template.items);

  let doneCount = 0;
  let naCount = 0;
  const pendingBlockerItems = [];
  const pendingStandardItems = [];
  const waivedBlockerItems = [];

  // Enrich each checklist definition with its current state and group label for UI rendering.
  const detailedItems = template.items.map((item) => {
    const state = items[item.id];
    const groupLabel = GROUP_BY_ID[item.groupId]?.label || item.groupId;
    const enriched = {
      id: item.id,
      groupId: item.groupId,
      groupLabel,
      level: item.level,
      label: item.label,
      state
    };

    if (state === ITEM_STATES.DONE) {
      doneCount += 1;
    } else if (state === ITEM_STATES.NA) {
      naCount += 1;
      if (item.level === ITEM_LEVELS.BLOCKER) {
        waivedBlockerItems.push(enriched);
      }
    } else {
      // ITEM_STATES.PENDING
      if (item.level === ITEM_LEVELS.BLOCKER) {
        pendingBlockerItems.push(enriched);
      } else {
        pendingStandardItems.push(enriched);
      }
    }

    return enriched;
  });

  const applicableCount = totalChecks - naCount;
  const pendingBlockersCount = pendingBlockerItems.length;
  const pendingStandardsCount = pendingStandardItems.length;
  const remainingChecksCount = pendingBlockersCount + pendingStandardsCount;

  let status = ISSUE_STATUS.UNASSESSED;
  let completionPct = 0;
  let allNaInvalid = false;
  let validationWarning = null;

  if (!isAssessed) {
    // Spec 6.2.1: Unassessed issue — no record in KVS yet.
    status = ISSUE_STATUS.UNASSESSED;
    completionPct = 0;
    allNaInvalid = false;
  } else if (applicableCount === 0) {
    // Spec 6.2.2: All-N/A anti-cheat guard — never grant 100% when every check is waived!
    status = ISSUE_STATUS.NO_GO;
    completionPct = 0;
    allNaInvalid = true;
    validationWarning = 'At least one check item must remain applicable.';
  } else {
    // Spec 6.2.3 & 6.2.4: Normal assessed calculation.
    completionPct = Math.round((doneCount / applicableCount) * 100);
    if (pendingBlockersCount > 0) {
      status = ISSUE_STATUS.NO_GO;
    } else if (pendingStandardsCount > 0) {
      status = ISSUE_STATUS.CONDITIONAL_GO;
    } else {
      status = ISSUE_STATUS.READY;
    }
  }

  // Open blockers/standards & waived blockers for global KPI aggregation apply to valid assessed issues.
  // Unassessed issues are tracked distinctly as Unassessed Blind Spots, and all-N/A issues as Invalid All-N/A.
  const openBlockerItems = isAssessed && !allNaInvalid ? pendingBlockerItems : [];
  const openStandardItems = isAssessed && !allNaInvalid ? pendingStandardItems : [];
  const waivedBlockers = isAssessed && !allNaInvalid ? waivedBlockerItems : [];

  const scheduleRisk = evaluateScheduleRisk(dueDate, status, todayStr);

  return {
    issueId,
    issueKey,
    projectKey,
    summary,
    issueType,
    untranslatedIssueType,
    jiraStatus,
    dueDate,
    priority,
    templateKey: template.templateKey,
    templateLabel: template.templateLabel,
    isFallbackTemplate: template.isFallback,
    isAssessed,
    allNaInvalid,
    validationWarning,
    status,
    statusAppearance: getIssueStatusAppearance(status),
    totalChecks,
    doneCount: isAssessed && !allNaInvalid ? doneCount : 0,
    naCount: isAssessed ? naCount : 0,
    applicableCount: isAssessed ? applicableCount : totalChecks,
    completionPct,
    remainingChecksCount,
    pendingBlockersCount,
    pendingStandardsCount,
    openBlockers: openBlockerItems.length,
    openStandards: openStandardItems.length,
    openBlockerItems,
    openStandardItems,
    waivedBlockers,
    waivedBlockersCount: waivedBlockers.length,
    scheduleRisk,
    updatedAt: isAssessed ? kvsRecord.updatedAt || null : null,
    items,
    detailedItems
  };
}

/**
 * Aggregates project-wide and group-level cutover readiness across all issues in a Jira project,
 * executes the Global Four-State Verdict Machine, and builds the 5-section English Risk Brief.
 *
 * Key weighted-readiness rules (Spec Section 6.3):
 * - Weighted by check item count, NEVER a simple average of per-issue percentages.
 * - Normal assessed issue: adds `done` to numerator and `(N - N_na)` to denominator.
 * - Unassessed issue (present in `ALL` scope): adds `0` to numerator and full template `N` to denominator.
 * - Invalid All-`N/A` issue (`allNaInvalid === true`): its `N/A` waivers are rejected; adds `0` to
 *   numerator and full template `N` to denominator so users cannot inflate global readiness via all-`N/A`.
 * - Zero-denominator guard: when `applicableCount === 0`, readiness is strictly `0%` (never `NaN` or `100%`).
 *
 * @param {object} params
 * @param {Array<object>} params.evaluatedIssues - All evaluated issues belonging to the selected Jira project.
 * @param {{ key: string, name: string }} params.project - Selected Jira project metadata.
 * @param {'ALL' | 'ASSESSED_ONLY'} [params.scopeMode='ALL'] - Global scope toggle.
 * @param {string} [params.todayStr] - Reference date (`YYYY-MM-DD`).
 * @param {string} [params.generatedAt] - ISO timestamp string for the generated report.
 * @returns {object} Complete global dashboard payload including KPIs, group charts, tables, and risk brief.
 */
export function aggregateGlobalReadiness({
  evaluatedIssues = [],
  project = { key: '', name: '' },
  scopeMode = SCOPE_MODES.ALL,
  todayStr = getTodayDateString(),
  generatedAt = new Date().toISOString()
}) {
  const normalizedScope =
    scopeMode === SCOPE_MODES.ASSESSED_ONLY ? SCOPE_MODES.ASSESSED_ONLY : SCOPE_MODES.ALL;

  const totalProjectIssues = evaluatedIssues.length;
  const projectAssessedCount = evaluatedIssues.filter((issue) => issue.isAssessed).length;
  const projectUnassessedCount = totalProjectIssues - projectAssessedCount;

  // True empty project check (Spec 6.4.1): Jira project has 0 issues total.
  if (totalProjectIssues === 0) {
    return {
      project,
      scopeMode: normalizedScope,
      todayStr,
      generatedAt,
      isEmptyProject: true,
      totalProjectIssues: 0,
      projectAssessedCount: 0,
      projectUnassessedCount: 0,
      scopedIssuesCount: 0,
      verdict: GLOBAL_VERDICT.EMPTY_PROJECT,
      verdictBannerMessage: 'No Jira issues exist in this project yet.',
      lozengeAppearance: 'default',
      sectionAppearance: 'information',
      kpis: {
        overallReadinessPct: 0,
        overallDoneCount: 0,
        overallApplicableCount: 0,
        assessedCount: 0,
        scopedTotalCount: 0,
        totalOpenBlockers: 0,
        unassessedCount: 0,
        scheduleRiskCount: 0,
        overdueCount: 0,
        dueSoonCount: 0,
        totalWaivedBlockers: 0,
        totalOpenStandards: 0,
        invalidAllNaCount: 0
      },
      groupMetrics: [],
      chartData: [],
      scheduleRiskIssues: [],
      scopedIssues: [],
      waivedBlockerRecords: [],
      openBlockerRecords: [],
      openStandardRecords: [],
      invalidAllNaIssues: [],
      unassessedIssues: [],
      riskBriefText: ''
    };
  }

  // Apply scope mode filter (`ALL` vs `ASSESSED_ONLY`).
  const scopedIssues =
    normalizedScope === SCOPE_MODES.ASSESSED_ONLY
      ? evaluatedIssues.filter((issue) => issue.isAssessed)
      : evaluatedIssues;

  // Initialize per-group accumulators in canonical manufacturing group order.
  const groupAccumulator = {};
  for (const group of CHECKLIST_GROUPS) {
    groupAccumulator[group.id] = {
      groupId: group.id,
      label: group.label,
      shortLabel: group.shortLabel,
      doneCount: 0,
      applicableCount: 0,
      totalTemplateChecks: 0,
      openBlockers: 0,
      openStandards: 0,
      waivedBlockers: 0
    };
  }

  let overallDoneCount = 0;
  let overallApplicableCount = 0;
  let assessedCount = 0;
  let unassessedCount = 0;
  let invalidAllNaCount = 0;
  let totalOpenBlockers = 0;
  let totalOpenStandards = 0;
  let totalWaivedBlockers = 0;

  const scheduleRiskIssues = [];
  const unassessedIssues = [];
  const invalidAllNaIssues = [];
  const openBlockerRecords = [];
  const openStandardRecords = [];
  const waivedBlockerRecords = [];

  for (const issue of scopedIssues) {
    if (!issue.isAssessed) {
      unassessedCount += 1;
      unassessedIssues.push(issue);
    } else {
      assessedCount += 1;
      if (issue.allNaInvalid) {
        invalidAllNaCount += 1;
        invalidAllNaIssues.push(issue);
      }
    }

    if (issue.scheduleRisk) {
      scheduleRiskIssues.push(issue);
    }

    totalOpenBlockers += issue.openBlockers;
    totalOpenStandards += issue.openStandards;
    totalWaivedBlockers += issue.waivedBlockersCount;

    for (const item of issue.openBlockerItems) {
      openBlockerRecords.push({
        issueKey: issue.issueKey,
        summary: issue.summary,
        dueDate: issue.dueDate,
        scheduleRisk: issue.scheduleRisk,
        ...item
      });
    }

    for (const item of issue.openStandardItems) {
      openStandardRecords.push({
        issueKey: issue.issueKey,
        summary: issue.summary,
        dueDate: issue.dueDate,
        ...item
      });
    }

    for (const item of issue.waivedBlockers) {
      waivedBlockerRecords.push({
        issueKey: issue.issueKey,
        summary: issue.summary,
        ...item
      });
    }

    // Aggregate weighted item numerators & denominators across overall & 4 manufacturing groups.
    for (const item of issue.detailedItems) {
      const grp = groupAccumulator[item.groupId];
      if (!grp) {
        continue;
      }
      grp.totalTemplateChecks += 1;

      if (!issue.isAssessed) {
        // Spec 6.3: Unassessed issue contributes 0 to numerator and full N to denominator.
        overallApplicableCount += 1;
        grp.applicableCount += 1;
      } else if (issue.allNaInvalid) {
        // Spec 6.3: All-N/A invalid issue rejects N/A waivers — contributes 0 to numerator and full N to denominator.
        overallApplicableCount += 1;
        grp.applicableCount += 1;
      } else {
        // Normal valid assessed issue.
        if (item.state === ITEM_STATES.DONE) {
          overallDoneCount += 1;
          overallApplicableCount += 1;
          grp.doneCount += 1;
          grp.applicableCount += 1;
        } else if (item.state === ITEM_STATES.PENDING) {
          overallApplicableCount += 1;
          grp.applicableCount += 1;
          if (item.level === ITEM_LEVELS.BLOCKER) {
            grp.openBlockers += 1;
          } else {
            grp.openStandards += 1;
          }
        } else if (item.state === ITEM_STATES.NA) {
          // Legitimate N/A waiver: excluded from applicableCount; audited if BLOCKER.
          if (item.level === ITEM_LEVELS.BLOCKER) {
            grp.waivedBlockers += 1;
          }
        }
      }
    }
  }

  // Zero-denominator protection (Spec 6.3): never allow NaN or 100% when applicableCount === 0.
  const overallReadinessPct =
    overallApplicableCount > 0
      ? Math.round((overallDoneCount / overallApplicableCount) * 100)
      : 0;

  const groupMetrics = CHECKLIST_GROUPS.map((group) => {
    const acc = groupAccumulator[group.id];
    const readinessPct =
      acc.applicableCount > 0 ? Math.round((acc.doneCount / acc.applicableCount) * 100) : 0;
    return {
      ...acc,
      readinessPct
    };
  });

  // Data array formatted directly for `@forge/react` <HorizontalBarChart xAccessor="group" yAccessor="readinessPct" />
  const chartData = groupMetrics.map((grp) => ({
    group: grp.label,
    readinessPct: grp.readinessPct
  }));

  // Sort schedule-risk issues so OVERDUE items always surface above DUE SOON items.
  scheduleRiskIssues.sort((a, b) => {
    if (a.scheduleRisk !== b.scheduleRisk) {
      return a.scheduleRisk === SCHEDULE_RISK.OVERDUE ? -1 : 1;
    }
    return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
  });

  const overdueCount = scheduleRiskIssues.filter(
    (issue) => issue.scheduleRisk === SCHEDULE_RISK.OVERDUE
  ).length;
  const dueSoonCount = scheduleRiskIssues.filter(
    (issue) => issue.scheduleRisk === SCHEDULE_RISK.DUE_SOON
  ).length;

  // Global Four-State Verdict State Machine (Spec Section 6.4.2 - 6.4.5).
  let verdict = GLOBAL_VERDICT.NOT_ASSESSED;
  let verdictBannerMessage = '';

  if (assessedCount === 0) {
    verdict = GLOBAL_VERDICT.NOT_ASSESSED;
    verdictBannerMessage =
      'Assessment not started — open any Jira issue panel to begin cutover readiness checks.';
  } else if (
    totalOpenBlockers > 0 ||
    invalidAllNaCount > 0 ||
    (normalizedScope === SCOPE_MODES.ALL && unassessedCount > 0)
  ) {
    verdict = GLOBAL_VERDICT.NO_GO;
    const reasons = [];
    if (totalOpenBlockers > 0) {
      reasons.push(
        `${totalOpenBlockers} open hard blocker${totalOpenBlockers === 1 ? '' : 's'}`
      );
    }
    if (normalizedScope === SCOPE_MODES.ALL && unassessedCount > 0) {
      reasons.push(
        `${unassessedCount} unassessed blind-spot issue${unassessedCount === 1 ? '' : 's'}`
      );
    }
    if (invalidAllNaCount > 0) {
      reasons.push(
        `${invalidAllNaCount} invalid all-N/A issue${invalidAllNaCount === 1 ? '' : 's'}`
      );
    }
    verdictBannerMessage = `Plant / ERP cutover gate blocked (${reasons.join(', ')}). Clear all hard blockers and blind spots before go-live.`;
  } else if (totalOpenStandards > 0) {
    verdict = GLOBAL_VERDICT.CONDITIONAL_GO;
    verdictBannerMessage = `All hard go-live blockers cleared across ${assessedCount} assessed issue${assessedCount === 1 ? '' : 's'}, with ${totalOpenStandards} standard operational check${totalOpenStandards === 1 ? '' : 's'} remaining for hypercare follow-up.`;
  } else {
    verdict = GLOBAL_VERDICT.CUTOVER_READY;
    verdictBannerMessage = `All ${assessedCount} scoped issue${assessedCount === 1 ? '' : 's'} verified — zero open hard blockers, zero pending standard checks, and zero unassessed blind spots.`;
  }

  const { lozengeAppearance, sectionAppearance } = getGlobalVerdictAppearance(verdict);

  const kpis = {
    overallReadinessPct,
    overallDoneCount,
    overallApplicableCount,
    assessedCount,
    scopedTotalCount: scopedIssues.length,
    totalOpenBlockers,
    unassessedCount,
    scheduleRiskCount: scheduleRiskIssues.length,
    overdueCount,
    dueSoonCount,
    totalWaivedBlockers,
    totalOpenStandards,
    invalidAllNaCount
  };

  const summaryPayload = {
    project,
    scopeMode: normalizedScope,
    todayStr,
    generatedAt,
    isEmptyProject: false,
    totalProjectIssues,
    projectAssessedCount,
    projectUnassessedCount,
    scopedIssuesCount: scopedIssues.length,
    verdict,
    verdictBannerMessage,
    lozengeAppearance,
    sectionAppearance,
    kpis,
    groupMetrics,
    chartData,
    scheduleRiskIssues,
    scopedIssues,
    waivedBlockerRecords,
    openBlockerRecords,
    openStandardRecords,
    invalidAllNaIssues,
    unassessedIssues
  };

  return {
    ...summaryPayload,
    riskBriefText: generateCutoverRiskBrief(summaryPayload)
  };
}

/**
 * Deterministically builds the 5-section English Manufacturing Cutover Risk Brief
 * (zero LLM, 100% rule-based, safe for air-gapped / zero-egress enterprise governance).
 *
 * Required 5 sections (Spec Section 8.2):
 * 1. Header & Overall Verdict
 * 2. Open Hard Blockers
 * 3. Unassessed Blind-Spot Issues
 * 4. Overdue & Due-Soon Schedule Risks
 * 5. Waived Hard Blockers (`Marked N/A`) & Pending Standard Follow-ups
 *
 * @param {object} data - Aggregated global readiness payload.
 * @returns {string} Formatted plain-text English cutover readiness brief.
 */
export function generateCutoverRiskBrief(data) {
  const {
    project,
    scopeMode,
    todayStr,
    verdict,
    verdictBannerMessage,
    totalProjectIssues,
    projectAssessedCount,
    projectUnassessedCount,
    kpis,
    groupMetrics,
    openBlockerRecords,
    invalidAllNaIssues,
    unassessedIssues,
    scheduleRiskIssues,
    waivedBlockerRecords,
    openStandardRecords
  } = data;

  const scopeLabel =
    scopeMode === SCOPE_MODES.ASSESSED_ONLY
      ? 'Assessed Issues Only'
      : 'All Project Issues';
  const projectTitle = project?.name
    ? `${project.name} (${project.key})`
    : project?.key || 'Selected Project';

  const lines = [];

  // Section 1: Header & Overall Verdict
  lines.push('====================================================================');
  lines.push('CUTOVER READY — MANUFACTURING ERP & MES GO-LIVE GATEKEEPER BRIEF');
  lines.push('====================================================================');
  lines.push('[1] HEADER & OVERALL VERDICT');
  lines.push(`Project:            ${projectTitle}`);
  lines.push(`Evaluation Scope:   ${scopeLabel}`);
  lines.push(`Cutover Check Date: ${todayStr}`);
  lines.push(`OVERALL VERDICT:    ${verdict}`);
  lines.push(`Verdict Summary:    ${verdictBannerMessage}`);
  lines.push(
    `Weighted Readiness: ${kpis.overallReadinessPct}% (${kpis.overallDoneCount} / ${kpis.overallApplicableCount} applicable checks verified)`
  );
  lines.push(
    `KPI Snapshot:       Assessed ${kpis.assessedCount}/${kpis.scopedTotalCount} (Project total: ${projectAssessedCount}/${totalProjectIssues}) | Open Hard Blockers: ${kpis.totalOpenBlockers} | Unassessed Blind Spots: ${kpis.unassessedCount} | At-Risk/Overdue: ${kpis.scheduleRiskCount} | Blockers Marked N/A: ${kpis.totalWaivedBlockers}`
  );
  lines.push('Group Readiness:');
  for (const grp of groupMetrics) {
    lines.push(
      `  - ${grp.label}: ${grp.readinessPct}% (${grp.doneCount}/${grp.applicableCount} done | Open Blockers: ${grp.openBlockers} | Open Standards: ${grp.openStandards} | Waived Blockers: ${grp.waivedBlockers})`
    );
  }
  lines.push('');

  // Section 2: Open Hard Blockers
  lines.push(`[2] OPEN HARD BLOCKERS (${kpis.totalOpenBlockers + invalidAllNaIssues.length})`);
  if (openBlockerRecords.length === 0 && invalidAllNaIssues.length === 0) {
    lines.push('  - None. All applicable hard-blocker gates on assessed issues are cleared.');
  } else {
    for (const rec of openBlockerRecords) {
      const dueTag = rec.dueDate ? ` [Due: ${rec.dueDate}]` : '';
      lines.push(
        `  - [${rec.issueKey}]${dueTag} (${rec.id} | ${rec.groupLabel}) ${rec.label} — Issue: "${rec.summary}"`
      );
    }
    for (const inv of invalidAllNaIssues) {
      lines.push(
        `  - [${inv.issueKey}] [INVALID (ALL N/A)] All ${inv.totalChecks} checks were marked N/A. At least one check item must remain applicable — Issue: "${inv.summary}"`
      );
    }
  }
  lines.push('');

  // Section 3: Unassessed Blind-Spot Issues
  lines.push(`[3] UNASSESSED BLIND-SPOT ISSUES (${unassessedIssues.length})`);
  if (unassessedIssues.length === 0) {
    if (scopeMode === SCOPE_MODES.ASSESSED_ONLY && projectUnassessedCount > 0) {
      lines.push(
        `  - Excluded by current scope ("Assessed Issues Only"). Audit note: ${projectUnassessedCount} unassessed issue${projectUnassessedCount === 1 ? ' remains' : 's remain'} in project ${project?.key || ''}.`
      );
    } else {
      lines.push('  - None. Every issue in scope has an active cutover readiness assessment.');
    }
  } else {
    for (const iss of unassessedIssues) {
      const dueInfo = iss.dueDate ? `Due: ${iss.dueDate}` : 'No due date';
      const riskTag = iss.scheduleRisk ? ` [${iss.scheduleRisk}]` : '';
      lines.push(
        `  - [${iss.issueKey}] (${iss.issueType} | ${dueInfo})${riskTag} "${iss.summary}" — ${iss.totalChecks} checks unassessed`
      );
    }
  }
  lines.push('');

  // Section 4: Overdue & Due-Soon Schedule Risks
  lines.push(
    `[4] OVERDUE & DUE-SOON SCHEDULE RISKS (${scheduleRiskIssues.length} — Overdue: ${kpis.overdueCount}, Due Within 72h: ${kpis.dueSoonCount})`
  );
  if (scheduleRiskIssues.length === 0) {
    lines.push('  - None. Zero overdue or 72-hour due-soon unready issues detected.');
  } else {
    for (const iss of scheduleRiskIssues) {
      lines.push(
        `  - [${iss.scheduleRisk}] [${iss.issueKey}] Due ${iss.dueDate} | Status: ${iss.status} (${iss.completionPct}%) — "${iss.summary}"`
      );
    }
  }
  lines.push('');

  // Section 5: Waived Hard Blockers (Marked N/A) & Pending Standard Follow-ups
  lines.push('[5] WAIVED HARD BLOCKERS (MARKED N/A) & PENDING STANDARD FOLLOW-UPS');
  lines.push(`  Waived Hard Blockers (Marked N/A) [${waivedBlockerRecords.length}]:`);
  if (waivedBlockerRecords.length === 0) {
    lines.push('    - None. Zero hard-blocker checks were waived via N/A.');
  } else {
    for (const rec of waivedBlockerRecords) {
      lines.push(
        `    - [${rec.issueKey}] (${rec.id} | ${rec.groupLabel}) ${rec.label} — Issue: "${rec.summary}"`
      );
    }
  }

  lines.push(`  Pending Standard Follow-ups (Hypercare) [${openStandardRecords.length}]:`);
  if (openStandardRecords.length === 0) {
    lines.push('    - None. All standard operational readiness checks are complete.');
  } else {
    for (const rec of openStandardRecords) {
      lines.push(
        `    - [${rec.issueKey}] (${rec.id} | ${rec.groupLabel}) ${rec.label} — Issue: "${rec.summary}"`
      );
    }
  }

  return lines.join('\n');
}
