import type {
  AutomationTriggerType,
  WebhookEventFilter,
  WebhookFieldRule,
  WebhookProvider,
} from "../types";

export const SCHEDULE_TEMPLATE_VARIABLES = [
  { token: "{{date}}", label: "Date (YYYY-MM-DD)" },
  { token: "{{time}}", label: "Time (HH:MM)" },
  { token: "{{project}}", label: "Project Name" },
  { token: "{{automation}}", label: "Automation Name" },
];

export const EVENT_TEMPLATE_VARIABLES = [
  { token: "{{event.type}}", label: "Detected event type" },
  { token: "{{event.action}}", label: "Event action (e.g. opened, labeled)" },
  { token: "{{event.title}}", label: "Issue / PR / event title" },
  { token: "{{event.url}}", label: "Event / PR / issue URL" },
  { token: "{{event.repo}}", label: "Repository name" },
  { token: "{{event.branch}}", label: "Target or pushed branch" },
  { token: "{{event.author}}", label: "Actor / author username" },
  { token: "{{event.number}}", label: "PR or issue number" },
  { token: "{{event.summary}}", label: "Body / description excerpt" },
];

export interface WebhookFilterPreset {
  id: string;
  label: string;
  provider: WebhookProvider;
  eventType: string;
  filter: WebhookEventFilter;
  samplePayload: string;
}

export const WEBHOOK_SAMPLE_PAYLOADS: Record<WebhookProvider, { eventType: string; payload: string }> = {
  github: {
    eventType: "pull_request",
    payload: JSON.stringify(
      {
        action: "opened",
        number: 42,
        pull_request: {
          title: "Fix race condition in queue worker",
          html_url: "https://github.com/acme/helix/pull/42",
          body: "Adds mutex around claim step and regression test.",
          base: { ref: "main" },
          head: { ref: "fix/queue-race" },
          labels: [{ name: "bug" }, { name: "auto-review" }],
          user: { login: "octocat" },
        },
        repository: { full_name: "acme/helix" },
        sender: { login: "octocat" },
      },
      null,
      2,
    ),
  },
  gitlab: {
    eventType: "merge_request",
    payload: JSON.stringify(
      {
        object_kind: "merge_request",
        user: { username: "devuser" },
        project: { path_with_namespace: "acme/helix" },
        object_attributes: {
          iid: 17,
          action: "open",
          title: "Upgrade dependency lockfile",
          url: "https://gitlab.com/acme/helix/-/merge_requests/17",
          description: "Routine security bump.",
          target_branch: "main",
          source_branch: "chore/deps",
        },
        labels: [{ title: "security" }],
      },
      null,
      2,
    ),
  },
  azure_devops: {
    eventType: "git.pullrequest.created",
    payload: JSON.stringify(
      {
        eventType: "git.pullrequest.created",
        resource: {
          pullRequestId: 108,
          title: "Add telemetry span for webhook dispatch",
          description: "Tracks webhook latency.",
          targetRefName: "refs/heads/main",
          sourceRefName: "refs/heads/feat/telemetry",
          createdBy: { uniqueName: "alex@contoso.com", displayName: "Alex" },
          repository: { name: "helix" },
          url: "https://dev.azure.com/contoso/helix/_git/helix/pullrequest/108",
        },
      },
      null,
      2,
    ),
  },
  generic: {
    eventType: "alert",
    payload: JSON.stringify(
      {
        event: "alert",
        action: "triggered",
        severity: "critical",
        title: "High error rate on /api/checkout",
        summary: "5xx rate exceeded 5% for 3 minutes.",
        branch: "main",
        url: "https://monitoring.example.com/alerts/981",
        labels: ["production", "p1"],
      },
      null,
      2,
    ),
  },
};

