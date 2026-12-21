import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  GitPullRequest,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  XCircle,
} from "lucide-react";
import type {
  CrossProjectPullRequestError,
  CrossProjectPullRequestItem,
  Project,
  PullRequestSummary,
  SourceControlProviderKind,
} from "../../types";
import { listAllPullRequests } from "../../api";
import { formatRelativeTime, projectMonogram } from "../ProjectSidebar";
import SearchableConfigSelect from "../SearchableConfigSelect";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils";
import PullRequestDetailView, {
  prStateBadgeClass,
  providerDisplayLabel,
} from "./PullRequestDetailView";

export interface OpenPullRequestTabTarget {
  projectId: string;
  projectName: string;
  repoPath?: string;
  pr: PullRequestSummary;
}

interface AllPullRequestsViewProps {
  projects: Project[];
  onOpenPullRequestTab: (target: OpenPullRequestTabTarget) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenSettings?: () => void;
  onSessionCreated?: (sessionId: string) => void;
}

type GroupMode = "recent" | "project" | "provider";

function prItemKey(item: CrossProjectPullRequestItem): string {
  return `${item.projectId}:${item.pr.number}`;
}

export default function AllPullRequestsView({
  projects,
  onOpenPullRequestTab,
  onOpenProject,
  onOpenSettings,
  onSessionCreated,
}: AllPullRequestsViewProps) {
  const [items, setItems] = useState<CrossProjectPullRequestItem[]>([]);
  const [errors, setErrors] = useState<CrossProjectPullRequestError[]>([]);
  const [configuredCount, setConfiguredCount] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const [stateFilter, setStateFilter] = useState<"open" | "merged" | "closed" | "all">("open");
  const [involvement, setInvolvement] = useState<"all" | "authored" | "review_requested">("all");
  const [providerFilter, setProviderFilter] = useState<"all" | SourceControlProviderKind>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [groupMode, setGroupMode] = useState<GroupMode>("recent");
  const [search, setSearch] = useState("");

  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setFatalError(null);
    try {
      const page = await listAllPullRequests({
        state: stateFilter,
        involvement,
        provider: providerFilter === "all" ? undefined : providerFilter,
        projectIds: projectFilter === "all" ? undefined : [projectFilter],
        limitPerProject: 30,
      });
      setItems(page.items);
      setErrors(page.errors);
      setConfiguredCount(page.configuredProjectCount);
    } catch (err) {
      setFatalError(String(err));
    } finally {
      setLoading(false);
    }
  }, [stateFilter, involvement, providerFilter, projectFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const pr = item.pr;
      return (
        pr.title.toLowerCase().includes(q) ||
        `#${pr.number}`.includes(q) ||
        String(pr.number) === q ||
        pr.headBranch.toLowerCase().includes(q) ||
        pr.baseBranch.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q) ||
        item.repoPath.toLowerCase().includes(q) ||
        (pr.author?.displayName?.toLowerCase().includes(q) ?? false) ||
        (pr.author?.login.toLowerCase().includes(q) ?? false) ||
        pr.labels.some((l) => l.name.toLowerCase().includes(q))
      );
    });
  }, [items, search]);

  const groupedSections = useMemo(() => {
    if (groupMode === "recent") {
      return [{ key: "all", label: null as string | null, items: filteredItems }];
    }
    const map = new Map<string, { key: string; label: string; items: CrossProjectPullRequestItem[] }>();
    for (const item of filteredItems) {
      const key =
        groupMode === "project" ? item.projectId : String(item.pr.provider);
      const label =
        groupMode === "project"
          ? item.projectName
          : providerDisplayLabel(item.pr.provider);
      let group = map.get(key);
      if (!group) {
        group = { key, label, items: [] };
        map.set(key, group);
      }
      group.items.push(item);
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [filteredItems, groupMode]);

  const selectedItem = useMemo(
    () => (selectedKey ? items.find((i) => prItemKey(i) === selectedKey) ?? null : null),
    [items, selectedKey],
  );

  const projectChoices = useMemo(
    () => [
      { value: "all", name: "All projects" },
      ...projects.map((p) => ({ value: p.id, name: p.name })),
    ],
    [projects],
  );

  return (
    <div className="h-full flex min-h-0 overflow-hidden bg-background">
      {/* Left column: combined PR list */}
      <div
        className={cn(
          "flex flex-col min-h-0 min-w-0",
          selectedItem
            ? "hidden lg:flex lg:w-[420px] xl:w-[480px] shrink-0 border-r border-border"
            : "flex-1",
        )}
      >
        <div className="px-4 py-3 border-b border-border/80 space-y-3 shrink-0 bg-card/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <GitPullRequest className="h-4 w-4 text-primary shrink-0" />
              <h1 className="text-sm font-semibold text-foreground truncate">
                Pull Requests
              </h1>
              <Badge variant="secondary" className="text-[10px] tabular-nums">
                {filteredItems.length}
              </Badge>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAll()}
                disabled={loading}
                aria-label="Refresh all pull requests"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </Button>
              {onOpenSettings && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onOpenSettings}
                  aria-label="Source Control Settings"
                  title="Source Control Settings"
                >
                  <Settings className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
              <Input
                placeholder="Search title, #number, branch, project…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="w-24">
              <SearchableConfigSelect
                ariaLabel="Combined PR state filter"
                optionName="State"
                value={stateFilter}
                onChange={(val) =>
                  setStateFilter(val as "open" | "merged" | "closed" | "all")
                }
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "open", name: "Open" },
                  { value: "merged", name: "Merged" },
                  { value: "closed", name: "Closed" },
                  { value: "all", name: "All" },
                ]}
              />
            </div>
            <div className="w-36">
              <SearchableConfigSelect
                ariaLabel="Combined PR involvement filter"
                optionName="Involvement"
                value={involvement}
                onChange={(val) =>
                  setInvolvement(val as "all" | "authored" | "review_requested")
                }
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "all", name: "Everyone" },
                  { value: "authored", name: "Created by me" },
                  { value: "review_requested", name: "Review requested" },
                ]}
              />
            </div>
            <div className="w-36">
              <SearchableConfigSelect
                ariaLabel="Combined PR project filter"
                optionName="Project"
                value={projectFilter}
                onChange={(val) => setProjectFilter(val)}
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={projectChoices}
              />
            </div>
            <div className="w-32">
              <SearchableConfigSelect
                ariaLabel="Combined PR provider filter"
                optionName="Provider"
                value={providerFilter}
                onChange={(val) =>
                  setProviderFilter(val as "all" | SourceControlProviderKind)
                }
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "all", name: "All providers" },
                  { value: "github", name: "GitHub" },
                  { value: "azure_devops", name: "Azure DevOps" },
                ]}
              />
            </div>
            <div className="w-32">
              <SearchableConfigSelect
                ariaLabel="Combined PR group by"
                optionName="Group by"
                value={groupMode}
                onChange={(val) => setGroupMode(val as GroupMode)}
                variant="compact"
                triggerClassName="h-8 text-xs"
                choices={[
                  { value: "recent", name: "Recent" },
                  { value: "project", name: "By project" },
                  { value: "provider", name: "By provider" },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {fatalError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              {fatalError}
            </div>
          )}

          {errors.length > 0 && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-500">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Some projects could not load pull requests ({errors.length})
                </span>
                {onOpenSettings && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenSettings}
                    className="h-6 text-[11px] px-2"
                  >
                    Settings
                  </Button>
                )}
              </div>
              <ul className="space-y-0.5 text-[11px] text-muted-foreground pl-5 list-disc">
                {errors.map((err) => (
                  <li key={err.projectId}>
                    <span className="font-medium text-foreground">{err.projectName}</span> (
                    {providerDisplayLabel(err.provider)}): {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="flex items-center gap-2 py-12 justify-center text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading pull requests across projects…
            </div>
          ) : configuredCount === 0 && !fatalError ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground space-y-2">
              <GitPullRequest className="h-6 w-6 mx-auto opacity-50" />
              <div>No projects have GitHub or Azure DevOps source control configured yet.</div>
              {onOpenSettings && (
                <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                  Configure Source Control
                </Button>
              )}
            </div>
          ) : filteredItems.length === 0 && !fatalError ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
              <GitPullRequest className="h-6 w-6 mx-auto mb-2 opacity-50" />
              No pull requests match the current filter.
            </div>
          ) : (
            <div className="space-y-4">
              {groupedSections.map((section) => (
                <div key={section.key} className="space-y-1.5">
                  {section.label && (
                    <div className="flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span>{section.label}</span>
                      <span className="tabular-nums opacity-70">{section.items.length}</span>
                    </div>
                  )}
                  <div className="divide-y divide-border/60 rounded-lg border border-border bg-card/40 overflow-hidden">
                    {section.items.map((item) => {
                      const key = prItemKey(item);
                      const isSelected = selectedKey === key;
                      const pr = item.pr;
                      const mono = projectMonogram(item.projectName);
                      const updated = formatRelativeTime(pr.updatedAt);
                      return (
                        <div
                          key={key}
                          onClick={() => setSelectedKey(key)}
                          onDoubleClick={() =>
                            onOpenPullRequestTab({
                              projectId: item.projectId,
                              projectName: item.projectName,
                              repoPath: item.repoPath,
                              pr,
                            })
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedKey(key);
                            }
                          }}
                          className={cn(
                            "group w-full text-left px-3.5 py-3 transition-colors flex items-start justify-between gap-2 cursor-pointer",
                            isSelected
                              ? "bg-primary/10 border-l-2 border-l-primary"
                              : "hover:bg-muted/40",
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={cn(
                                  "h-4 w-4 rounded border inline-flex items-center justify-center text-[8px] font-bold shrink-0",
                                  mono.colorClass,
                                )}
                                title={item.projectName}
                              >
                                {mono.initials}
                              </span>
                              <span className="text-[11px] font-medium text-muted-foreground truncate max-w-[140px]">
                                {item.projectName}
                              </span>
                              <Badge
                                variant="secondary"
                                className="text-[9px] px-1.5 py-0 font-normal"
                              >
                                {providerDisplayLabel(pr.provider)}
                              </Badge>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[10px] py-0",
                                  prStateBadgeClass(pr.state, pr.isDraft),
                                )}
                              >
                                {pr.isDraft && pr.state === "open" ? "Draft" : pr.state}
                              </Badge>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                #{pr.number}
                              </span>
                            </div>

                            <div className="text-sm font-medium text-foreground truncate">
                              {pr.title}
                            </div>

                            <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                              <span className="font-mono truncate max-w-[220px]">
                                {pr.headBranch} → {pr.baseBranch}
                              </span>
                              {pr.author && (
                                <span className="truncate">
                                  • {pr.author.displayName || pr.author.login}
                                </span>
                              )}
                              {updated && <span className="tabular-nums">• {updated}</span>}
                              {pr.checksState === "passing" && (
                                <CheckCircle2
                                  className="h-3 w-3 text-emerald-500 shrink-0"
                                  aria-label="Checks passing"
                                />
                              )}
                              {pr.checksState === "failing" && (
                                <XCircle
                                  className="h-3 w-3 text-rose-500 shrink-0"
                                  aria-label="Checks failing"
                                />
                              )}
                              {pr.checksState === "pending" && (
                                <Clock
                                  className="h-3 w-3 text-amber-500 shrink-0"
                                  aria-label="Checks pending"
                                />
                              )}
                              {pr.reviewDecision && (
                                <Badge variant="outline" className="text-[10px] py-0">
                                  {pr.reviewDecision.replace("_", " ")}
                                </Badge>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Open PR #${pr.number} in tab`}
                              title="Open in tab"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPullRequestTab({
                                  projectId: item.projectId,
                                  projectName: item.projectName,
                                  repoPath: item.repoPath,
                                  pr,
                                });
                              }}
                              className="h-6 w-6 text-muted-foreground hover:text-foreground opacity-75 group-hover:opacity-100"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Button>
                            {pr.labels.length > 0 && (
                              <div className="flex items-center gap-1 flex-wrap justify-end max-w-[140px]">
                                {pr.labels.slice(0, 2).map((l) => (
                                  <Badge key={l.name} variant="secondary" className="text-[10px]">
                                    {l.name}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right pane: master-detail split preview */}
      {selectedItem && (
        <div className="flex-1 min-w-0 min-h-0 overflow-hidden bg-background">
          <PullRequestDetailView
            fullHeight
            projectId={selectedItem.projectId}
            projectName={selectedItem.projectName}
            repoPath={selectedItem.repoPath}
            prNumber={selectedItem.pr.number}
            onBack={() => setSelectedKey(null)}
            backLabel="Close Preview"
            onOpenInTab={(summary) =>
              onOpenPullRequestTab({
                projectId: selectedItem.projectId,
                projectName: selectedItem.projectName,
                repoPath: selectedItem.repoPath,
                pr: summary,
              })
            }
            onOpenProject={onOpenProject}
            onSessionCreated={onSessionCreated}
            onPrUpdated={() => void loadAll()}
          />
        </div>
      )}
    </div>
  );
}
