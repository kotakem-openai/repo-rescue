import type {
  EvidenceType,
  Severity,
  VerificationStatus,
} from "./types";

export type Language = "en" | "ja";

export const uiCopy = {
  en: {
    documentTitle: "Repo Rescue — Mission Control",
    brandSubtitle: "AI PATCH VERIFICATION",
    evidenceLinkActive: "EVIDENCE LINK ACTIVE",
    schema: "SCHEMA",
    judge: "JUDGE",
    liveReport: "LIVE REPORT",
    fixtureFallback: "FIXTURE FALLBACK",
    languageControl: "Language",
    demoScan: "Demo scan",
    firstScan: "First scan",
    fixedScan: "Fixed scan",
    scanning: "Scanning",
    resetDemo: "Reset demo",
    rerunMission: "Rerun mission",
    mission: "Mission 01",
    objective: "Objective",
    requirements: "Requirements",
    verified: "verified",
    proof: "proof",
    proofs: "proofs",
    liveRoute: "Live route",
    checkpointMap: "Checkpoint map",
    patchBotMoving: "Patch Bot moving",
    routeSecured: "Route secured",
    routeObstructed: "Route obstructed",
    patchConfidence: "PATCH CONFIDENCE",
    checkpoint: "CHECKPOINT",
    noLinkedEvidence: "No linked evidence",
    fieldSignals: "Field signals",
    bugsAndRisks: "Bugs & risks",
    active: "active",
    bugSweepComplete: "Bug sweep complete",
    noUnresolvedRequirements: "No unresolved requirements",
    everyClaimAnchored: "Every claim is anchored to code or test evidence.",
    unverified: "UNVERIFIED",
    riskMonitor: "Risk monitor",
    mitigation: "MITIGATION",
    codexHandoff: "CODEX HANDOFF",
    repairBriefReady: "Repair brief is ready",
    sendFixesPrefix: "Send",
    sendFixesSuffix: "evidence-bound fixes to your coding agent.",
    briefCopied: "Brief copied",
    copyFixBrief: "Copy fix brief",
    patchLaunchReady: "Patch is launch-ready",
    noAdditionalChanges: "No additional code changes requested by this mission.",
    deterministicInputs: "Deterministic inputs",
    evidenceLog: "Evidence log",
    artifactsCollected: "artifacts collected",
    collectedEvidence: "Collected evidence",
    signal: "Signal",
    command: "Command",
    collectorResult: "Collector result",
    state: "State",
    launchGate: "Launch gate",
    verificationScore: "Verification score",
    readyToLaunch: "READY TO LAUNCH",
    holdForRepair: "HOLD FOR REPAIR",
    of: "of",
    requirementsVerified: "requirements verified",
    everyRequirementVerified:
      "Every requirement has concrete implementation or test evidence.",
    unverifiedCannotLaunch: "Unverified claims cannot clear the launch gate.",
    rollback: "Rollback",
    verifiedState: "Verified",
    unverifiedState: "Unverified",
    deterministicCollector: "Deterministic collector",
    schemaGate: "JSON Schema gate",
    gptJudge: "GPT-5.6 evidence judge",
    fixtureJudge: "Deterministic fixture judge",
    reportSource: "REPORT SOURCE",
    patchBot: "PATCH BOT",
    patchBotAtCheckpoint: "Patch Bot at checkpoint",
    missionCleared: "MISSION CLEARED",
    requirementsVerifiedCount: "requirements verified",
    copyBriefIntro: "Fix the Repo Rescue findings using the collected evidence only.",
    requirement: "Requirement",
    fix: "Fix",
  },
  ja: {
    documentTitle: "Repo Rescue — ミッション管制",
    brandSubtitle: "AIコード検証",
    evidenceLinkActive: "証拠リンク有効",
    schema: "スキーマ",
    judge: "判定",
    liveReport: "ライブレポート",
    fixtureFallback: "FIXTUREへフォールバック",
    languageControl: "言語",
    demoScan: "デモスキャン",
    firstScan: "初回スキャン",
    fixedScan: "修正版スキャン",
    scanning: "スキャン中",
    resetDemo: "デモをリセット",
    rerunMission: "ミッション再実行",
    mission: "ミッション 01",
    objective: "目的",
    requirements: "要件",
    verified: "件検証済み",
    proof: "件の証拠",
    proofs: "件の証拠",
    liveRoute: "ライブ経路",
    checkpointMap: "チェックポイントマップ",
    patchBotMoving: "パッチボット移動中",
    routeSecured: "経路確保",
    routeObstructed: "経路に問題あり",
    patchConfidence: "パッチ信頼度",
    checkpoint: "チェックポイント",
    noLinkedEvidence: "関連する証拠なし",
    fieldSignals: "検出シグナル",
    bugsAndRisks: "バグとリスク",
    active: "件対応中",
    bugSweepComplete: "バグ検査完了",
    noUnresolvedRequirements: "未解決の要件はありません",
    everyClaimAnchored: "すべての主張がコードまたはテストの証拠に紐づいています。",
    unverified: "未検証",
    riskMonitor: "リスク監視",
    mitigation: "対策",
    codexHandoff: "CODEX 引き継ぎ",
    repairBriefReady: "修正指示の準備完了",
    sendFixesPrefix: "",
    sendFixesSuffix: "件の証拠付き修正をコーディングエージェントへ送れます。",
    briefCopied: "修正指示をコピーしました",
    copyFixBrief: "修正指示をコピー",
    patchLaunchReady: "パッチはリリース可能です",
    noAdditionalChanges: "このミッションで追加のコード変更は必要ありません。",
    deterministicInputs: "決定的入力",
    evidenceLog: "証拠ログ",
    artifactsCollected: "件の証拠を収集",
    collectedEvidence: "収集した証拠",
    signal: "種別",
    command: "コマンド",
    collectorResult: "収集結果",
    state: "状態",
    launchGate: "リリース判定",
    verificationScore: "検証スコア",
    readyToLaunch: "リリース可能",
    holdForRepair: "修正が必要",
    of: "/",
    requirementsVerified: "件の要件を検証済み",
    everyRequirementVerified:
      "すべての要件に具体的な実装またはテストの証拠があります。",
    unverifiedCannotLaunch: "未検証の主張があるためリリース判定を通過できません。",
    rollback: "ロールバック",
    verifiedState: "検証済み",
    unverifiedState: "未検証",
    deterministicCollector: "決定的コレクター",
    schemaGate: "JSON Schema検証",
    gptJudge: "GPT-5.6 証拠判定",
    fixtureJudge: "決定的fixture判定",
    reportSource: "レポートソース",
    patchBot: "パッチボット",
    patchBotAtCheckpoint: "チェックポイントにいるパッチボット",
    missionCleared: "ミッション完了",
    requirementsVerifiedCount: "件の要件を検証済み",
    copyBriefIntro: "収集した証拠だけを使ってRepo Rescueの検出事項を修正してください。",
    requirement: "要件",
    fix: "修正",
  },
} as const;

