/** Only allow-listed explanations leave Petal; runner payloads can contain credentials. */
export interface MobileBuildFailure {
  code: string;
  message: string;
  stage: "repository" | "build" | "delivery" | "runner";
  failedStep: string | null;
  retryable: boolean;
  responsibility: "petal" | "configuration";
}

export interface RunnerBuildDetails {
  status?: string;
  message?: string | null;
  createdAt?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  buildActions?: Array<{ name?: string; status?: string }>;
  artefacts?: Array<{ url?: string; name?: string }>;
}

const SAFE_STEPS = new Set([
  "Fetch Petal project", "Install JS dependencies", "Build web bundle",
  "Add Capacitor shell", "Native scroll polish", "Apply app settings",
  "Build Android APK", "Build Android AAB", "Build iOS", "Set app icon",
  "Install Dev54 native runtime", "Extract Android signing evidence", "Set up Apple signing", "Build signed iPhone app", "Build native artifact (unsigned)", "Build signed artifact",
]);

export function mobileBuildFailure(build: RunnerBuildDetails): MobileBuildFailure | null {
  if (!["failed", "canceled", "cancelled", "skipped", "timeout"].includes(build.status ?? "")) return null;
  const message = build.message ?? "";
  if (/cannot access the repository|authentication failed.*github|failed to fetch tags and branches/i.test(message)) {
    return { code: "repository_unavailable", message: "Petal's build runner could not access its source repository. Petal must correct the runner connection before retrying.", stage: "repository", failedStep: null, retryable: false, responsibility: "petal" };
  }
  if (build.status === "timeout") {
    return { code: "build_timeout", message: "The build exceeded the runner time limit.", stage: "build", failedStep: null, retryable: true, responsibility: "petal" };
  }
  if (["canceled", "cancelled", "skipped"].includes(build.status ?? "")) {
    return { code: "build_canceled", message: "The build was canceled or skipped before delivery.", stage: "build", failedStep: null, retryable: false, responsibility: "petal" };
  }
  const action = build.buildActions?.find((a) => a.status === "failed");
  const failedStep = action?.name && SAFE_STEPS.has(action.name) ? action.name : null;
  if (/signing|provisioning profile|certificate|app store connect/i.test(message)) {
    return { code: "signing_failed", message: "The signing or store submission configuration was rejected. Check the app's connected signing credentials and store setup.", stage: "delivery", failedStep, retryable: false, responsibility: "configuration" };
  }
  return { code: "build_failed", message: failedStep ? `The build failed during ${failedStep}. Petal can investigate using the build ID.` : "The runner reported a failed build. Petal can investigate using the build ID.", stage: "build", failedStep, retryable: false, responsibility: "petal" };
}

export const runnerUnavailable: MobileBuildFailure = {
  code: "builder_unavailable", message: "Petal could not contact the build runner. Retry this request later.",
  stage: "runner", failedStep: null, retryable: true, responsibility: "petal",
};