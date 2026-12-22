/**
 * Cutover Ready — Jira Global Page Command Center (src/frontend/global-page.jsx)
 *
 * Pure `@forge/react` UI Kit (`render: native`) implementation for `jira:globalPage`.
 * Zero native HTML elements are used anywhere in this file.
 *
 * Key Capabilities:
 * 1. Project & Scope Governance Controls:
 *    - Project selector (`Showing up to 50 accessible projects`) auto-selecting `CUTOVER` when present.
 *    - Scope mode switch between `All Project Issues` (`ALL`) and `Assessed Issues Only` (`ASSESSED_ONLY`).
 *    - One-click `Refresh` and `Generate Cutover Risk Brief` actions.
 * 2. True Empty Project vs. Four-State Gate Verdict Machine:
 *    - When `totalProjectIssues === 0`, renders ONLY `EmptyState` (no stacked banners, KPIs, or tables).
 *    - When `totalProjectIssues > 0`, renders the four-state verdict banner:
 *      `NOT ASSESSED` | `NO-GO` | `CONDITIONAL GO` | `CUTOVER READY`.
 * 3. Six Manufacturing Cutover KPIs (including `Blockers Marked N/A` audit transparency).
 * 4. Group Readiness Visualization via `HorizontalBarChart` (`0` to `100`) + Group Breakdown `DynamicTable`.
 * 5. High-Risk Schedule Watchlist (`OVERDUE` & `DUE SOON` non-READY issues) + Full Issue `DynamicTable`
 *    (strictly using single-issue statuses `UNASSESSED` / `NO-GO` / `CONDITIONAL GO` / `READY`).
 * 6. Deterministic 5-Section English Cutover Risk Brief with `Copy to Clipboard` (`try/catch`) AND
 *    an always-rendered read-only `TextArea` below as a guaranteed sandbox-safe copy fallback.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  EmptyState,
  Heading,
  HorizontalBarChart,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { GLOBAL_VERDICT, SCHEDULE_RISK, SCOPE_MODES } from '../utils/readiness';

/**
 * Design-token card & layout containers powered by UI Kit `xcss`.
 */
const pageContainerStyle = xcss({
  padding: 'space.300'
});

const controlBarStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.200'
});

const selectBoxStyle = xcss({
  minWidth: '280px'
});

const kpiCardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.200',
  minWidth: '175px',
  flexGrow: 1
});

const kpiDangerCardStyle = xcss({
  backgroundColor: 'color.background.danger',
  borderColor: 'color.border.danger',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.200',
  minWidth: '175px',
  flexGrow: 1
});

const kpiWarningCardStyle = xcss({
  backgroundColor: 'color.background.warning',
  borderColor: 'color.border.warning',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.200',
  minWidth: '175px',
  flexGrow: 1
});

const sectionCardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.250'
});

const alertRowStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.small',
  paddingBlock: 'space.100',
  paddingInline: 'space.150'
});

const briefHighlightCardStyle = xcss({
  backgroundColor: 'color.background.information',
  borderColor: 'color.border.information',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  padding: 'space.250'
});

/**
 * Clamps a 0..100 percentage integer into a safe `0` to `1` decimal required by UI Kit `ProgressBar`.
 *
 * @param {number} pct - Percentage value between 0 and 100.
 * @returns {number} Decimal between 0 and 1.
 */
function toProgressDecimal(pct) {
  return Math.min(1, Math.max(0, Number(pct || 0) / 100));
}