export const statusLabels: Record<
  Language,
  Record<VerificationStatus, string>
> = {
  en: { passed: "passed", warning: "warning", failed: "failed" },
  ja: { passed: "合格", warning: "警告", failed: "失敗" },
};

export const severityLabels: Record<Language, Record<Severity, string>> = {
  en: {
    critical: "critical",
    high: "high",
    medium: "medium",
    low: "low",
  },
  ja: {
    critical: "重大",
    high: "高",
    medium: "中",
    low: "低",
  },
};

export const evidenceLabels: Record<
  Language,
  Record<EvidenceType, string>
> = {
  en: {
    code: "Code",
    test: "Test",
    lint: "Lint",
    diff: "Diff",
    dependency: "Deps",
    rollback: "Revert",
  },
  ja: {
    code: "コード",
    test: "テスト",
    lint: "Lint",
    diff: "差分",
    dependency: "依存関係",
    rollback: "復元",
  },
};

const japaneseReportText: Record<string, string> = {
  "Operation: Midnight Memory": "作戦：ミッドナイト・メモリー",
  "Add dark mode, persist the selected theme across reloads, and prove the reload behavior with an automated test.":
    "ダークモードを追加し、選択したテーマを再読み込み後も保持して、自動テストで復元動作を証明します。",
  "Users can switch between light and dark mode.":
    "ユーザーはライトモードとダークモードを切り替えられる。",
  "The toggle updates the theme state and applies the dark class to the document.":
    "トグルはテーマ状態を更新し、documentにdarkクラスを適用しています。",
  "The toggle updates theme state and applies the selected appearance.":
    "トグルはテーマ状態を更新し、選択した外観を適用しています。",
  "The selected theme persists after a browser reload.":
    "選択したテーマがブラウザの再読み込み後も保持される。",
  "No storage read or write appears in the implementation diff.":
    "実装差分にストレージの読み書きがありません。",
  "The implementation reads the saved value on initialization and writes every update.":
    "初期化時に保存値を読み込み、更新のたびに書き込んでいます。",
  "A reload test proves the saved preference is restored.":
    "再読み込みテストで保存済み設定の復元を証明する。",
  "The test suite only verifies the in-session toggle.":
    "テストは同一セッション内の切り替えだけを検証しています。",
  "The suite remounts with a stored preference and asserts dark mode is restored.":
    "保存済み設定を使って再マウントし、ダークモードの復元を検証しています。",
  "The change has a deterministic rollback path.":
    "変更に決定的なロールバック手順がある。",
  "The feature commit can be reverted without data migration or dependency changes.":
    "データ移行や依存関係の変更なしで機能コミットをrevertできます。",
  "The corrected feature remains isolated and safely revertible.":
    "修正版の変更は分離されており、安全にrevertできます。",
  Intent: "意図",
  Tests: "テスト",
  Risk: "リスク",
  Rollback: "ロールバック",
  "Toggle delivered; persistence intent is only partially implemented.":
    "切り替え機能はありますが、永続化の意図は一部しか実装されていません。",
  "No evidence covers behavior after reload.":
    "再読み込み後の動作を裏付ける証拠がありません。",
  "A reload silently resets the user preference.":
    "再読み込みによりユーザー設定が通知なくリセットされます。",
  "Clean one-command revert is available.":
    "1コマンドで安全にrevertできます。",
  "Every requested behavior maps to code or test evidence.":
    "要求されたすべての動作がコードまたはテストの証拠に対応しています。",
  "Toggle and reload restoration both pass.":
    "切り替えと再読み込み後の復元がどちらも合格しています。",
  "Storage access has a safe default and regression coverage.":
    "ストレージアクセスには安全な既定値と回帰テストがあります。",
  "Theme forgets its mission": "テーマ設定が維持されない",
  "Dark mode works until the page reloads, then resets to light.":
    "ダークモードは再読み込みまでしか維持されず、その後ライトへ戻ります。",
  "Initialize from localStorage and persist changes after each toggle.":
    "localStorageから初期化し、切り替えのたびに変更を保存してください。",
  "Reload route unguarded": "再読み込み経路が未検証",
  "The passing test never remounts the app, so the persistence gap stays invisible.":
    "合格中のテストはアプリを再マウントしないため、永続化の欠落を検出できません。",
  "Add a remount test seeded with a stored dark-mode preference.":
    "保存済みダークモード設定を使う再マウントテストを追加してください。",
  "Preference regression": "設定保持の回帰",
  "A later refactor could keep the toggle green while persistence remains broken.":
    "後のリファクタで切り替えは合格のまま、永続化だけ壊れる可能性があります。",
  "Make reload restoration a named, required test.":
    "再読み込み後の復元を必須の名前付きテストにしてください。",
  "Storage may be unavailable": "ストレージが利用できない可能性",
  "Privacy modes can deny localStorage access in some browser contexts.":
    "一部のブラウザ環境ではプライバシーモードがlocalStorageへのアクセスを拒否することがあります。",
  "The guarded read falls back to light mode without blocking render.":
    "保護された読み込みは描画を妨げずライトモードへフォールバックします。",
  "3 files changed; persistence API not found.":
    "3ファイルを変更。永続化APIは見つかりませんでした。",
  "4 files changed; persistence read, write, and test found.":
    "4ファイルを変更。永続化の読み込み・書き込み・テストを確認しました。",
  "No dependency changes detected.": "依存関係の変更はありません。",
  "1 test passed; reload requirement has zero matching evidence.":
    "1件のテストが合格。再読み込み要件に一致する証拠は0件です。",
  "2 tests passed, including reload restoration.":
    "再読み込み後の復元を含む2件のテストが合格しました。",
  "Lint completed with zero errors.": "Lintはエラー0件で完了しました。",
  "Rollback target and clean working-tree precondition verified.":
    "ロールバック対象とクリーンな作業ツリーの前提条件を検証しました。",
};

export function localizeReportText(value: string, language: Language) {
  return language === "ja" ? japaneseReportText[value] ?? value : value;
}
