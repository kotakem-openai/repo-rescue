export type VerificationStatus = "passed" | "warning" | "failed";

export type EvidenceType =
  | "code"
  | "test"
  | "lint"
  | "diff"
  | "dependency"
  | "rollback";

export type Severity = "critical" | "high" | "medium" | "low";

export interface Evidence {
  id: string;
  type: EvidenceType;
  source: string;
  detail: string;
  location?: string;
}

export interface Requirement {
  id: string;
  text: string;
  status: VerificationStatus;
  reason: string;
  evidence: Evidence[];
}

export interface Checkpoint {
  id: string;
  label: string;
  status: VerificationStatus;
  summary: string;
  evidenceIds: string[];
}

export interface Bug {
  id: string;
  title: string;
  severity: Severity;
  description: string;
  requirementId: string;
  fixHint: string;
}

export interface Risk {
  id: string;
  title: string;
  severity: Severity;
  description: string;
  mitigation: string;
}

export interface EvidenceLogEntry {
  id: string;
  kind: EvidenceType;
  command: string;
  status: VerificationStatus;
  summary: string;
  artifact?: string;
}

export interface RescueReport {
  schemaVersion: string;
  reportSource: "fixture" | "collector" | "codex";
  mission: {
    id: string;
    title: string;
    objective: string;
    repository: string;
    baseRef: string;
    headRef: string;
    generatedAt: string;
    model: string;
  };
  summary: {
    status: VerificationStatus;
    score: number;
    verifiedRequirements: number;
    totalRequirements: number;
  };
  requirements: Requirement[];
  checkpoints: Checkpoint[];
  bugs: Bug[];
  risks: Risk[];
  evidenceLog: EvidenceLogEntry[];
  rollback: {
    status: VerificationStatus;
    strategy: string;
    command: string;
    verified: boolean;
    notes: string;
  };
}
