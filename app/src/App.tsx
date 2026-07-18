import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import failedReportData from "./fixtures/failed-report.json";
import passedReportData from "./fixtures/passed-report.json";
import {
  evidenceLabels,
  localizeReportText,
  severityLabels,
  statusLabels,
  uiCopy,
  type Language,
} from "./i18n";
import type {
  Checkpoint,
  Evidence,
  EvidenceType,
  RescueReport,
  Severity,
  VerificationStatus,
} from "./types";

const failedReport = failedReportData as unknown as RescueReport;
const passedReport = passedReportData as unknown as RescueReport;

type Scenario = "failed" | "passed";

const verificationStatuses = new Set<VerificationStatus>(["passed", "warning", "failed"]);
const evidenceTypes = new Set<EvidenceType>([
  "code",
  "test",
  "lint",
  "diff",
  "dependency",
  "rollback",
]);
const severities = new Set<Severity>(["critical", "high", "medium", "low"]);
const requiredCheckpointIds = ["intent", "tests", "risk", "rollback"] as const;
const requiredLogKinds: EvidenceType[] = [
  "diff",
  "dependency",
  "test",
  "lint",
  "rollback",
];

const checkpointPositions = [
  { left: "19%", top: "27%" },
  { left: "81%", top: "27%" },
  { left: "81%", top: "73%" },
  { left: "19%", top: "73%" },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isVerificationStatus(value: unknown): value is VerificationStatus {
  return typeof value === "string" && verificationStatuses.has(value as VerificationStatus);
}

function isEvidence(value: unknown): value is Evidence {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.type === "string" &&
    evidenceTypes.has(value.type as EvidenceType) &&
    typeof value.source === "string" &&
    typeof value.detail === "string" &&
    (value.location === undefined || typeof value.location === "string")
  );
}

function hasUniqueValues(values: string[]) {
  return new Set(values).size === values.length;
}

function deriveReportStatus(report: RescueReport): VerificationStatus {
  const allRequirementsPassed = report.requirements.every(
    (requirement) => requirement.status === "passed",
  );
  const allCheckpointsPassed = report.checkpoints.every(
    (checkpoint) => checkpoint.status === "passed",
  );
  const allRequiredLogsPassed = requiredLogKinds.every((kind) =>
    report.evidenceLog.some((entry) => entry.kind === kind && entry.status === "passed"),
  );
  const hasFailedRequirement = report.requirements.some(
    (requirement) => requirement.status === "failed",
  );
  const hasFailedCheckpoint = report.checkpoints.some(
    (checkpoint) => checkpoint.status === "failed",
  );
  const hasFailedRequiredLog = report.evidenceLog.some(
    (entry) => requiredLogKinds.includes(entry.kind) && entry.status === "failed",
  );

  if (
    allRequirementsPassed &&
    allCheckpointsPassed &&
    allRequiredLogsPassed &&
    report.rollback.status === "passed" &&
    report.rollback.verified
  ) {
    return "passed";
  }
  if (
    hasFailedRequirement ||
    hasFailedCheckpoint ||
    hasFailedRequiredLog ||
    report.rollback.status === "failed"
  ) {
    return "failed";
  }
  return "warning";
}

function isMissionCleared(report: RescueReport) {
  return (
    report.summary.status === "passed" &&
    report.summary.score === 100 &&
    deriveReportStatus(report) === "passed" &&
    report.bugs.length === 0
  );
}