export const WEBHOOK_FILTER_PRESETS: WebhookFilterPreset[] = [
  {
    id: "github_pr_opened",
    label: "GitHub: PR Opened",
    provider: "github",
    eventType: "pull_request",
    filter: {
      eventTypes: ["pull_request"],
      actions: ["opened", "reopened"],
      branches: ["main"],
      labels: [],
      rules: [],
    },
    samplePayload: WEBHOOK_SAMPLE_PAYLOADS.github.payload,
  },
  {
    id: "github_issue_labeled",
    label: "GitHub: Issue Labeled",
    provider: "github",
    eventType: "issues",
    filter: {
      eventTypes: ["issues"],
      actions: ["labeled"],
      branches: [],
      labels: ["bug"],
      rules: [],
    },
    samplePayload: JSON.stringify(
      {
        action: "labeled",
        issue: {
          number: 91,
          title: "Webhook retry button disabled on Safari",
          html_url: "https://github.com/acme/helix/issues/91",
          body: "Steps to reproduce...",
          labels: [{ name: "bug" }, { name: "ui" }],
          user: { login: "reporter" },
        },
        repository: { full_name: "acme/helix" },
        sender: { login: "triager" },
      },
      null,
      2,
    ),
  },
  {
    id: "github_push_main",
    label: "GitHub: Push to Main",
    provider: "github",
    eventType: "push",
    filter: {
      eventTypes: ["push"],
      actions: [],
      branches: ["main"],
      labels: [],
      rules: [],
    },
    samplePayload: JSON.stringify(
      {
        ref: "refs/heads/main",
        repository: { full_name: "acme/helix" },
        pusher: { name: "octocat" },
        head_commit: {
          message: "feat: add webhook automation engine",
          url: "https://github.com/acme/helix/commit/abc123",
        },
      },
      null,
      2,
    ),
  },
  {
    id: "gitlab_mr_opened",
    label: "GitLab: MR Opened",
    provider: "gitlab",
    eventType: "merge_request",
    filter: {
      eventTypes: ["merge_request"],
      actions: ["open"],
      branches: ["main"],
      labels: [],
      rules: [],
    },
    samplePayload: WEBHOOK_SAMPLE_PAYLOADS.gitlab.payload,
  },
  {
    id: "ado_pr_created",
    label: "Azure DevOps: PR Created",
    provider: "azure_devops",
    eventType: "git.pullrequest.created",
    filter: {
      eventTypes: ["git.pullrequest.created"],
      actions: [],
      branches: ["main"],
      labels: [],
      rules: [],
    },
    samplePayload: WEBHOOK_SAMPLE_PAYLOADS.azure_devops.payload,
  },
  {
    id: "generic_critical_alert",
    label: "Generic: Critical Alert",
    provider: "generic",
    eventType: "alert",
    filter: {
      eventTypes: ["alert"],
      actions: ["triggered"],
      branches: [],
      labels: [],
      rules: [{ path: "severity", operator: "equals", value: "critical" }],
    },
    samplePayload: WEBHOOK_SAMPLE_PAYLOADS.generic.payload,
  },
];

export const RULE_OPERATOR_OPTIONS = [
  { value: "equals", name: "Equals" },
  { value: "not_equals", name: "Not equals" },
  { value: "contains", name: "Contains" },
  { value: "starts_with", name: "Starts with" },
  { value: "exists", name: "Exists" },
  { value: "in", name: "In list (comma-sep)" },
];

export const WEBHOOK_PROVIDER_OPTIONS: Array<{
  value: WebhookProvider;
  name: string;
  description: string;
}> = [
  {
    value: "generic",
    name: "Generic Webhook",
    description: "Custom JSON payloads signed with X-Helix-Signature-256",
  },
  {
    value: "github",
    name: "GitHub",
    description: "GitHub webhooks signed with X-Hub-Signature-256",
  },
  {
    value: "gitlab",
    name: "GitLab",
    description: "GitLab webhooks verified via X-Gitlab-Token",
  },
  {
    value: "azure_devops",
    name: "Azure DevOps",
    description: "Azure DevOps service hooks signed with X-Helix-Signature-256",
  },
];

export function normalizeTriggerType(
  raw?: string | null,
): AutomationTriggerType {
  if (raw === "webhook" || raw === "source_control_event") {
    return raw;
  }
  return "schedule";
}

export function normalizeWebhookProvider(raw?: string | null): WebhookProvider {
  if (raw === "github" || raw === "gitlab" || raw === "azure_devops") {
    return raw;
  }
  return "generic";
}

export function isWebhookTrigger(triggerType?: string | null): boolean {
  return triggerType === "webhook" || triggerType === "source_control_event";
}

