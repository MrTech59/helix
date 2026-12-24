use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use crate::service::FileChangeEntry;

use super::remote::normalize_host;
use super::{
    CrossProjectIssueFilter, CrossProjectIssuePage, CrossProjectPullRequestFilter,
    CrossProjectPullRequestPage, IssueDetail, IssueListFilter, IssuePage, PullRequestDetail,
    PullRequestListFilter, PullRequestPage, SourceControlProviderKind,
};

const DEFAULT_MAX_CACHE_ENTRIES: usize = 512;

/// Fresh and stale-while-revalidate TTLs for each cached resource category.
#[derive(Debug, Clone)]
pub struct CacheTtlConfig {
    pub pr_list_fresh: Duration,
    pub pr_list_stale: Duration,
    pub cross_project_pr_list_fresh: Duration,
    pub cross_project_pr_list_stale: Duration,
    pub pr_detail_fresh: Duration,
    pub pr_detail_stale: Duration,
    pub pr_diff_fresh: Duration,
    pub pr_diff_stale: Duration,
    pub issue_list_fresh: Duration,
    pub issue_list_stale: Duration,
    pub cross_project_issue_list_fresh: Duration,
    pub cross_project_issue_list_stale: Duration,
    pub issue_detail_fresh: Duration,
    pub issue_detail_stale: Duration,
}

impl Default for CacheTtlConfig {
    fn default() -> Self {
        Self {
            pr_list_fresh: Duration::from_secs(30),
            pr_list_stale: Duration::from_secs(120),
            cross_project_pr_list_fresh: Duration::from_secs(30),
            cross_project_pr_list_stale: Duration::from_secs(120),
            pr_detail_fresh: Duration::from_secs(20),
            pr_detail_stale: Duration::from_secs(120),
            pr_diff_fresh: Duration::from_secs(60),
            pr_diff_stale: Duration::from_secs(300),
            issue_list_fresh: Duration::from_secs(30),
            issue_list_stale: Duration::from_secs(120),
            cross_project_issue_list_fresh: Duration::from_secs(30),
            cross_project_issue_list_stale: Duration::from_secs(120),
            issue_detail_fresh: Duration::from_secs(20),
            issue_detail_stale: Duration::from_secs(120),
        }
    }
}

/// Structured cache key for Source Control read responses.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum CacheKey {
    PrList {
        project_id: String,
        filter_key: String,
    },
    CrossProjectPrList {
        filter_key: String,
    },
    PrDetail {
        project_id: String,
        number: u64,
    },
    PrDiff {
        project_id: String,
        number: u64,
    },
    IssueList {
        project_id: String,
        filter_key: String,
    },
    CrossProjectIssueList {
        filter_key: String,
    },
    IssueDetail {
        project_id: String,
        key: String,
    },
}

/// Metadata attached to a cached entry for targeted host/project invalidation.
#[derive(Debug, Clone, Default)]
pub struct CacheEntryMeta {
    pub provider: Option<SourceControlProviderKind>,
    pub host: Option<String>,
    pub project_id: Option<String>,
}

impl CacheEntryMeta {
    pub fn for_project(
        provider: SourceControlProviderKind,
        host: &str,
        project_id: impl Into<String>,
    ) -> Self {
        Self {
            provider: Some(provider),
            host: Some(normalize_host(host)),
            project_id: Some(project_id.into()),
        }
    }

    pub fn cross_project() -> Self {
        Self::default()
    }
}

#[derive(Debug, Clone)]
pub enum CachedPayload {
    PrPage(PullRequestPage),
    CrossProjectPrPage(CrossProjectPullRequestPage),
    PrDetail(PullRequestDetail),
    PrDiff(Vec<FileChangeEntry>),
    IssuePage(IssuePage),
    CrossProjectIssuePage(CrossProjectIssuePage),
    IssueDetail(IssueDetail),
}

