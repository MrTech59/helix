const ROLE_ACRONYMS: Record<string, string> = {
  qa: "QA",
  ui: "UI",
  ux: "UX",
  api: "API",
  mcp: "MCP",
  ci: "CI",
  cd: "CD",
  sql: "SQL",
};

/**
 * Format a raw role key ("qa", "security_reviewer") into a display label
 * ("QA", "Security Reviewer"), uppercasing known acronyms.
 */
export function formatRoleLabel(roleKey: string): string {
  const key = (roleKey ?? "").trim();
  if (!key) return "";
  return key
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      return (
        ROLE_ACRONYMS[lower] ?? word.charAt(0).toUpperCase() + word.slice(1)
      );
    })
    .join(" ");
}

/**
 * Resolve the display label for a role key, preferring the role's configured
 * `label` from a teamwork run's `config_json` when available.
 */
export function resolveRoleLabel(
  roleKey: string,
  configJson?: string | null,
): string {
  if (configJson) {
    try {
      const cfg = JSON.parse(configJson) as {
        roles?: Array<{ role?: string; label?: string }>;
      };
      const match = cfg.roles?.find((r) => r.role === roleKey);
      const label = match?.label?.trim();
      if (label) return label;
    } catch {
      // fall through to formatting
    }
  }
  return formatRoleLabel(roleKey);
}