const App = () => {
  const [projects, setProjects] = useState([]);
  const [hasMoreProjects, setHasMoreProjects] = useState(false);
  const [selectedProjectOption, setSelectedProjectOption] = useState(null);
  const [scopeMode, setScopeMode] = useState(SCOPE_MODES.ALL);

  const [readinessData, setReadinessData] = useState(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isLoadingReadiness, setIsLoadingReadiness] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // Controls whether the 5-section Risk Brief card is elevated right below the Verdict banner
  // when the user clicks `Generate Cutover Risk Brief`. Note: the Risk Brief card (including its
  // read-only TextArea) is ALWAYS rendered on the page whenever `totalProjectIssues > 0`.
  const [isBriefElevated, setIsBriefElevated] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(null);

  // Sequence counter prevents out-of-order responses if user switches project/scope quickly.
  const fetchSeqRef = useRef(0);

  /**
   * Fetches aggregated readiness metrics for a given `projectKey` and `targetScopeMode`.
   */
  const loadGlobalReadiness = useCallback(async (projectKey, targetScopeMode) => {
    if (!projectKey) {
      return;
    }

    fetchSeqRef.current += 1;
    const reqSeq = fetchSeqRef.current;

    setIsLoadingReadiness(true);
    setErrorMsg(null);
    setCopyFeedback(null);

    try {
      const result = await invoke('getGlobalReadiness', {
        projectKey,
        scopeMode: targetScopeMode
      });
      if (reqSeq === fetchSeqRef.current) {
        setReadinessData(result);
      }
    } catch (err) {
      if (reqSeq === fetchSeqRef.current) {
        setErrorMsg(err?.message || 'Failed to compute global cutover readiness.');
      }
    } finally {
      if (reqSeq === fetchSeqRef.current) {
        setIsLoadingReadiness(false);
      }
    }
  }, []);

  /**
   * Bootstraps the Global Page by loading accessible Jira projects and auto-selecting
   * project `CUTOVER` (if available) or the first accessible project.
   */
  const bootstrapProjects = useCallback(async () => {
    setIsBootstrapping(true);
    setErrorMsg(null);

    try {
      const response = await invoke('getProjects');
      const projectList = response?.projects || [];
      setProjects(projectList);
      setHasMoreProjects(Boolean(response?.hasMore));

      if (projectList.length > 0) {
        const preferred =
          projectList.find((p) => p.key.toUpperCase() === 'CUTOVER') || projectList[0];
        const initialOption = {
          label: `${preferred.name} (${preferred.key})`,
          value: preferred.key
        };
        setSelectedProjectOption(initialOption);
        await loadGlobalReadiness(preferred.key, SCOPE_MODES.ALL);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to load accessible Jira projects.');
    } finally {
      setIsBootstrapping(false);
    }
  }, [loadGlobalReadiness]);

  useEffect(() => {
    bootstrapProjects();
  }, [bootstrapProjects]);

  /**
   * Handles project dropdown selection change.
   */
  const handleProjectChange = useCallback(
    (option) => {
      if (!option || !option.value) {
        return;
      }
      setSelectedProjectOption(option);
      loadGlobalReadiness(option.value, scopeMode);
    },
    [loadGlobalReadiness, scopeMode]
  );

  /**
   * Switches between `ALL` (`All Project Issues`) and `ASSESSED_ONLY` (`Assessed Issues Only`).
   */
  const handleScopeChange = useCallback(
    (nextScope) => {
      if (nextScope === scopeMode) {
        return;
      }
      setScopeMode(nextScope);
      if (selectedProjectOption?.value) {
        loadGlobalReadiness(selectedProjectOption.value, nextScope);
      }
    },
    [loadGlobalReadiness, scopeMode, selectedProjectOption]
  );

  /**
   * Refreshes global readiness data for the active project and scope.
   */
  const handleRefresh = useCallback(() => {
    if (selectedProjectOption?.value) {
      loadGlobalReadiness(selectedProjectOption.value, scopeMode);
    } else {
      bootstrapProjects();
    }
  }, [bootstrapProjects, loadGlobalReadiness, scopeMode, selectedProjectOption]);

  /**
   * Elevates and refreshes the 5-section English Cutover Risk Brief right at the top of the page.
   */
  const handleGenerateBrief = useCallback(() => {
    setIsBriefElevated(true);
    setCopyFeedback(null);
  }, []);

  /**
   * Attempts to copy `riskBriefText` to the system clipboard via `navigator.clipboard.writeText`
   * inside a `try/catch` block. Even when iframe sandbox policies block clipboard writes,
   * the always-visible read-only `TextArea` below remains ready for manual Select-All + Copy.
   */
  const handleCopyBrief = useCallback(async () => {
    const textToCopy = readinessData?.riskBriefText || '';
    if (!textToCopy) {
      return;
    }

    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(textToCopy);
        setCopyFeedback({
          type: 'success',
          message: 'Cutover Risk Brief copied to clipboard.'
        });
      } else {
        setCopyFeedback({
          type: 'info',
          message:
            'Clipboard API unavailable in this browser frame — press Ctrl+A / Cmd+A inside the read-only text box below to copy.'
        });
      }
    } catch (_err) {
      setCopyFeedback({
        type: 'info',
        message:
          'Browser sandbox blocked direct clipboard access — select all text in the read-only box below and press Ctrl+C / Cmd+C.'
      });
    }
  }, [readinessData]);

  /**
   * Renders the 5-Section English Cutover Risk Brief card with `Copy to Clipboard` button
   * AND an always-rendered read-only `TextArea` directly underneath.
   */
  const renderRiskBriefSection = (isElevatedView) => {
    const summaryText = readinessData?.riskBriefText || '';

    return (
      <Box xcss={isElevatedView ? briefHighlightCardStyle : sectionCardStyle}>
        <Stack space="space.150">
          <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.100">
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Heading as="h3" size="medium">
                  Manufacturing Cutover Risk Brief (Executive Export)
                </Heading>
                <Lozenge appearance={readinessData?.lozengeAppearance || 'default'} isBold>
                  {readinessData?.verdict || ''}
                </Lozenge>
              </Inline>
              <Text size="small" color="color.text.subtlest">
                Deterministic 5-section go-live readiness summary covering verdict, hard blockers,
                unassessed blind spots, 72h schedule risks, and N/A blocker waivers.
              </Text>
            </Stack>

            <Inline space="space.100" alignBlock="center">
              <Button
                appearance="primary"
                iconBefore="copy"
                onClick={handleCopyBrief}
                isDisabled={!summaryText}
              >
                Copy to Clipboard
              </Button>
              {isElevatedView && (
                <Button
                  appearance="subtle"
                  onClick={() => setIsBriefElevated(false)}
                >
                  Dock to Bottom
                </Button>
              )}
            </Inline>
          </Inline>

          {copyFeedback && (
            <SectionMessage
              appearance={copyFeedback.type === 'success' ? 'success' : 'information'}
            >
              <Text>{copyFeedback.message}</Text>
            </SectionMessage>
          )}

          {/* Always-rendered read-only TextArea fallback per Spec Section 8.2 */}
          <TextArea
            id="cutover-risk-brief-textarea"
            name="cutoverRiskBrief"
            value={summaryText}
            isReadOnly
            isMonospaced
            minimumRows={18}
            resize="vertical"
          />
        </Stack>
      </Box>
    );
  };

  if (isBootstrapping) {
    return (
      <Box xcss={pageContainerStyle}>
        <Inline space="space.150" alignBlock="center">
          <Spinner size="large" />
          <Text>Initializing Cutover Ready Command Center...</Text>
        </Inline>
      </Box>
    );
  }

  // Site has zero accessible Jira projects.
  if (!errorMsg && projects.length === 0) {
    return (
      <Box xcss={pageContainerStyle}>
        <EmptyState
          header="No Accessible Jira Projects Found"
          description="Create a Jira project for your ERP, MES, or shop-floor cutover program first, then open Cutover Ready to monitor go-live readiness."
          primaryAction={
            <Button appearance="primary" onClick={bootstrapProjects}>
              Reload Projects
            </Button>
          }
        />
      </Box>
    );
  }

  const projectOptions = projects.map((proj) => ({
    label: `${proj.name} (${proj.key})`,
    value: proj.key
  }));

  const kpis = readinessData?.kpis || {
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
  };

  // Build Group Breakdown DynamicTable head & rows.
  const groupTableHead = {
    cells: [
      { key: 'group', content: 'Manufacturing Cutover Group', isSortable: true },
      { key: 'readiness', content: 'Weighted Readiness', isSortable: true },
      { key: 'checks', content: 'Done / Applicable' },
      { key: 'blockers', content: 'Open Blockers', isSortable: true },
      { key: 'standards', content: 'Open Standards', isSortable: true },
      { key: 'waived', content: 'Waived Blockers (N/A)', isSortable: true }
    ]
  };

  const groupTableRows = (readinessData?.groupMetrics || []).map((grp) => ({
    key: `grp-row-${grp.groupId}`,
    cells: [
      {
        key: grp.label,
        content: <Text weight="semibold">{grp.label}</Text>
      },
      {
        key: grp.readinessPct,
        content: (
          <Stack space="space.050">
            <Text weight="bold">{`${grp.readinessPct}%`}</Text>
            <ProgressBar
              value={toProgressDecimal(grp.readinessPct)}
              ariaLabel={`${grp.label} readiness ${grp.readinessPct}%`}
            />
          </Stack>
        )
      },
      {
        key: `${grp.doneCount}-${grp.applicableCount}`,
        content: <Text>{`${grp.doneCount} / ${grp.applicableCount}`}</Text>
      },
      {
        key: grp.openBlockers,
        content: (
          <Lozenge appearance={grp.openBlockers > 0 ? 'removed' : 'success'}>
            {String(grp.openBlockers)}
          </Lozenge>
        )
      },
      {
        key: grp.openStandards,
        content: (
          <Lozenge appearance={grp.openStandards > 0 ? 'moved' : 'default'}>
            {String(grp.openStandards)}
          </Lozenge>
        )
      },
      {
        key: grp.waivedBlockers,
        content: (
          <Lozenge appearance={grp.waivedBlockers > 0 ? 'moved' : 'default'}>
            {String(grp.waivedBlockers)}
          </Lozenge>
        )
      }
    ]
  }));

  // Build Scoped Issues DynamicTable head & rows.
  const issueTableHead = {
    cells: [
      { key: 'key', content: 'Issue Key', isSortable: true },
      { key: 'type', content: 'Type & Template', isSortable: true },
      { key: 'summary', content: 'Summary', isSortable: true },
      { key: 'status', content: 'Issue Gate Status', isSortable: true },
      { key: 'progress', content: 'Readiness', isSortable: true },
      { key: 'findings', content: 'Gate & Audit Findings' },
      { key: 'schedule', content: 'Due Date & Risk', isSortable: true }
    ]
  };

  const issueTableRows = (readinessData?.scopedIssues || []).map((iss) => {
    const findingsParts = [];
    if (!iss.isAssessed) {
      findingsParts.push(`Unassessed (${iss.totalChecks} checks untouched)`);
    } else if (iss.allNaInvalid) {
      findingsParts.push('INVALID (ALL N/A) — rejected');
    } else {
      if (iss.openBlockers > 0) {
        findingsParts.push(
          `${iss.openBlockers} open blocker${iss.openBlockers === 1 ? '' : 's'}`
        );
      }
      if (iss.openStandards > 0) {
        findingsParts.push(
          `${iss.openStandards} pending standard${iss.openStandards === 1 ? '' : 's'}`
        );
      }
      if (iss.waivedBlockersCount > 0) {
        findingsParts.push(
          `${iss.waivedBlockersCount} blocker${iss.waivedBlockersCount === 1 ? '' : 's'} marked N/A`
        );
      }
      if (findingsParts.length === 0) {
        findingsParts.push('All applicable checks verified');
      }
    }

    return {
      key: `issue-row-${iss.issueId}`,
      cells: [
        {
          key: iss.issueKey,
          content: (
            <Text>
              <Link href={`/browse/${iss.issueKey}`} openNewTab>
                <Strong>{iss.issueKey}</Strong>
              </Link>
            </Text>
          )
        },
        {
          key: iss.issueType,
          content: (
            <Stack space="space.025">
              <Text weight="medium">{iss.issueType}</Text>
              <Text size="small" color="color.text.subtlest">
                {`${iss.totalChecks} checks`}
              </Text>
            </Stack>
          )
        },
        {
          key: iss.summary,
          content: <Text>{iss.summary}</Text>
        },
        {
          key: iss.status,
          content: (
            <Inline space="space.050" alignBlock="center" shouldWrap>
              {/* Single-issue status strictly displays UNASSESSED / NO-GO / CONDITIONAL GO / READY */}
              <Lozenge appearance={iss.statusAppearance} isBold>
                {iss.status}
              </Lozenge>
              {iss.allNaInvalid && (
                <Lozenge appearance="removed" isBold>
                  INVALID (ALL N/A)
                </Lozenge>
              )}
            </Inline>
          )
        },
        {
          key: iss.completionPct,
          content: (
            <Stack space="space.050">
              <Text size="small" weight="semibold">
                {`${iss.completionPct}% (${iss.doneCount}/${iss.applicableCount})`}
              </Text>
              <ProgressBar
                value={toProgressDecimal(iss.completionPct)}
                ariaLabel={`${iss.issueKey} readiness ${iss.completionPct}%`}
              />
            </Stack>
          )
        },
        {
          key: findingsParts.join(', '),
          content: <Text size="small">{findingsParts.join(' · ')}</Text>
        },
        {
          key: iss.dueDate || '9999-99-99',
          content: (
            <Inline space="space.075" alignBlock="center" shouldWrap>
              <Text size="small">{iss.dueDate || '—'}</Text>
              {iss.scheduleRisk && (
                <Lozenge
                  appearance={
                    iss.scheduleRisk === SCHEDULE_RISK.OVERDUE ? 'removed' : 'moved'
                  }
                  isBold
                >
                  {iss.scheduleRisk}
                </Lozenge>
              )}
            </Inline>
          )
        }
      ]
    };
  });

  return (
    <Box xcss={pageContainerStyle}>
      <Stack space="space.300">
        {/* Page Header */}
        <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.100">
          <Stack space="space.050">
            <Heading as="h1" size="large">
              Cutover Ready — Manufacturing ERP & MES Go-Live Gatekeeper
            </Heading>
            <Text color="color.text.subtlest">
              Plant cutover readiness command center · Item-weighted verification, blind-spot
              detection & hard-blocker waiver auditing
            </Text>
          </Stack>
          <Lozenge appearance="inprogress">100% Runs on Atlassian</Lozenge>
        </Inline>

        {/* Top Control Bar */}
        <Box xcss={controlBarStyle}>
          <Inline spread="space-between" alignBlock="start" shouldWrap rowSpace="space.150">
            <Inline space="space.250" alignBlock="start" shouldWrap rowSpace="space.150">
              {/* Project Selector + 50-project note */}
              <Stack space="space.050">
                <Text size="small" weight="bold">
                  Jira Project
                </Text>
                <Box xcss={selectBoxStyle}>
                  <Select
                    inputId="cutover-project-select"
                    options={projectOptions}
                    value={selectedProjectOption}
                    onChange={handleProjectChange}
                    placeholder="Select a Jira project..."
                    isSearchable
                  />
                </Box>
                <Text size="small" color="color.text.subtlest">
                  {hasMoreProjects
                    ? 'Showing up to 50 accessible projects (more exist on this site)'
                    : 'Showing up to 50 accessible projects'}
                </Text>
              </Stack>

              {/* Scope Mode Toggle */}
              <Stack space="space.050">
                <Text size="small" weight="bold">
                  Evaluation Scope
                </Text>
                <ButtonGroup label="Evaluation scope filter">
                  <Button
                    isSelected={scopeMode === SCOPE_MODES.ALL}
                    onClick={() => handleScopeChange(SCOPE_MODES.ALL)}
                  >
                    All Project Issues
                  </Button>
                  <Button
                    isSelected={scopeMode === SCOPE_MODES.ASSESSED_ONLY}
                    onClick={() => handleScopeChange(SCOPE_MODES.ASSESSED_ONLY)}
                  >
                    Assessed Issues Only
                  </Button>
                </ButtonGroup>
                <Text size="small" color="color.text.subtlest">
                  {scopeMode === SCOPE_MODES.ALL
                    ? 'Includes unassessed issues as full blind-spot risk'
                    : 'Evaluates only issues with saved KVS checklists'}
                </Text>
              </Stack>
            </Inline>

            {/* Action Buttons */}
            <Stack space="space.050">
              <Text size="small" weight="bold">
                Actions
              </Text>
              <Inline space="space.100" alignBlock="center">
                <Button
                  appearance="default"
                  iconBefore="refresh"
                  isDisabled={isLoadingReadiness}
                  onClick={handleRefresh}
                >
                  {isLoadingReadiness ? 'Refreshing...' : 'Refresh'}
                </Button>
                <Button
                  appearance="primary"
                  iconBefore="document"
                  isDisabled={
                    isLoadingReadiness || !readinessData || readinessData.isEmptyProject
                  }
                  onClick={handleGenerateBrief}
                >
                  Generate Cutover Risk Brief
                </Button>
              </Inline>
            </Stack>
          </Inline>
        </Box>

        {/* Error State */}
        {errorMsg && (
          <SectionMessage appearance="error" title="Error Loading Global Cutover Readiness">
            <Stack space="space.100">
              <Text>{errorMsg}</Text>
              <Inline>
                <Button appearance="primary" onClick={handleRefresh}>
                  Retry
                </Button>
              </Inline>
            </Stack>
          </SectionMessage>
        )}

        {/* Loading Spinner */}
        {isLoadingReadiness && !readinessData && (
          <Box padding="space.300">
            <Inline space="space.150" alignBlock="center">
              <Spinner size="medium" />
              <Text>
                Scanning project issues via JQL and aggregating Forge KVS cutover records...
              </Text>
            </Inline>
          </Box>
        )}

        {/* Main Content Area */}
        {readinessData &&
          (readinessData.isEmptyProject ? (
            /* Spec Section 6.4.1: True Empty Project (totalProjectIssues === 0)
               Render ONLY EmptyState — do NOT stack NOT ASSESSED banner, KPI cards, or tables. */
            <EmptyState
              header={`No Issues Found in ${readinessData.project?.name || selectedProjectOption?.label || 'Selected Project'}`}
              description="This Jira project does not contain any issues yet. Create your ERP, MES, or shop-floor cutover issues in Jira first, then open their issue panels to start cutover readiness verification."
              primaryAction={
                <Button appearance="primary" onClick={handleRefresh}>
                  Refresh Project
                </Button>
              }
            />
          ) : (
            <Stack space="space.300">
              {/* Four-State Overall Verdict Banner */}
              <SectionMessage
                appearance={readinessData.sectionAppearance}
                title={`Overall Plant Cutover Gate Verdict: ${readinessData.verdict}`}
              >
                <Stack space="space.100">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Lozenge appearance={readinessData.lozengeAppearance} isBold>
                      {readinessData.verdict}
                    </Lozenge>
                    <Text weight="semibold">
                      {`${readinessData.project?.name} (${readinessData.project?.key}) · ${
                        scopeMode === SCOPE_MODES.ASSESSED_ONLY
                          ? 'Assessed Issues Only'
                          : 'All Project Issues'
                      }`}
                    </Text>
                    {isLoadingReadiness && <Spinner size="small" />}
                  </Inline>
                  <Text>{readinessData.verdictBannerMessage}</Text>
                </Stack>
              </SectionMessage>

              {/* Elevated Risk Brief View (when user clicks Generate Cutover Risk Brief) */}
              {isBriefElevated && renderRiskBriefSection(true)}

              {/* 6 Core KPI Cards */}
              <Inline space="space.150" shouldWrap rowSpace="space.150">
                {/* KPI 1: Overall Readiness */}
                <Box xcss={kpiCardStyle}>
                  <Stack space="space.075">
                    <Text size="small" color="color.text.subtlest" weight="semibold">
                      OVERALL READINESS
                    </Text>
                    <Heading as="h2" size="large">
                      {`${kpis.overallReadinessPct}%`}
                    </Heading>
                    <ProgressBar
                      value={toProgressDecimal(kpis.overallReadinessPct)}
                      ariaLabel={`Overall project readiness ${kpis.overallReadinessPct}%`}
                    />
                    <Text size="small" color="color.text.subtlest">
                      {`${kpis.overallDoneCount} / ${kpis.overallApplicableCount} applicable checks`}
                    </Text>
                  </Stack>
                </Box>

                {/* KPI 2: Assessed Issues */}
                <Box xcss={kpiCardStyle}>
                  <Stack space="space.075">
                    <Text size="small" color="color.text.subtlest" weight="semibold">
                      ASSESSED ISSUES
                    </Text>
                    <Heading as="h2" size="large">
                      {`${kpis.assessedCount} / ${kpis.scopedTotalCount}`}
                    </Heading>
                    <Text size="small" color="color.text.subtlest">
                      {scopeMode === SCOPE_MODES.ASSESSED_ONLY
                        ? `Project total: ${readinessData.projectAssessedCount} / ${readinessData.totalProjectIssues}`
                        : `${readinessData.totalProjectIssues} total project issues`}
                    </Text>
                  </Stack>
                </Box>

                {/* KPI 3: Open Hard Blockers */}
                <Box
                  xcss={
                    kpis.totalOpenBlockers > 0 || kpis.invalidAllNaCount > 0
                      ? kpiDangerCardStyle
                      : kpiCardStyle
                  }
                >
                  <Stack space="space.075">
                    <Text size="small" color="color.text.subtlest" weight="semibold">
                      OPEN HARD BLOCKERS
                    </Text>
                    <Inline space="space.100" alignBlock="center">
                      <Heading as="h2" size="large">
                        {String(kpis.totalOpenBlockers)}
                      </Heading>
                      <Lozenge
                        appearance={kpis.totalOpenBlockers > 0 ? 'removed' : 'success'}
                      >
                        {kpis.totalOpenBlockers > 0 ? 'VETO' : 'CLEAR'}
                      </Lozenge>
                    </Inline>
                    <Text size="small" color="color.text.subtlest">
                      {kpis.invalidAllNaCount > 0
                        ? `+ ${kpis.invalidAllNaCount} invalid all-N/A issue(s)`
                        : 'One-veto go-live gate checks'}
                    </Text>
                  </Stack>
                </Box>

                {/* KPI 4: Unassessed Blind Spots */}
                <Box
                  xcss={
                    kpis.unassessedCount > 0 && scopeMode === SCOPE_MODES.ALL
                      ? kpiDangerCardStyle
                      : kpiCardStyle
                  }
                >
                  <Stack space="space.075">
                    <Text size="small" color="color.text.subtlest" weight="semibold">
                      UNASSESSED BLIND SPOTS
                    </Text>
                    <Inline space="space.100" alignBlock="center">
                      <Heading as="h2" size="large">
                        {String(kpis.unassessedCount)}
                      </Heading>
                      {kpis.unassessedCount > 0 && (
                        <Lozenge appearance="removed">BLIND SPOT</Lozenge>
                      )}
                    </Inline>
                    <Text size="small" color="color.text.subtlest">
                      {scopeMode === SCOPE_MODES.ASSESSED_ONLY &&
                      readinessData.projectUnassessedCount > 0
                        ? `${readinessData.projectUnassessedCount} excluded by current scope`
                        : 'Issues never opened for verification'}
                    </Text>
                  </Stack>
                </Box>

                {/* KPI 5: At-Risk / Overdue */}
                <Box
                  xcss={
                    kpis.overdueCount > 0
                      ? kpiDangerCardStyle
                      : kpis.dueSoonCount > 0
                        ? kpiWarningCardStyle
                        : kpiCardStyle
                  }
                >
                  <Stack space="space.075">
                    <Text size="small" color="color.text.subtlest" weight="semibold">
                      AT-RISK / OVERDUE
                    </Text>
                    <Heading as="h2" size="large">
                      {String(kpis.scheduleRiskCount)}
                    </Heading>
                    <Text size="small" color="color.text.subtlest">
                      {`${kpis.overdueCount} overdue · ${kpis.dueSoonCount} due within 72h`}
                    </Text>
                  </Stack>
                </Box>

                {/* KPI 6: Blockers Marked N/A */}
                <Box
                  xcss={
                    kpis.totalWaivedBlockers > 0 ? kpiWarningCardStyle : kpiCardStyle
                  }
                >
                  <Stack space="space.075">
                    <Text size="small" color="color.text.subtlest" weight="semibold">
                      BLOCKERS MARKED N/A
                    </Text>
                    <Inline space="space.100" alignBlock="center">
                      <Heading as="h2" size="large">
                        {String(kpis.totalWaivedBlockers)}
                      </Heading>
                      {kpis.totalWaivedBlockers > 0 && (
                        <Lozenge appearance="moved">AUDITED</Lozenge>
                      )}
                    </Inline>
                    <Text size="small" color="color.text.subtlest">
                      Hard-blocker waivers logged for audit
                    </Text>
                  </Stack>
                </Box>
              </Inline>

              {/* Group Readiness Bar Chart + Breakdown Table */}
              <Box xcss={sectionCardStyle}>
                <Stack space="space.200">
                  <Stack space="space.050">
                    <Heading as="h3" size="medium">
                      Readiness by Manufacturing Cutover Domain
                    </Heading>
                    <Text size="small" color="color.text.subtlest">
                      Weighted by applicable checklist items across Data Migration, Shop-Floor UAT,
                      Operator Training & Role Access, and Rollback Fallback Plans.
                    </Text>
                  </Stack>

                  <HorizontalBarChart
                    title="Group Weighted Readiness (%)"
                    subtitle="0% to 100% completion across applicable checks in current scope"
                    data={readinessData.chartData}
                    xAccessor="group"
                    yAccessor="readinessPct"
                    height={260}
                  />

                  <DynamicTable
                    head={groupTableHead}
                    rows={groupTableRows}
                    isFixedSize={false}
                  />
                </Stack>
              </Box>

              {/* High-Risk Schedule & Hard-Blocker Waiver Watchlist */}
              {(readinessData.scheduleRiskIssues.length > 0 ||
                readinessData.waivedBlockerRecords.length > 0) && (
                <Box xcss={sectionCardStyle}>
                  <Stack space="space.200">
                    {readinessData.scheduleRiskIssues.length > 0 && (
                      <Stack space="space.100">
                        <Inline space="space.100" alignBlock="center">
                          <Heading as="h3" size="medium">
                            High-Priority Schedule Risk Watchlist (Not Yet READY)
                          </Heading>
                          <Badge appearance="removed">
                            {readinessData.scheduleRiskIssues.length}
                          </Badge>
                        </Inline>
                        <Text size="small" color="color.text.subtlest">
                          Unready issues that are already past their cutover due date (`OVERDUE`) or
                          due within the next 72 hours (`DUE SOON`).
                        </Text>

                        <Stack space="space.075">
                          {readinessData.scheduleRiskIssues.map((iss) => (
                            <Box key={`risk-${iss.issueId}`} xcss={alertRowStyle}>
                              <Inline
                                spread="space-between"
                                alignBlock="center"
                                shouldWrap
                                rowSpace="space.075"
                              >
                                <Inline space="space.100" alignBlock="center" shouldWrap>
                                  <Lozenge
                                    appearance={
                                      iss.scheduleRisk === SCHEDULE_RISK.OVERDUE
                                        ? 'removed'
                                        : 'moved'
                                    }
                                    isBold
                                  >
                                    {iss.scheduleRisk}
                                  </Lozenge>
                                  <Text>
                                    <Link href={`/browse/${iss.issueKey}`} openNewTab>
                                      <Strong>{iss.issueKey}</Strong>
                                    </Link>
                                  </Text>
                                  <Text weight="medium">{iss.summary}</Text>
                                </Inline>

                                <Inline space="space.100" alignBlock="center">
                                  <Text size="small" color="color.text.subtlest">
                                    {`Due ${iss.dueDate}`}
                                  </Text>
                                  <Lozenge appearance={iss.statusAppearance} isBold>
                                    {iss.status}
                                  </Lozenge>
                                  <Text size="small" weight="semibold">
                                    {`${iss.completionPct}%`}
                                  </Text>
                                </Inline>
                              </Inline>
                            </Box>
                          ))}
                        </Stack>
                      </Stack>
                    )}

                    {readinessData.waivedBlockerRecords.length > 0 && (
                      <Stack space="space.100">
                        <Inline space="space.100" alignBlock="center">
                          <Heading as="h4" size="small">
                            Audited Hard-Blocker Waivers (Marked N/A)
                          </Heading>
                          <Lozenge appearance="moved">
                            {String(readinessData.waivedBlockerRecords.length)}
                          </Lozenge>
                        </Inline>
                        <Stack space="space.050">
                          {readinessData.waivedBlockerRecords.map((rec) => (
                            <Box
                              key={`waived-${rec.issueKey}-${rec.id}`}
                              xcss={alertRowStyle}
                            >
                              <Inline space="space.100" alignBlock="center" shouldWrap>
                                <Lozenge appearance="moved">BLOCKER N/A</Lozenge>
                                <Text>
                                  <Link href={`/browse/${rec.issueKey}`} openNewTab>
                                    <Strong>{rec.issueKey}</Strong>
                                  </Link>
                                  {` · (${rec.id} | ${rec.groupLabel}) ${rec.label}`}
                                </Text>
                              </Inline>
                            </Box>
                          ))}
                        </Stack>
                      </Stack>
                    )}
                  </Stack>
                </Box>
              )}

              {/* Full Scoped Project Issues Table */}
              <Box xcss={sectionCardStyle}>
                <Stack space="space.150">
                  <Inline spread="space-between" alignBlock="center" shouldWrap>
                    <Stack space="space.025">
                      <Heading as="h3" size="medium">
                        {scopeMode === SCOPE_MODES.ASSESSED_ONLY
                          ? `Assessed Project Issues (${readinessData.scopedIssues.length})`
                          : `All Project Issues (${readinessData.scopedIssues.length})`}
                      </Heading>
                      <Text size="small" color="color.text.subtlest">
                        Click any issue key to open its Jira view and complete or update its Cutover
                        Ready checklist panel.
                      </Text>
                    </Stack>
                    {readinessData.verdict === GLOBAL_VERDICT.CUTOVER_READY && (
                      <Lozenge appearance="success" isBold>
                        ALL GATES VERIFIED
                      </Lozenge>
                    )}
                  </Inline>

                  <DynamicTable
                    head={issueTableHead}
                    rows={issueTableRows}
                    rowsPerPage={15}
                    isFixedSize={false}
                    emptyView={
                      <Box padding="space.200">
                        <Text color="color.text.subtlest">
                          No assessed issues exist in this project yet. Switch scope to All Project
                          Issues or open any Jira issue panel to begin cutover readiness checks.
                        </Text>
                      </Box>
                    }
                  />
                </Stack>
              </Box>

              {/* Bottom Docked Risk Brief Section (when not already elevated to top) */}
              {!isBriefElevated && renderRiskBriefSection(false)}
            </Stack>
          ))}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