#[derive(Debug, Clone)]
struct CacheEntry {
    meta: CacheEntryMeta,
    payload: CachedPayload,
    inserted_at: Instant,
    fresh_ttl: Duration,
    stale_ttl: Duration,
}

/// Result of looking up a key in `SourceControlCache`.
#[derive(Debug, Clone)]
pub enum CacheLookup<T> {
    /// Entry is within its fresh TTL window — serve immediately without revalidation.
    Fresh(T),
    /// Entry is past its fresh TTL but within its SWR window — serve immediately and revalidate in background.
    Stale(T),
    /// Entry does not exist or has expired beyond its SWR window.
    Miss,
}

/// RAII guard that removes a `CacheKey` from the `in_flight` deduplication set on drop.
pub struct RefreshGuard {
    in_flight: Arc<StdMutex<HashSet<CacheKey>>>,
    key: CacheKey,
}

impl Drop for RefreshGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.in_flight.lock() {
            guard.remove(&self.key);
        }
    }
}

/// Thread-safe, cheap-to-clone response cache with TTL, stale-while-revalidate (SWR),
/// deduplicated background refresh tracking, and generation-guarded targeted invalidation.
#[derive(Clone)]
pub struct SourceControlCache {
    config: Arc<CacheTtlConfig>,
    max_entries: usize,
    entries: Arc<StdMutex<HashMap<CacheKey, CacheEntry>>>,
    in_flight: Arc<StdMutex<HashSet<CacheKey>>>,
    generation: Arc<AtomicU64>,
}

impl Default for SourceControlCache {
    fn default() -> Self {
        Self::with_config(CacheTtlConfig::default())
    }
}

