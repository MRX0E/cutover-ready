/**
 * Cutover Ready — Jira Issue Panel Frontend (src/frontend/issue-panel.jsx)
 *
 * Pure `@forge/react` UI Kit (`render: native`) implementation for `jira:issuePanel`.
 * Zero native HTML elements are used anywhere in this file.
 *
 * Key Engineering Features:
 * 1. Optimistic UI + Serial Promise Save Queue:
 *    Clicking any Checkbox or `Mark N/A` / `Undo N/A` button updates local state synchronously
 *    using the shared `evaluateIssueReadiness` pure engine (0 ms latency) and enqueues the full
 *    `items` snapshot onto a serial Promise chain (`saveQueueRef`). Combined with a monotonic
 *    sequence counter (`requestSeqRef`), rapid consecutive clicks never race, never flicker,
 *    and never drop checkmarks.
 * 2. All-N/A Anti-Cheat Feedback:
 *    When a user marks every item `N/A`, readiness immediately drops to `0%` (`NO-GO`) and
 *    renders an `INVALID (ALL N/A)` error message (`"At least one check item must remain applicable."`).
 * 3. Audit Transparency:
 *    Explicitly displays `Blockers Marked N/A` count and `OVERDUE` / `DUE SOON` schedule risk
 *    tags directly inside the issue panel header.
 * 4. Strict `ProgressBar` Range:
 *    Always passes a clamped `0` to `1` decimal (`completionPct / 100`) to `ProgressBar`.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { CHECKLIST_GROUPS, ITEM_LEVELS, ITEM_STATES } from '../config/checklists';
import { SCHEDULE_RISK, evaluateIssueReadiness } from '../utils/readiness';

/**
 * Design-token card styles for the Issue Panel using UI Kit `xcss`.
 */
const headerCardStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.200'
});

const groupCardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.150'
});

const itemRowStyle = xcss({
  paddingBlock: 'space.075',
  paddingInline: 'space.100',
  borderRadius: 'radius.small'
});

const itemRowNaStyle = xcss({
  backgroundColor: 'color.background.neutral.subtle',
  paddingBlock: 'space.075',
  paddingInline: 'space.100',
  borderRadius: 'radius.small'
});

/**
 * Extracts immutable issue metadata from an evaluated readiness payload so optimistic
 * recalculations preserve authentic Jira fields (`issueType`, `dueDate`, `summary`, etc.).
 *
 * @param {object} evaluated - Result returned by `getIssueChecklist` or `saveIssueChecklist`.
 * @returns {object}
 */
function extractIssueMetadata(evaluated) {
  return {
    issueId: evaluated.issueId,
    issueKey: evaluated.issueKey,
    projectKey: evaluated.projectKey,
    summary: evaluated.summary,
    issueType: evaluated.issueType,
    untranslatedIssueType: evaluated.untranslatedIssueType || '',
    jiraStatus: evaluated.jiraStatus,
    dueDate: evaluated.dueDate,
    priority: evaluated.priority
  };
}