export function formatProviderLabel(provider?: string | null): string {
  switch (provider) {
    case "github":
      return "GitHub";
    case "gitlab":
      return "GitLab";
    case "azure_devops":
      return "Azure DevOps";
    default:
      return "Generic";
  }
}

export function formatTriggerLabel(triggerType?: string | null): string {
  switch (triggerType) {
    case "webhook":
      return "Webhook";
    case "source_control_event":
      return "Source Control";
    default:
      return "Schedule";
  }
}

export function signatureHeaderHint(provider?: string | null): string {
  switch (provider) {
    case "github":
      return "Verify with X-Hub-Signature-256 (sha256=<hmac-hex>)";
    case "gitlab":
      return "Verify with X-Gitlab-Token (<secret>)";
    case "azure_devops":
      return "Verify with X-Helix-Signature-256 (sha256=<hmac-hex>)";
    default:
      return "Verify with X-Helix-Signature-256 or X-Hub-Signature-256 (sha256=<hmac-hex>)";
  }
}

export function parseCsvList(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function formatCsvList(items?: string[] | null): string {
  return Array.isArray(items) ? items.join(", ") : "";
}

export function parseWebhookEventFilter(raw?: string | null): WebhookEventFilter {
  if (!raw || !raw.trim()) {
    return { eventTypes: [], actions: [], branches: [], labels: [], rules: [] };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<WebhookEventFilter>;
    return {
      eventTypes: Array.isArray(parsed.eventTypes) ? parsed.eventTypes : [],
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      branches: Array.isArray(parsed.branches) ? parsed.branches : [],
      labels: Array.isArray(parsed.labels) ? parsed.labels : [],
      rules: Array.isArray(parsed.rules)
        ? parsed.rules.map((r) => ({
            path: typeof r.path === "string" ? r.path : "",
            operator: typeof r.operator === "string" ? r.operator : "equals",
            value: r.value ?? "",
          }))
        : [],
    };
  } catch {
    return { eventTypes: [], actions: [], branches: [], labels: [], rules: [] };
  }
}

export function serializeWebhookEventFilter(
  eventTypesCsv: string,
  actionsCsv: string,
  branchesCsv: string,
  labelsCsv: string,
  rules: WebhookFieldRule[],
): string {
  const filter: WebhookEventFilter = {
    eventTypes: parseCsvList(eventTypesCsv),
    actions: parseCsvList(actionsCsv),
    branches: parseCsvList(branchesCsv),
    labels: parseCsvList(labelsCsv),
    rules: rules
      .filter((r) => r.path.trim().length > 0)
      .map((r) => ({
        path: r.path.trim(),
        operator: r.operator || "equals",
        value:
          r.operator === "exists"
            ? undefined
            : (r.value ?? "").trim() || undefined,
      })),
  };
  return JSON.stringify(filter);
}

export function buildWebhookEndpointUrl(
  triggerId: string,
  baseUrl?: string | null,
): string {
  const path = `/api/webhooks/${encodeURIComponent(triggerId)}`;
  const normalizedBase = baseUrl?.trim().replace(/\/+$/, "");
  if (normalizedBase) {
    return `${normalizedBase}${path}`;
  }
  return path;
}

export function deliveryStatusBadgeClass(status?: string | null): string {
  switch (status) {
    case "accepted":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-500";
    case "skipped_project_paused":
    case "skipped_disabled":
      return "border-amber-500/40 bg-amber-500/10 text-amber-500";
    case "filtered":
    case "duplicate":
      return "border-muted-foreground/30 bg-muted text-muted-foreground";
    case "rejected_signature":
    case "rejected_rate_limited":
    case "rejected_payload":
    case "failed":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    default:
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

export function formatDeliveryStatusLabel(status?: string | null): string {
  switch (status) {
    case "accepted":
      return "Accepted";
    case "filtered":
      return "Filtered";
    case "duplicate":
      return "Duplicate";
    case "skipped_disabled":
      return "Skipped (Disabled)";
    case "skipped_project_paused":
      return "Skipped (Project Paused)";
    case "rejected_signature":
      return "Rejected (Signature)";
    case "rejected_rate_limited":
      return "Rate Limited";
    case "rejected_payload":
      return "Invalid Payload";
    case "failed":
      return "Failed";
    default:
      return status || "Unknown";
  }
}