impl SourceControlCache {
    pub fn with_config(config: CacheTtlConfig) -> Self {
        Self {
            config: Arc::new(config),
            max_entries: DEFAULT_MAX_CACHE_ENTRIES,
            entries: Arc::new(StdMutex::new(HashMap::new())),
            in_flight: Arc::new(StdMutex::new(HashSet::new())),
            generation: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    pub fn len(&self) -> usize {
        self.entries.lock().map(|g| g.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn in_flight_count(&self) -> usize {
        self.in_flight.lock().map(|g| g.len()).unwrap_or(0)
    }

    fn ttls_for_key(&self, key: &CacheKey) -> (Duration, Duration) {
        match key {
            CacheKey::PrList { .. } => (self.config.pr_list_fresh, self.config.pr_list_stale),
            CacheKey::CrossProjectPrList { .. } => (
                self.config.cross_project_pr_list_fresh,
                self.config.cross_project_pr_list_stale,
            ),
            CacheKey::PrDetail { .. } => (self.config.pr_detail_fresh, self.config.pr_detail_stale),
            CacheKey::PrDiff { .. } => (self.config.pr_diff_fresh, self.config.pr_diff_stale),
            CacheKey::IssueList { .. } => {
                (self.config.issue_list_fresh, self.config.issue_list_stale)
            }
            CacheKey::CrossProjectIssueList { .. } => (
                self.config.cross_project_issue_list_fresh,
                self.config.cross_project_issue_list_stale,
            ),
            CacheKey::IssueDetail { .. } => (
                self.config.issue_detail_fresh,
                self.config.issue_detail_stale,
            ),
        }
    }

    /// Look up a cached payload, returning `Fresh`, `Stale`, or `Miss`.
    pub fn lookup(&self, key: &CacheKey) -> CacheLookup<CachedPayload> {
        let mut guard = match self.entries.lock() {
            Ok(g) => g,
            Err(_) => return CacheLookup::Miss,
        };
        let Some(entry) = guard.get(key) else {
            return CacheLookup::Miss;
        };
        let elapsed = entry.inserted_at.elapsed();
        if elapsed < entry.fresh_ttl {
            CacheLookup::Fresh(entry.payload.clone())
        } else if elapsed < entry.fresh_ttl.saturating_add(entry.stale_ttl) {
            CacheLookup::Stale(entry.payload.clone())
        } else {
            guard.remove(key);
            CacheLookup::Miss
        }
    }

    /// Attempt to claim a deduplicated background refresh slot for `key`.
    /// Returns `Some(RefreshGuard)` if no refresh is currently running for `key`.
    pub fn try_begin_refresh(&self, key: &CacheKey) -> Option<RefreshGuard> {
        let mut guard = self.in_flight.lock().ok()?;
        if guard.insert(key.clone()) {
            Some(RefreshGuard {
                in_flight: Arc::clone(&self.in_flight),
                key: key.clone(),
            })
        } else {
            None
        }
    }

    /// Store a payload unconditionally (used for synchronous `force_refresh` or direct writes).
    pub fn insert(&self, key: CacheKey, meta: CacheEntryMeta, payload: CachedPayload) {
        let (fresh_ttl, stale_ttl) = self.ttls_for_key(&key);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        if guard.len() >= self.max_entries && !guard.contains_key(&key) {
            if let Some(oldest_key) = guard
                .iter()
                .min_by_key(|(_, v)| v.inserted_at)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest_key);
            }
        }
        guard.insert(
            key,
            CacheEntry {
                meta,
                payload,
                inserted_at: Instant::now(),
                fresh_ttl,
                stale_ttl,
            },
        );
    }

    /// Store a payload only if no invalidation occurred since `expected_generation`.
    pub fn insert_if_current(
        &self,
        key: CacheKey,
        expected_generation: u64,
        meta: CacheEntryMeta,
        payload: CachedPayload,
    ) -> bool {
        if self.generation.load(Ordering::Acquire) != expected_generation {
            return false;
        }
        self.insert(key, meta, payload);
        true
    }

    /// Invalidate cached entries for a specific PR (detail, diff, project PR lists, and cross-project PR lists).
    pub fn invalidate_pr(&self, project_id: &str, number: u64) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|k, _| match k {
            CacheKey::PrDetail {
                project_id: pid,
                number: n,
            }
            | CacheKey::PrDiff {
                project_id: pid,
                number: n,
            } => !(pid == project_id && *n == number),
            CacheKey::PrList {
                project_id: pid, ..
            } => pid != project_id,
            CacheKey::CrossProjectPrList { .. } => false,
            _ => true,
        });
    }

    /// Invalidate all PR list caches for a project (plus cross-project PR lists), e.g., after creating a PR.
    pub fn invalidate_project_pr_lists(&self, project_id: &str) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|k, _| match k {
            CacheKey::PrList {
                project_id: pid, ..
            } => pid != project_id,
            CacheKey::CrossProjectPrList { .. } => false,
            _ => true,
        });
    }

    /// Invalidate cached entries for a specific issue (detail, project issue lists, and cross-project issue lists).
    pub fn invalidate_issue(&self, project_id: &str, issue_key: &str) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|k, _| match k {
            CacheKey::IssueDetail {
                project_id: pid,
                key,
            } => !(pid == project_id && key == issue_key),
            CacheKey::IssueList {
                project_id: pid, ..
            } => pid != project_id,
            CacheKey::CrossProjectIssueList { .. } => false,
            _ => true,
        });
    }

    /// Invalidate all issue list caches for a project (plus cross-project issue lists), e.g., after creating an issue.
    pub fn invalidate_project_issue_lists(&self, project_id: &str) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|k, _| match k {
            CacheKey::IssueList {
                project_id: pid, ..
            } => pid != project_id,
            CacheKey::CrossProjectIssueList { .. } => false,
            _ => true,
        });
    }

    /// Invalidate all cached entries associated with a project (and cross-project PR/issue lists).
    pub fn invalidate_project(&self, project_id: &str) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|k, v| {
            if matches!(
                k,
                CacheKey::CrossProjectPrList { .. } | CacheKey::CrossProjectIssueList { .. }
            ) {
                return false;
            }
            v.meta.project_id.as_deref() != Some(project_id)
        });
    }

    /// Invalidate all cached entries associated with a provider + host (and cross-project PR/issue lists).
    pub fn invalidate_host(&self, provider: SourceControlProviderKind, host: &str) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        let norm_host = normalize_host(host);
        let Ok(mut guard) = self.entries.lock() else {
            return;
        };
        guard.retain(|k, v| {
            if matches!(
                k,
                CacheKey::CrossProjectPrList { .. } | CacheKey::CrossProjectIssueList { .. }
            ) {
                return false;
            }
            !(v.meta.provider == Some(provider)
                && v.meta.host.as_deref() == Some(norm_host.as_str()))
        });
    }

    /// Clear all cached entries.
    pub fn invalidate_all(&self) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        if let Ok(mut guard) = self.entries.lock() {
            guard.clear();
        }
    }
}