function isRescueReport(value: unknown): value is RescueReport {
  if (!isRecord(value)) return false;
  const mission = value.mission;
  const summary = value.summary;
  const rollback = value.rollback;

  if (!isRecord(mission) || !isRecord(summary) || !isRecord(rollback)) return false;
  if (
    value.schemaVersion !== "1.0.0" ||
    !["fixture", "collector", "codex"].includes(String(value.reportSource)) ||
    typeof mission.id !== "string" ||
    typeof mission.title !== "string" ||
    typeof mission.objective !== "string" ||
    typeof mission.repository !== "string" ||
    typeof mission.baseRef !== "string" ||
    typeof mission.headRef !== "string" ||
    typeof mission.generatedAt !== "string" ||
    typeof mission.model !== "string" ||
    (value.reportSource === "codex" && mission.model !== "gpt-5.6") ||
    (value.reportSource === "fixture" && mission.model !== "fixture") ||
    !isVerificationStatus(summary.status) ||
    typeof summary.score !== "number" ||
    !Number.isInteger(summary.score) ||
    summary.score < 0 ||
    summary.score > 100 ||
    typeof summary.verifiedRequirements !== "number" ||
    !Number.isInteger(summary.verifiedRequirements) ||
    typeof summary.totalRequirements !== "number" ||
    !Number.isInteger(summary.totalRequirements)
  ) {
    return false;
  }

  if (
    !Array.isArray(value.requirements) ||
    !value.requirements.every((item) => {
      if (!isRecord(item) || !Array.isArray(item.evidence)) return false;
      const evidence = item.evidence;
      const basicShape =
        typeof item.id === "string" &&
        typeof item.text === "string" &&
        isVerificationStatus(item.status) &&
        typeof item.reason === "string" &&
        evidence.every(isEvidence);
      const passedHasConcreteProof =
        item.status !== "passed" ||
        evidence.some((entry) => entry.type === "code" || entry.type === "test");
      return basicShape && passedHasConcreteProof;
    })
  ) {
    return false;
  }

  if (
    !Array.isArray(value.checkpoints) ||
    value.checkpoints.length !== 4 ||
    !value.checkpoints.every(
      (item) =>
        isRecord(item) &&
        typeof item.id === "string" &&
        typeof item.label === "string" &&
        isVerificationStatus(item.status) &&
        typeof item.summary === "string" &&
        isStringArray(item.evidenceIds),
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.bugs) ||
    !value.bugs.every(
      (item) =>
        isRecord(item) &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.severity === "string" &&
        severities.has(item.severity as Severity) &&
        typeof item.description === "string" &&
        typeof item.requirementId === "string" &&
        typeof item.fixHint === "string",
    ) ||
    !Array.isArray(value.risks) ||
    !value.risks.every(
      (item) =>
        isRecord(item) &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.severity === "string" &&
        severities.has(item.severity as Severity) &&
        typeof item.description === "string" &&
        typeof item.mitigation === "string",
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(value.evidenceLog) ||
    !value.evidenceLog.every(
      (item) =>
        isRecord(item) &&
        typeof item.id === "string" &&
        typeof item.kind === "string" &&
        evidenceTypes.has(item.kind as EvidenceType) &&
        typeof item.command === "string" &&
        isVerificationStatus(item.status) &&
        typeof item.summary === "string" &&
        (item.artifact === undefined || typeof item.artifact === "string"),
    )
  ) {
    return false;
  }

  if (
    !isVerificationStatus(rollback.status) ||
    typeof rollback.strategy !== "string" ||
    typeof rollback.command !== "string" ||
    typeof rollback.verified !== "boolean" ||
    typeof rollback.notes !== "string"
  ) {
    return false;
  }

  const report = value as unknown as RescueReport;
  const requirementIds = report.requirements.map((requirement) => requirement.id);
  const checkpointIds = report.checkpoints.map((checkpoint) => checkpoint.id);
  const evidenceIds = report.requirements.flatMap((requirement) =>
    requirement.evidence.map((evidence) => evidence.id),
  );
  const logIds = report.evidenceLog.map((entry) => entry.id);
  const logKinds = report.evidenceLog.map((entry) => entry.kind);
  const knownEvidenceIds = new Set([...evidenceIds, ...logIds]);
  const nonPassedRequirementIds = new Set(
    report.requirements
      .filter((requirement) => requirement.status !== "passed")
      .map((requirement) => requirement.id),
  );
  const bugRequirementIds = new Set(report.bugs.map((bug) => bug.requirementId));

  if (
    report.requirements.length === 0 ||
    !hasUniqueValues(requirementIds) ||
    !hasUniqueValues(evidenceIds) ||
    !hasUniqueValues(logIds) ||
    !hasUniqueValues(logKinds) ||
    !hasUniqueValues(checkpointIds) ||
    !requiredCheckpointIds.every((id) => checkpointIds.includes(id)) ||
    !requiredLogKinds.every((kind) => logKinds.includes(kind))
  ) {
    return false;
  }

  if (
    report.checkpoints.some(
      (checkpoint) =>
        (checkpoint.status === "passed" && checkpoint.evidenceIds.length === 0) ||
        checkpoint.evidenceIds.some((id) => !knownEvidenceIds.has(id)),
    ) ||
    report.bugs.some(
      (bug) =>
        !requirementIds.includes(bug.requirementId) ||
        !nonPassedRequirementIds.has(bug.requirementId),
    ) ||
    [...nonPassedRequirementIds].some((id) => !bugRequirementIds.has(id))
  ) {
    return false;
  }

  const testsCheckpoint = report.checkpoints.find((checkpoint) => checkpoint.id === "tests");
  const rollbackCheckpoint = report.checkpoints.find(
    (checkpoint) => checkpoint.id === "rollback",
  );
  const verifiedRequirements = report.requirements.filter(
    (requirement) => requirement.status === "passed",
  ).length;
  const derivedStatus = deriveReportStatus(report);

  return (
    report.summary.verifiedRequirements === verifiedRequirements &&
    report.summary.totalRequirements === report.requirements.length &&
    report.summary.status === derivedStatus &&
    (derivedStatus === "passed"
      ? report.summary.score === 100 && report.bugs.length === 0
      : report.summary.score < 100) &&
    !(
      report.evidenceLog.some(
        (entry) => entry.kind === "test" && entry.status === "failed",
      ) && testsCheckpoint?.status === "passed"
    ) &&
    !(
      rollbackCheckpoint?.status === "passed" &&
      (report.rollback.status !== "passed" || !report.rollback.verified)
    )
  );
}

function Icon({
  name,
  size = 18,
  className = "",
}: {
  name:
    | "arrow"
    | "branch"
    | "bug"
    | "check"
    | "chevron"
    | "clock"
    | "code"
    | "diff"
    | "flask"
    | "history"
    | "risk"
    | "rocket"
    | "shield"
    | "spark"
    | "target"
    | "terminal"
    | "warning";
  size?: number;
  className?: string;
}) {
  const paths: Record<typeof name, ReactNode> = {
    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </>
    ),
    branch: (
      <>
        <circle cx="6" cy="5" r="2.5" />
        <circle cx="18" cy="6" r="2.5" />
        <circle cx="6" cy="19" r="2.5" />
        <path d="M6 7.5v9M8.5 8.5c4.8 0 3.9-2.5 7-2.5" />
      </>
    ),
    bug: (
      <>
        <path d="M8.5 9.5h7A2.5 2.5 0 0 1 18 12v4a6 6 0 0 1-12 0v-4a2.5 2.5 0 0 1 2.5-2.5Z" />
        <path d="M9 9.5V8a3 3 0 0 1 6 0v1.5M12 10v10M3.5 13H6m12 0h2.5M3 18h3.5m11 0H21M7 5l2 2m8-2-2 2" />
      </>
    ),
    check: <path d="m5 12.5 4.3 4.3L19.5 6.5" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    code: (
      <>
        <path d="m9 6-6 6 6 6M15 6l6 6-6 6" />
        <path d="m14 3-4 18" />
      </>
    ),
    diff: (
      <>
        <path d="M7 4v16m0-4 3-3m-3 3-3-3M17 4v16m-3-13 3-3 3 3" />
      </>
    ),
    flask: (
      <>
        <path d="M9 3h6M10 3v6l-5 8.5A2.3 2.3 0 0 0 7 21h10a2.3 2.3 0 0 0 2-3.5L14 9V3" />
        <path d="M7.5 16h9" />
      </>
    ),
    history: (
      <>
        <path d="M4 11a8 8 0 1 1 2.3 6" />
        <path d="M4 5v6h6M12 7v5l3 2" />
      </>
    ),
    risk: (
      <>
        <path d="M12 3 2.8 20h18.4L12 3Z" />
        <path d="M12 9v5m0 3v.1" />
      </>
    ),
    rocket: (
      <>
        <path d="M14 4c2.8-1.1 5.2-.7 6-.4.3.8.7 3.2-.4 6L13 16l-5-5 6-7Z" />
        <path d="m14.5 14.5.5 4.2-3 2.3-1-5M9.5 9.5 5.3 9 3 12l5 1" />
        <circle cx="16" cy="7.5" r="1.5" />
        <path d="M7 17c-1.6.2-2.8 1.2-3 3 1.8-.2 2.8-1.4 3-3Z" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 4.5 6v5.5c0 4.6 2.9 8 7.5 9.5 4.6-1.5 7.5-4.9 7.5-9.5V6L12 3Z" />
        <path d="m8.5 12 2.2 2.2 4.8-5" />
      </>
    ),
    spark: (
      <>
        <path d="m12 2 1.5 5.5L19 9l-5.5 1.5L12 16l-1.5-5.5L5 9l5.5-1.5L12 2Z" />
        <path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z" />
      </>
    ),
    target: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),
    terminal: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="m7 9 3 3-3 3m6 0h4" />
      </>
    ),
    warning: (
      <>
        <path d="M12 3 2.8 20h18.4L12 3Z" />
        <path d="M12 9v5m0 3v.1" />
      </>
    ),
  };

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <g
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      >
        {paths[name]}
      </g>
    </svg>
  );
}