const App = () => {
  const [evaluation, setEvaluation] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [pendingSavesCount, setPendingSavesCount] = useState(0);

  // Refs hold synchronous snapshots so rapid consecutive clicks always build upon the newest items map.
  const latestItemsRef = useRef({});
  const issueMetaRef = useRef(null);
  const saveQueueRef = useRef(Promise.resolve());
  const requestSeqRef = useRef(0);

  /**
   * Loads initial checklist state and live Jira issue metadata from the backend resolver.
   */
  const loadChecklist = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    setSaveError(null);

    try {
      const result = await invoke('getIssueChecklist');
      latestItemsRef.current = { ...(result.items || {}) };
      issueMetaRef.current = extractIssueMetadata(result);
      setEvaluation(result);
    } catch (err) {
      setLoadError(err?.message || 'Failed to load cutover readiness checklist.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChecklist();
  }, [loadChecklist]);

  /**
   * Applies an optimistic update to `items` immediately and serializes the full-table
   * `saveIssueChecklist` backend call onto `saveQueueRef` so concurrent clicks never race.
   *
   * @param {Record<string, 'PENDING' | 'DONE' | 'NA'>} nextItems - Complete updated items map.
   */
  const enqueueOptimisticSave = useCallback((nextItems) => {
    const meta = issueMetaRef.current;
    if (!meta) {
      return;
    }

    // 1. Update synchronous ref and render optimistic UI immediately (0 ms perceived latency).
    latestItemsRef.current = nextItems;
    const optimisticEval = evaluateIssueReadiness(meta, {
      issueId: meta.issueId,
      issueKey: meta.issueKey,
      projectKey: meta.projectKey,
      issueType: meta.issueType,
      items: nextItems,
      updatedAt: new Date().toISOString()
    });
    setEvaluation(optimisticEval);
    setSaveError(null);

    // 2. Assign monotonic sequence number and chain backend persistence onto the serial Promise queue.
    requestSeqRef.current += 1;
    const currentSeq = requestSeqRef.current;
    setPendingSavesCount((count) => count + 1);

    saveQueueRef.current = saveQueueRef.current
      .catch(() => {
        // Recover queue chain even if an earlier request encountered a transient error.
      })
      .then(async () => {
        const serverEval = await invoke('saveIssueChecklist', {
          issueId: meta.issueId,
          items: nextItems
        });

        // Only adopt server response if no newer user interaction has occurred since `currentSeq`.
        if (currentSeq === requestSeqRef.current && serverEval) {
          latestItemsRef.current = { ...(serverEval.items || {}) };
          issueMetaRef.current = extractIssueMetadata(serverEval);
          setEvaluation(serverEval);
        }
      })
      .catch((err) => {
        setSaveError(
          err?.message || 'Failed to persist checklist changes. Click Reload to resync.'
        );
      })
      .finally(() => {
        setPendingSavesCount((count) => Math.max(0, count - 1));
      });
  }, []);

  /**
   * Toggles a checklist item between `DONE` and `PENDING` when its Checkbox is clicked.
   *
   * @param {string} itemId - Checklist item ID (e.g., `'S1'`, `'T2'`, `'B4'`).
   */
  const handleToggleCheckbox = useCallback(
    (itemId) => {
      const currentState = latestItemsRef.current[itemId] || ITEM_STATES.PENDING;
      if (currentState === ITEM_STATES.NA) {
        return;
      }
      const nextState =
        currentState === ITEM_STATES.DONE ? ITEM_STATES.PENDING : ITEM_STATES.DONE;
      const nextItems = {
        ...latestItemsRef.current,
        [itemId]: nextState
      };
      enqueueOptimisticSave(nextItems);
    },
    [enqueueOptimisticSave]
  );

  /**
   * Toggles a checklist item between `NA` (`Mark N/A`) and `PENDING` (`Undo N/A`).
   *
   * @param {string} itemId - Checklist item ID.
   */
  const handleToggleNa = useCallback(
    (itemId) => {
      const currentState = latestItemsRef.current[itemId] || ITEM_STATES.PENDING;
      const nextState =
        currentState === ITEM_STATES.NA ? ITEM_STATES.PENDING : ITEM_STATES.NA;
      const nextItems = {
        ...latestItemsRef.current,
        [itemId]: nextState
      };
      enqueueOptimisticSave(nextItems);
    },
    [enqueueOptimisticSave]
  );

  /**
   * Resets the issue back to `UNASSESSED` by deleting its KVS record on the serial queue.
   */
  const handleReset = useCallback(() => {
    const meta = issueMetaRef.current;
    if (!meta) {
      return;
    }

    const unassessedEval = evaluateIssueReadiness(meta, null);
    latestItemsRef.current = { ...(unassessedEval.items || {}) };
    setEvaluation(unassessedEval);
    setSaveError(null);

    requestSeqRef.current += 1;
    const currentSeq = requestSeqRef.current;
    setPendingSavesCount((count) => count + 1);

    saveQueueRef.current = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        const serverEval = await invoke('resetIssueChecklist', {
          issueId: meta.issueId
        });

        if (currentSeq === requestSeqRef.current && serverEval) {
          latestItemsRef.current = { ...(serverEval.items || {}) };
          issueMetaRef.current = extractIssueMetadata(serverEval);
          setEvaluation(serverEval);
        }
      })
      .catch((err) => {
        setSaveError(err?.message || 'Failed to reset issue checklist.');
      })
      .finally(() => {
        setPendingSavesCount((count) => Math.max(0, count - 1));
      });
  }, []);

  if (isLoading) {
    return (
      <Box padding="space.200">
        <Inline space="space.150" alignBlock="center">
          <Spinner size="medium" />
          <Text>Loading manufacturing cutover readiness checks...</Text>
        </Inline>
      </Box>
    );
  }

  if (loadError || !evaluation) {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title="Unable to Load Cutover Checklist">
          <Text>{loadError || 'Unexpected empty response from resolver.'}</Text>
        </SectionMessage>
        <Inline>
          <Button appearance="primary" onClick={loadChecklist}>
            Retry
          </Button>
        </Inline>
      </Stack>
    );
  }

  // Clamp progress bar value strictly to [0, 1] decimal per Forge UI Kit ProgressBar contract.
  const progressDecimal = Math.min(1, Math.max(0, (evaluation.completionPct || 0) / 100));

  // Group enriched checklist items into the 4 canonical manufacturing domains.
  const groupedSections = CHECKLIST_GROUPS.map((group) => ({
    ...group,
    items: (evaluation.detailedItems || []).filter((item) => item.groupId === group.id)
  })).filter((section) => section.items.length > 0);

  return (
    <Stack space="space.200">
      {/* Top Status & Progress Summary Card */}
      <Box xcss={headerCardStyle}>
        <Stack space="space.150">
          <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={evaluation.statusAppearance} isBold>
                {evaluation.status}
              </Lozenge>
              {evaluation.allNaInvalid && (
                <Lozenge appearance="removed" isBold>
                  INVALID (ALL N/A)
                </Lozenge>
              )}
              {evaluation.scheduleRisk && (
                <Lozenge
                  appearance={
                    evaluation.scheduleRisk === SCHEDULE_RISK.OVERDUE ? 'removed' : 'moved'
                  }
                  isBold
                >
                  {`${evaluation.scheduleRisk}${evaluation.dueDate ? ` · Due ${evaluation.dueDate}` : ''}`}
                </Lozenge>
              )}
              <Text size="small" color="color.text.subtlest">
                {`${evaluation.templateLabel} · ${evaluation.totalChecks} checks`}
              </Text>
            </Inline>

            <Inline space="space.100" alignBlock="center">
              <Text size="small" color="color.text.subtlest">
                {pendingSavesCount > 0
                  ? 'Saving...'
                  : evaluation.isAssessed
                    ? 'Saved in Forge KVS'
                    : 'Not yet assessed'}
              </Text>
              <Text weight="bold">{`${evaluation.completionPct}%`}</Text>
            </Inline>
          </Inline>

          <ProgressBar
            value={progressDecimal}
            ariaLabel={`Cutover readiness ${evaluation.completionPct}%`}
          />

          <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.075">
            <Text size="small">
              <Strong>{`${evaluation.remainingChecksCount} remaining`}</Strong>
              {` (${evaluation.pendingBlockersCount} hard blocker${evaluation.pendingBlockersCount === 1 ? '' : 's'}, ${evaluation.pendingStandardsCount} standard) · ${evaluation.doneCount}/${evaluation.applicableCount} applicable done`}
            </Text>
            <Inline space="space.075" alignBlock="center">
              <Text size="small" color="color.text.subtlest">
                Blockers Marked N/A:
              </Text>
              <Lozenge
                appearance={evaluation.waivedBlockersCount > 0 ? 'moved' : 'default'}
              >
                {String(evaluation.waivedBlockersCount)}
              </Lozenge>
            </Inline>
          </Inline>
        </Stack>
      </Box>

      {/* Anti-Cheat All-N/A Warning Banner */}
      {evaluation.allNaInvalid && (
        <SectionMessage appearance="error" title="INVALID (ALL N/A) — Cutover Gate Blocked">
          <Text>
            {evaluation.validationWarning ||
              'At least one check item must remain applicable.'}
          </Text>
        </SectionMessage>
      )}

      {/* Transient Save Error Alert */}
      {saveError && (
        <SectionMessage appearance="warning" title="Sync Warning">
          <Stack space="space.100">
            <Text>{saveError}</Text>
            <Inline>
              <Button appearance="subtle" onClick={loadChecklist}>
                Reload Latest Saved State
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      )}

      {/* Four Manufacturing Cutover Readiness Groups */}
      <Stack space="space.150">
        {groupedSections.map((group) => {
          const groupDone = group.items.filter(
            (item) => item.state === ITEM_STATES.DONE
          ).length;
          const groupApplicable = group.items.filter(
            (item) => item.state !== ITEM_STATES.NA
          ).length;

          return (
            <Box key={group.id} xcss={groupCardStyle}>
              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Heading as="h4" size="xsmall">
                    {group.label}
                  </Heading>
                  <Text size="small" color="color.text.subtlest">
                    {groupApplicable > 0
                      ? `${groupDone}/${groupApplicable} verified`
                      : 'All N/A'}
                  </Text>
                </Inline>

                <Stack space="space.050">
                  {group.items.map((item) => {
                    const isDone = item.state === ITEM_STATES.DONE;
                    const isNa = item.state === ITEM_STATES.NA;
                    const isBlocker = item.level === ITEM_LEVELS.BLOCKER;
                    const checkboxLabel = isNa
                      ? `[N/A Waived] ${item.id}: ${item.label}`
                      : `${item.id}: ${item.label}`;

                    return (
                      <Box
                        key={item.id}
                        xcss={isNa ? itemRowNaStyle : itemRowStyle}
                      >
                        <Inline
                          spread="space-between"
                          alignBlock="center"
                          space="space.150"
                        >
                          <Box>
                            <Checkbox
                              id={`cutover-check-${item.id}`}
                              isChecked={isDone}
                              isDisabled={isNa}
                              label={checkboxLabel}
                              onChange={() => handleToggleCheckbox(item.id)}
                            />
                          </Box>

                          <Inline space="space.075" alignBlock="center">
                            {isNa && <Lozenge appearance="moved">N/A</Lozenge>}
                            <Lozenge
                              appearance={isBlocker ? 'removed' : 'default'}
                            >
                              {item.level}
                            </Lozenge>
                            <Button
                              appearance="subtle"
                              spacing="compact"
                              onClick={() => handleToggleNa(item.id)}
                            >
                              {isNa ? 'Undo N/A' : 'Mark N/A'}
                            </Button>
                          </Inline>
                        </Inline>
                      </Box>
                    );
                  })}
                </Stack>
              </Stack>
            </Box>
          );
        })}
      </Stack>

      {/* Footer Actions & Reset Controls */}
      <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.100">
        <Text size="small" color="color.text.subtlest">
          {evaluation.isAssessed && evaluation.updatedAt
            ? `Assessed · Last updated ${evaluation.updatedAt.replace('T', ' ').slice(0, 19)} UTC`
            : 'Check any item or mark N/A to start cutover readiness tracking for this issue.'}
        </Text>
        <Inline space="space.100">
          <Button appearance="subtle" spacing="compact" onClick={loadChecklist}>
            Refresh
          </Button>
          <Button
            appearance="subtle"
            spacing="compact"
            isDisabled={!evaluation.isAssessed && pendingSavesCount === 0}
            onClick={handleReset}
          >
            Reset to Unassessed
          </Button>
        </Inline>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