pub fn pr_list_filter_key(filter: &PullRequestListFilter) -> String {
    format!(
        "s={}|i={}|q={}|hb={}|l={}|p={}|c={}",
        filter.state.as_deref().unwrap_or("").trim(),
        filter.involvement.as_deref().unwrap_or("").trim(),
        filter.search.as_deref().unwrap_or("").trim(),
        filter.head_branch.as_deref().unwrap_or("").trim(),
        filter.limit.map(|v| v.to_string()).unwrap_or_default(),
        filter.page.map(|v| v.to_string()).unwrap_or_default(),
        filter.cursor.as_deref().unwrap_or("").trim(),
    )
}

pub fn cross_project_pr_filter_key(filter: &CrossProjectPullRequestFilter) -> String {
    let mut pids = filter.project_ids.clone().unwrap_or_default();
    pids.sort();
    pids.dedup();
    format!(
        "s={}|i={}|q={}|prov={}|pids={}|lpp={}",
        filter.state.as_deref().unwrap_or("").trim(),
        filter.involvement.as_deref().unwrap_or("").trim(),
        filter.search.as_deref().unwrap_or("").trim(),
        filter.provider.as_deref().unwrap_or("").trim(),
        pids.join(","),
        filter
            .limit_per_project
            .map(|v| v.to_string())
            .unwrap_or_default(),
    )
}

pub fn issue_list_filter_key(filter: &IssueListFilter) -> String {
    let mut labels = filter.labels.clone().unwrap_or_default();
    labels.sort();
    labels.dedup();
    format!(
        "s={}|i={}|q={}|lbl={}|l={}|p={}",
        filter.state.as_deref().unwrap_or("").trim(),
        filter.involvement.as_deref().unwrap_or("").trim(),
        filter.search.as_deref().unwrap_or("").trim(),
        labels.join(","),
        filter.limit.map(|v| v.to_string()).unwrap_or_default(),
        filter.page.map(|v| v.to_string()).unwrap_or_default(),
    )
}

pub fn cross_project_issue_filter_key(filter: &CrossProjectIssueFilter) -> String {
    let mut pids = filter.project_ids.clone().unwrap_or_default();
    pids.sort();
    pids.dedup();
    let mut labels = filter.labels.clone().unwrap_or_default();
    labels.sort();
    labels.dedup();
    format!(
        "s={}|i={}|q={}|lbl={}|prov={}|pids={}|lpp={}|p={}",
        filter.state.as_deref().unwrap_or("").trim(),
        filter.involvement.as_deref().unwrap_or("").trim(),
        filter.search.as_deref().unwrap_or("").trim(),
        labels.join(","),
        filter.provider.as_deref().unwrap_or("").trim(),
        pids.join(","),
        filter
            .limit_per_project
            .map(|v| v.to_string())
            .unwrap_or_default(),
        filter.page.map(|v| v.to_string()).unwrap_or_default(),
    )
}