function StatusGlyph({
  status,
  language,
  small = false,
}: {
  status: VerificationStatus;
  language: Language;
  small?: boolean;
}) {
  return (
    <span className={`status-glyph status-glyph--${status} ${small ? "is-small" : ""}`}>
      {status === "passed" ? (
        <Icon name="check" size={small ? 12 : 14} />
      ) : status === "failed" ? (
        <span aria-hidden="true" className="status-cross" />
      ) : (
        <span aria-hidden="true" className="status-dash" />
      )}
      <span className="sr-only">{statusLabels[language][status]}</span>
    </span>
  );
}

function PanelHeader({
  eyebrow,
  title,
  trailing,
}: {
  eyebrow: string;
  title: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="panel-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {trailing}
    </div>
  );
}

function CheckpointIcon({ id }: { id: string }) {
  const names: Record<string, "target" | "flask" | "shield" | "history"> = {
    intent: "target",
    tests: "flask",
    risk: "shield",
    rollback: "history",
  };
  return <Icon name={names[id] ?? "target"} size={22} />;
}

function PatchBot({
  checkpointIndex,
  scanning,
  cleared,
  language,
}: {
  checkpointIndex: number;
  scanning: boolean;
  cleared: boolean;
  language: Language;
}) {
  const position = checkpointPositions[Math.max(0, checkpointIndex)] ?? checkpointPositions[0];
  const copy = uiCopy[language];

  return (
    <div
      aria-label={`${copy.patchBotAtCheckpoint} ${checkpointIndex + 1}`}
      className={`patch-bot ${scanning ? "is-scanning" : ""} ${
        cleared ? "is-cleared" : ""
      }`}
      style={position}
    >
      <span className="bot-scan-ring" />
      <div className="bot-core">
        <span className="bot-antenna">
          <i />
        </span>
        <span className="bot-head">
          <i />
          <i />
        </span>
        <span className="bot-body">
          <b>R</b>
        </span>
        <span className="bot-arm bot-arm--left" />
        <span className="bot-arm bot-arm--right" />
      </div>
      <span className="bot-shadow" />
      <span className="bot-tag">{copy.patchBot}</span>
    </div>
  );
}

function SeverityBadge({
  severity,
  language,
}: {
  severity: Severity;
  language: Language;
}) {
  return (
    <span className={`severity severity--${severity}`}>
      {severityLabels[language][severity]}
    </span>
  );
}

function MissionCleared({
  verified,
  total,
  language,
}: {
  verified: number;
  total: number;
  language: Language;
}) {
  const copy = uiCopy[language];

  return (
    <div aria-live="polite" className="mission-cleared">
      <div className="clearance-orbit clearance-orbit--one" />
      <div className="clearance-orbit clearance-orbit--two" />
      <span className="clear-particle clear-particle--1" />
      <span className="clear-particle clear-particle--2" />
      <span className="clear-particle clear-particle--3" />
      <span className="clear-particle clear-particle--4" />
      <div className="clearance-badge">
        <Icon name="rocket" size={21} />
        <div>
          <strong>{copy.missionCleared}</strong>
          <span>
            {verified} / {total} {copy.requirementsVerifiedCount}
          </span>
        </div>
      </div>
    </div>
  );
}

function formatGeneratedAt(value: string, language: Language) {
  const date = new Date(value);
  const day = String(date.getUTCDate()).padStart(2, "0");
  const time = `${String(date.getUTCHours()).padStart(2, "0")}:${String(
    date.getUTCMinutes(),
  ).padStart(2, "0")}`;
  if (language === "ja") {
    return `${date.getUTCMonth() + 1}月${day}日 · ${time} UTC`;
  }
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${month} ${day} · ${time} UTC`;
}

function getInitialLanguage(): Language {
  try {
    return window.localStorage.getItem("repo-rescue-language") === "ja" ? "ja" : "en";
  } catch {
    return "en";
  }
}

function App() {
  const [language, setLanguage] = useState<Language>(getInitialLanguage);
  const [scenario, setScenario] = useState<Scenario>("failed");
  const [externalReport, setExternalReport] = useState<RescueReport | null>(null);
  const [bridgeState, setBridgeState] = useState<"loaded" | "error" | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStep, setScanStep] = useState(1);
  const [activeCheckpointId, setActiveCheckpointId] = useState("tests");
  const [showClearance, setShowClearance] = useState(false);
  const [briefCopied, setBriefCopied] = useState(false);
  const timers = useRef<number[]>([]);

  const copy = uiCopy[language];
  const localizedEvidenceLabels = evidenceLabels[language];
  const localize = (value: string) => localizeReportText(value, language);
  const report = externalReport ?? (scenario === "failed" ? failedReport : passedReport);
  const missionCleared = isMissionCleared(report);
  const activeCheckpoint =
    report.checkpoints.find((checkpoint) => checkpoint.id === activeCheckpointId) ??
    report.checkpoints[0];

  const allEvidence = useMemo(() => {
    const byId = new Map<string, Evidence>();
    report.requirements.forEach((requirement) => {
      requirement.evidence.forEach((evidence) => byId.set(evidence.id, evidence));
    });
    report.evidenceLog.forEach((entry) => {
      byId.set(entry.id, {
        id: entry.id,
        type: entry.kind,
        source: entry.command,
        detail: entry.summary,
        ...(entry.artifact ? { location: entry.artifact } : {}),
      });
    });
    return byId;
  }, [report]);

  const activeEvidence = activeCheckpoint.evidenceIds
    .map((id) => allEvidence.get(id))
    .filter((evidence): evidence is Evidence => Boolean(evidence));

  const clearTimers = () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
  };

  useEffect(() => clearTimers, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = uiCopy[language].documentTitle;
    try {
      window.localStorage.setItem("repo-rescue-language", language);
    } catch {
      // Language switching still works when storage is unavailable.
    }
  }, [language]);

  useEffect(() => {
    const reportPath = new URLSearchParams(window.location.search).get("report");
    if (!reportPath) return;

    let cancelled = false;
    const loadExternalReport = async () => {
      try {
        const response = await fetch(reportPath, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(`Report request failed: ${response.status}`);
        const candidate: unknown = await response.json();
        if (!isRescueReport(candidate)) throw new Error("Report shape is invalid");
        if (cancelled) return;

        const problemIndex = candidate.checkpoints.findIndex(
          (checkpoint) => checkpoint.status === "failed",
        );
        const warningIndex = candidate.checkpoints.findIndex(
          (checkpoint) => checkpoint.status === "warning",
        );
        const activeIndex = problemIndex >= 0 ? problemIndex : warningIndex >= 0 ? warningIndex : 3;
        setExternalReport(candidate);
        setScenario(candidate.summary.status === "passed" ? "passed" : "failed");
        setScanStep(activeIndex);
        setActiveCheckpointId(candidate.checkpoints[activeIndex]?.id ?? "intent");
        setShowClearance(isMissionCleared(candidate));
        setBridgeState("loaded");
      } catch {
        if (cancelled) return;
        setExternalReport(null);
        setBridgeState("error");
      }
    };

    void loadExternalReport();
    return () => {
      cancelled = true;
    };
  }, []);

  const chooseScenario = (nextScenario: Scenario) => {
    clearTimers();
    setExternalReport(null);
    setBridgeState(null);
    setIsScanning(false);
    setBriefCopied(false);
    setScenario(nextScenario);
    setScanStep(nextScenario === "passed" ? 3 : 1);
    setActiveCheckpointId(nextScenario === "passed" ? "rollback" : "tests");
    setShowClearance(nextScenario === "passed");
  };

  const runMission = () => {
    if (isScanning) return;
    clearTimers();
    setExternalReport(null);
    setBridgeState(null);
    setScenario("failed");
    setShowClearance(false);
    setBriefCopied(false);
    setIsScanning(true);
    setScanStep(0);
    setActiveCheckpointId("intent");

    report.checkpoints.forEach((checkpoint, index) => {
      timers.current.push(
        window.setTimeout(
          () => {
            setScanStep(index);
            setActiveCheckpointId(checkpoint.id);
          },
          260 + index * 430,
        ),
      );
    });

    timers.current.push(
      window.setTimeout(() => {
        setScenario("passed");
        setScanStep(3);
        setActiveCheckpointId("rollback");
        setIsScanning(false);
      }, 2050),
    );
    timers.current.push(window.setTimeout(() => setShowClearance(true), 2380));
  };

  const resetDemo = () => chooseScenario("failed");

  const copyFixBrief = async () => {
    const brief = report.bugs
      .map(
        (bug) =>
          `${bug.id}: ${localize(bug.title)}\n${copy.requirement}: ${
            bug.requirementId
          }\n${copy.fix}: ${localize(bug.fixHint)}`,
      )
      .join("\n\n");

    try {
      await navigator.clipboard.writeText(
        `${copy.copyBriefIntro}\n\n${brief}`,
      );
    } catch {
      // Clipboard access can be unavailable in preview iframes. The visual handoff
      // remains useful and the interaction still acknowledges the user's intent.
    }
    setBriefCopied(true);
  };

  const scanProgress = isScanning ? ((scanStep + 1) / 4) * 100 : report.summary.score;
  const scoreStyle = {
    "--score-angle": `${report.summary.score * 3.6}deg`,
  } as CSSProperties;
  const pathStyle = {
    "--route-progress": `${scanProgress}`,
  } as CSSProperties;

  return (
    <div className={`app-shell app-shell--${report.summary.status}`}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <Icon name="spark" size={17} />
          </span>
          <div>
            <strong>REPO RESCUE</strong>
            <span>{copy.brandSubtitle}</span>
          </div>
        </div>

        <div className="mission-meta">
          <span className="live-indicator">
            <i />
            {copy.evidenceLinkActive}
          </span>
          <span className="meta-divider" />
          <span>
            {copy.schema} <b>V{report.schemaVersion}</b>
          </span>
          <span className="meta-divider" />
          <span>
            {copy.judge} <b>{report.mission.model.toUpperCase()}</b>
          </span>
          {bridgeState && (
            <>
              <span className="meta-divider" />
              <span className={`bridge-state bridge-state--${bridgeState}`}>
                {bridgeState === "loaded" ? copy.liveReport : copy.fixtureFallback}
              </span>
            </>
          )}
        </div>

        <div className="topbar-actions">
          <div aria-label={copy.languageControl} className="language-switch" role="group">
            <button
              aria-pressed={language === "en"}
              className={language === "en" ? "is-active" : ""}
              onClick={() => setLanguage("en")}
              type="button"
            >
              EN
            </button>
            <button
              aria-pressed={language === "ja"}
              className={language === "ja" ? "is-active" : ""}
              onClick={() => setLanguage("ja")}
              type="button"
            >
              日本語
            </button>
          </div>
          <div aria-label={copy.demoScan} className="scenario-switch" role="group">
            <button
              className={scenario === "failed" && !isScanning ? "is-active" : ""}
              onClick={() => chooseScenario("failed")}
              type="button"
            >
              <span className="scenario-dot scenario-dot--failed" />
              {copy.firstScan}
            </button>
            <button
              className={scenario === "passed" && !isScanning ? "is-active" : ""}
              onClick={() => chooseScenario("passed")}
              type="button"
            >
              <span className="scenario-dot scenario-dot--passed" />
              {copy.fixedScan}
            </button>
          </div>
          <button
            className={`run-button ${scenario === "passed" ? "run-button--quiet" : ""}`}
            disabled={isScanning}
            onClick={scenario === "passed" ? resetDemo : runMission}
            type="button"
          >
            {isScanning ? (
              <>
                <span className="spinner" />
                {copy.scanning} {scanStep + 1}/4
              </>
            ) : scenario === "passed" ? (
              <>
                <Icon name="history" size={17} />
                {copy.resetDemo}
              </>
            ) : (
              <>
                <Icon name="rocket" size={17} />
                {copy.rerunMission}
              </>
            )}
          </button>
        </div>
      </header>

      <main>
        <section className="dashboard-grid">
          <aside className="panel objective-panel">
            <PanelHeader
              eyebrow={copy.mission}
              title={copy.objective}
              trailing={
                <span className={`status-label status-label--${report.summary.status}`}>
                  {statusLabels[language][report.summary.status]}
                </span>
              }
            />

            <div className="objective-copy">
              <div className="mission-id-row">
                <span>{report.mission.id.replaceAll("-", " / ")}</span>
                <span>{formatGeneratedAt(report.mission.generatedAt, language)}</span>
              </div>
              <h1>{localize(report.mission.title)}</h1>
              <p>{localize(report.mission.objective)}</p>
            </div>

            <div className="repo-route">
              <div className="repo-icon">
                <Icon name="branch" size={19} />
              </div>
              <div>
                <span>{report.mission.repository}</span>
                <strong>
                  {report.mission.baseRef}
                  <Icon name="arrow" size={13} />
                  {report.mission.headRef}
                </strong>
              </div>
            </div>

            <div className="section-label">
              <span>{copy.requirements}</span>
              <span>
                {report.summary.verifiedRequirements}/{report.summary.totalRequirements}{" "}
                {copy.verified}
              </span>
            </div>

            <div className="requirements-list">
              {report.requirements.map((requirement, index) => (
                <article
                  className={`requirement requirement--${requirement.status}`}
                  key={requirement.id}
                  style={{ "--item-delay": `${index * 55}ms` } as CSSProperties}
                >
                  <div className="requirement-topline">
                    <StatusGlyph language={language} status={requirement.status} />
                    <span className="requirement-id">{requirement.id}</span>
                    <span className="evidence-count">
                      {requirement.evidence.length}{" "}
                      {requirement.evidence.length === 1 ? copy.proof : copy.proofs}
                    </span>
                  </div>
                  <h3>{localize(requirement.text)}</h3>
                  <p>{localize(requirement.reason)}</p>
                  <div className="evidence-chips">
                    {requirement.evidence.map((evidence) => (
                      <span key={evidence.id}>
                        {localizedEvidenceLabels[evidence.type]}
                        <i>{evidence.id.replace("EV-", "")}</i>
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </aside>

          <section className="panel route-panel">
            <PanelHeader
              eyebrow={copy.liveRoute}
              title={copy.checkpointMap}
              trailing={
                <span className={`route-state route-state--${report.summary.status}`}>
                  <i />
                  {isScanning
                    ? copy.patchBotMoving
                    : report.summary.status === "passed"
                      ? copy.routeSecured
                      : copy.routeObstructed}
                </span>
              }
            />

            <div className="mission-map" style={pathStyle}>
              <div className="map-grid" />
              <div className="map-sweep" />
              <div className="map-coordinate map-coordinate--one">Y-07</div>
              <div className="map-coordinate map-coordinate--two">X-24</div>
              <svg
                aria-hidden="true"
                className="mission-route"
                preserveAspectRatio="none"
                viewBox="0 0 600 360"
              >
                <path
                  className="route-shadow"
                  d="M114 97 C215 32 385 32 486 97 C560 145 560 215 486 263 C385 328 215 328 114 263 C40 215 40 145 114 97"
                  pathLength="100"
                />
                <path
                  className={`route-progress route-progress--${report.summary.status}`}
                  d="M114 97 C215 32 385 32 486 97 C560 145 560 215 486 263 C385 328 215 328 114 263 C40 215 40 145 114 97"
                  pathLength="100"
                  strokeDasharray={`${Math.min(100, scanProgress)} 100`}
                />
                <path
                  className="route-signal"
                  d="M114 97 C215 32 385 32 486 97 C560 145 560 215 486 263 C385 328 215 328 114 263 C40 215 40 145 114 97"
                  pathLength="100"
                />
              </svg>

              <div className="map-center">
                <span>{copy.patchConfidence}</span>
                <strong>{isScanning ? Math.round(scanProgress) : report.summary.score}</strong>
                <small>/100</small>
                <div className="mini-bars" aria-hidden="true">
                  {Array.from({ length: 8 }, (_, index) => (
                    <i
                      className={
                        index < Math.ceil((isScanning ? scanProgress : report.summary.score) / 12.5)
                          ? "is-lit"
                          : ""
                      }
                      key={index}
                    />
                  ))}
                </div>
              </div>

              {report.checkpoints.map((checkpoint, index) => (
                <button
                  aria-pressed={activeCheckpoint.id === checkpoint.id}
                  className={`checkpoint checkpoint--${checkpoint.status} ${
                    activeCheckpoint.id === checkpoint.id ? "is-active" : ""
                  }`}
                  key={checkpoint.id}
                  onClick={() => setActiveCheckpointId(checkpoint.id)}
                  style={checkpointPositions[index]}
                  type="button"
                >
                  <span className="checkpoint-pulse" />
                  <span className="checkpoint-node">
                    <CheckpointIcon id={checkpoint.id} />
                    <StatusGlyph language={language} small status={checkpoint.status} />
                  </span>
                  <span className="checkpoint-copy">
                    <b>0{index + 1}</b>
                    <strong>{localize(checkpoint.label)}</strong>
                    <small>{statusLabels[language][checkpoint.status]}</small>
                  </span>
                </button>
              ))}

              <PatchBot
                checkpointIndex={scanStep}
                cleared={showClearance && missionCleared}
                language={language}
                scanning={isScanning}
              />

              {showClearance && missionCleared && (
                <MissionCleared
                  language={language}
                  total={report.summary.totalRequirements}
                  verified={report.summary.verifiedRequirements}
                />
              )}
            </div>

            <div className={`checkpoint-readout checkpoint-readout--${activeCheckpoint.status}`}>
              <div className="readout-index">
                <StatusGlyph language={language} status={activeCheckpoint.status} />
                <span>
                  {copy.checkpoint}{" "}
                  {String(report.checkpoints.indexOf(activeCheckpoint) + 1).padStart(2, "0")}
                </span>
              </div>
              <div className="readout-copy">
                <strong>{localize(activeCheckpoint.label)}</strong>
                <p>{localize(activeCheckpoint.summary)}</p>
              </div>
              <div className="readout-evidence">
                {activeEvidence.length > 0 ? (
                  activeEvidence.slice(0, 3).map((evidence) => (
                    <span key={evidence.id}>
                      {localizedEvidenceLabels[evidence.type]} · {evidence.id}
                    </span>
                  ))
                ) : (
                  <span>{copy.noLinkedEvidence}</span>
                )}
              </div>
            </div>
          </section>

          <aside className="panel findings-panel">
            <PanelHeader
              eyebrow={copy.fieldSignals}
              title={copy.bugsAndRisks}
              trailing={
                <span className={`finding-count ${report.bugs.length === 0 ? "is-clear" : ""}`}>
                  {report.bugs.length} {copy.active}
                </span>
              }
            />

            <div className="finding-stack">
              {report.bugs.length === 0 ? (
                <div className="all-clear-card">
                  <span className="all-clear-icon">
                    <Icon name="check" size={26} />
                  </span>
                  <div>
                    <span>{copy.bugSweepComplete}</span>
                    <strong>{copy.noUnresolvedRequirements}</strong>
                    <p>{copy.everyClaimAnchored}</p>
                  </div>
                  <div className="clear-scanline" />
                </div>
              ) : (
                report.bugs.map((bug, index) => (
                  <article
                    className="bug-card"
                    key={bug.id}
                    style={{ "--bug-delay": `${index * 90}ms` } as CSSProperties}
                  >
                    <div className="bug-card-top">
                      <span className="bug-id">
                        <Icon name="bug" size={17} />
                        {bug.id}
                      </span>
                      <SeverityBadge language={language} severity={bug.severity} />
                    </div>
                    <h3>{localize(bug.title)}</h3>
                    <p>{localize(bug.description)}</p>
                    <div className="bug-link">
                      <span>{bug.requirementId}</span>
                      <i />
                      <b>{copy.unverified}</b>
                    </div>
                    <div className="fix-hint">
                      <Icon name="spark" size={15} />
                      <span>{localize(bug.fixHint)}</span>
                    </div>
                  </article>
                ))
              )}

              <div className="risk-divider">
                <span>{copy.riskMonitor}</span>
                <i />
                <span>{report.risks.length}</span>
              </div>

              {report.risks.map((risk) => (
                <article className={`risk-card risk-card--${risk.severity}`} key={risk.id}>
                  <div className="risk-icon">
                    <Icon name="risk" size={18} />
                  </div>
                  <div className="risk-body">
                    <div>
                      <strong>{localize(risk.title)}</strong>
                      <SeverityBadge language={language} severity={risk.severity} />
                    </div>
                    <p>{localize(risk.description)}</p>
                    <span>
                      <b>{copy.mitigation}</b> {localize(risk.mitigation)}
                    </span>
                  </div>
                </article>
              ))}

              {report.bugs.length > 0 ? (
                <div className="codex-handoff">
                  <span className="handoff-kicker">
                    <Icon name="code" size={15} />
                    {copy.codexHandoff}
                  </span>
                  <strong>{copy.repairBriefReady}</strong>
                  <p>
                    {language === "ja"
                      ? `${report.bugs.length}${copy.sendFixesSuffix}`
                      : `Send ${report.bugs.length} evidence-bound fix${
                          report.bugs.length === 1 ? "" : "es"
                        } to your coding agent.`}
                  </p>
                  <button onClick={() => void copyFixBrief()} type="button">
                    {briefCopied ? (
                      <>
                        <Icon name="check" size={16} />
                        {copy.briefCopied}
                      </>
                    ) : (
                      <>
                        {copy.copyFixBrief}
                        <Icon name="arrow" size={16} />
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="codex-handoff codex-handoff--complete">
                  <span className="handoff-kicker">
                    <Icon name="shield" size={15} />
                    {copy.codexHandoff}
                  </span>
                  <strong>{copy.patchLaunchReady}</strong>
                  <p>{copy.noAdditionalChanges}</p>
                </div>
              )}
            </div>
          </aside>
        </section>

        <section className="evidence-dock">
          <div className="panel evidence-panel">
            <PanelHeader
              eyebrow={copy.deterministicInputs}
              title={copy.evidenceLog}
              trailing={
                <span className="log-total">
                  <i />
                  {report.evidenceLog.length} {copy.artifactsCollected}
                </span>
              }
            />
            <div className="log-table" role="table" aria-label={copy.collectedEvidence}>
              <div className="log-header" role="row">
                <span>{copy.signal}</span>
                <span>{copy.command}</span>
                <span>{copy.collectorResult}</span>
                <span>{copy.state}</span>
              </div>
              {report.evidenceLog.map((entry, index) => (
                <div
                  className={`log-row log-row--${entry.status}`}
                  key={entry.id}
                  role="row"
                  style={{ "--log-delay": `${index * 40}ms` } as CSSProperties}
                >
                  <span className="log-kind" role="cell">
                    <i>{String(index + 1).padStart(2, "0")}</i>
                    <b>{localizedEvidenceLabels[entry.kind]}</b>
                  </span>
                  <code role="cell">
                    <span>$</span> {entry.command}
                  </code>
                  <span className="log-summary" role="cell">
                    {localize(entry.summary)}
                  </span>
                  <span className="log-status" role="cell">
                    <StatusGlyph language={language} small status={entry.status} />
                    {statusLabels[language][entry.status]}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="panel score-panel">
            <PanelHeader
              eyebrow={copy.launchGate}
              title={copy.verificationScore}
              trailing={<Icon name="shield" size={21} />}
            />
            <div className="score-content">
              <div className={`score-ring score-ring--${report.summary.status}`} style={scoreStyle}>
                <div>
                  <strong>{report.summary.score}</strong>
                  <span>/100</span>
                </div>
              </div>
              <div className="score-copy">
                <span
                  className={`launch-verdict launch-verdict--${report.summary.status}`}
                >
                  <i />
                  {missionCleared ? copy.readyToLaunch : copy.holdForRepair}
                </span>
                <strong>
                  {language === "ja"
                    ? `${report.summary.totalRequirements}件中${report.summary.verifiedRequirements}件の要件を検証済み`
                    : `${report.summary.verifiedRequirements} of ${report.summary.totalRequirements} requirements verified`}
                </strong>
                <p>
                  {missionCleared
                    ? copy.everyRequirementVerified
                    : copy.unverifiedCannotLaunch}
                </p>
              </div>
            </div>
            <div className="rollback-strip">
              <span className="rollback-icon">
                <Icon name="history" size={17} />
              </span>
              <div>
                <span>{copy.rollback}</span>
                <strong>
                  {report.rollback.verified ? copy.verifiedState : copy.unverifiedState}
                </strong>
              </div>
              <code>{report.rollback.command}</code>
              <StatusGlyph language={language} small status={report.rollback.status} />
            </div>
          </div>
        </section>
      </main>

      <footer>
        <span>
          <i />
          {copy.deterministicCollector}
        </span>
        <Icon name="arrow" size={13} />
        <span>
          <i />
          {copy.schemaGate}
        </span>
        <Icon name="arrow" size={13} />
        <span>
          <i />
          {report.reportSource === "codex"
            ? copy.gptJudge
            : copy.fixtureJudge}
        </span>
        <b>
          {copy.reportSource} · {report.reportSource.toUpperCase()}
        </b>
      </footer>
    </div>
  );
}

export default App;
