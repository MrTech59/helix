use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeConfig {
    pub include_patterns: Vec<String>,
    pub worktreeinclude_patterns: Vec<String>,
    pub yaml_include_patterns: Vec<String>,
    pub setup: Vec<String>,
    pub teardown: Vec<String>,
    pub has_worktreeinclude: bool,
    pub yaml_source: Option<String>,
    pub hooks_hash: String,
}

impl WorktreeConfig {
    pub fn has_hooks(&self) -> bool {
        !self.setup.is_empty() || !self.teardown.is_empty()
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct YamlWorktreeSection {
    pub include: Vec<String>,
    pub setup: Vec<String>,
    pub teardown: Vec<String>,
}

/// Compute a deterministic SHA-256 hex digest of the hook commands so any edit
/// to `worktree.setup` or `worktree.teardown` invalidates prior repo trust.
pub fn compute_hooks_hash(setup: &[String], teardown: &[String]) -> String {
    let canonical = serde_json::json!({
        "setup": setup,
        "teardown": teardown,
    });
    let mut hasher = Sha256::new();
    hasher.update(canonical.to_string().as_bytes());
    hex::encode(hasher.finalize())
}

/// Load declarative worktree configuration from `<repo_root>/.worktreeinclude`
/// and optional `<repo_root>/.helix.yaml` (or `<repo_root>/.helix/worktree.yaml`).
pub fn load_worktree_config(repo_root: &Path) -> Result<WorktreeConfig, String> {
    let mut cfg = WorktreeConfig::default();

    let include_file = repo_root.join(".worktreeinclude");
    if include_file.is_file() {
        let raw = std::fs::read_to_string(&include_file)
            .map_err(|e| format!("Failed to read .worktreeinclude: {}", e))?;
        cfg.has_worktreeinclude = true;
        cfg.worktreeinclude_patterns = parse_worktreeinclude(&raw);
    }

    let primary_yaml = repo_root.join(".helix.yaml");
    let fallback_yaml = repo_root.join(".helix").join("worktree.yaml");
    let yaml_candidate = if primary_yaml.is_file() {
        Some((".helix.yaml".to_string(), primary_yaml, false))
    } else if fallback_yaml.is_file() {
        Some((".helix/worktree.yaml".to_string(), fallback_yaml, true))
    } else {
        None
    };

    if let Some((source_name, yaml_path, allow_top_level)) = yaml_candidate {
        let raw = std::fs::read_to_string(&yaml_path)
            .map_err(|e| format!("Failed to read {}: {}", source_name, e))?;
        let parsed = parse_helix_yaml(&raw, allow_top_level)?;
        cfg.yaml_source = Some(source_name);
        cfg.yaml_include_patterns = parsed.include;
        cfg.setup = parsed.setup;
        cfg.teardown = parsed.teardown;
    }

    cfg.include_patterns = cfg.worktreeinclude_patterns.clone();
    cfg.include_patterns
        .extend(cfg.yaml_include_patterns.iter().cloned());
    cfg.hooks_hash = compute_hooks_hash(&cfg.setup, &cfg.teardown);

    Ok(cfg)
}

/// Parse gitignore-style `.worktreeinclude` contents into raw pattern lines.
pub fn parse_worktreeinclude(content: &str) -> Vec<String> {
    let mut patterns = Vec::new();
    for raw_line in content.lines() {
        let line = raw_line.trim_end_matches('\r');
        // Strip unescaped trailing spaces
        let line = trim_unescaped_trailing_spaces(line);
        if line.is_empty() {
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        let unescaped = if let Some(rest) = line.strip_prefix(r"\#") {
            format!("#{}", rest)
        } else if let Some(rest) = line.strip_prefix(r"\!") {
            format!("!{}", rest)
        } else {
            line.to_string()
        };
        if !unescaped.is_empty() {
            patterns.push(unescaped);
        }
    }
    patterns
}

fn trim_unescaped_trailing_spaces(s: &str) -> &str {
    let bytes = s.as_bytes();
    let mut end = bytes.len();
    while end > 0 && (bytes[end - 1] == b' ' || bytes[end - 1] == b'\t') {
        if end >= 2 && bytes[end - 2] == b'\\' {
            break;
        }
        end -= 1;
    }
    &s[..end]
}

/// Parse `.helix.yaml` or `.helix/worktree.yaml` focusing on `worktree.include`,
/// `worktree.setup`, and `worktree.teardown`.
///
/// Supports block lists (`- item`), flow lists (`[a, b]`), single scalar strings,
/// quoted strings, comments, and literal/folded block scalars (`|`, `|-`, `>`, `>-`).
pub fn parse_helix_yaml(
    content: &str,
    allow_top_level_fields: bool,
) -> Result<YamlWorktreeSection, String> {
    let lines: Vec<&str> = content
        .lines()
        .map(|l| l.trim_end_matches('\r'))
        .collect();

    let mut section = YamlWorktreeSection::default();
    let mut in_worktree = false;
    let mut worktree_indent: Option<usize> = None;
    let mut i = 0;

    while i < lines.len() {
        let raw = lines[i];
        let stripped = strip_yaml_comment(raw);
        let trimmed = stripped.trim();
        if trimmed.is_empty() || trimmed == "---" || trimmed == "..." {
            i += 1;
            continue;
        }

        let indent = leading_spaces(raw);

        if in_worktree {
            if let Some(wt_indent) = worktree_indent {
                if indent <= wt_indent {
                    in_worktree = false;
                    worktree_indent = None;
                }
            }
        }

        if !in_worktree {
            if let Some((key, val)) = split_yaml_key_val(trimmed) {
                if key == "worktree" && val.is_empty() {
                    in_worktree = true;
                    worktree_indent = Some(indent);
                    i += 1;
                    continue;
                }
                if allow_top_level_fields
                    && indent == 0
                    && matches!(key, "include" | "setup" | "teardown")
                {
                    let (items, next_i) = parse_yaml_string_or_list(&lines, i, indent, val)?;
                    assign_yaml_field(&mut section, key, items);
                    i = next_i;
                    continue;
                }
            }
            i += 1;
            continue;
        }

        // Inside `worktree:` section
        if let Some((key, val)) = split_yaml_key_val(trimmed) {
            if matches!(key, "include" | "setup" | "teardown") {
                let (items, next_i) = parse_yaml_string_or_list(&lines, i, indent, val)?;
                assign_yaml_field(&mut section, key, items);
                i = next_i;
                continue;
            }
        }
        i += 1;
    }

    Ok(section)
}

fn assign_yaml_field(section: &mut YamlWorktreeSection, key: &str, items: Vec<String>) {
    match key {
        "include" => section.include.extend(items),
        "setup" => section.setup.extend(items),
        "teardown" => section.teardown.extend(items),
        _ => {}
    }
}

fn leading_spaces(line: &str) -> usize {
    line.bytes()
        .take_while(|b| *b == b' ' || *b == b'\t')
        .count()
}

fn strip_yaml_comment(line: &str) -> &str {
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;
    let bytes = line.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if in_double {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_double = false;
            }
            continue;
        }
        if in_single {
            if b == b'\'' {
                in_single = false;
            }
            continue;
        }
        match b {
            b'"' => in_double = true,
            b'\'' => in_single = true,
            b'#' => {
                if idx == 0 || bytes[idx - 1] == b' ' || bytes[idx - 1] == b'\t' {
                    return &line[..idx];
                }
            }
            _ => {}
        }
    }
    line
}

fn split_yaml_key_val(trimmed: &str) -> Option<(&str, &str)> {
    let colon_idx = trimmed.find(':')?;
    let key = trimmed[..colon_idx].trim();
    if key.is_empty() || key.starts_with('-') {
        return None;
    }
    let rest = trimmed[colon_idx + 1..].trim();
    Some((key, rest))
}

fn parse_yaml_string_or_list(
    lines: &[&str],
    start_idx: usize,
    key_indent: usize,
    inline_val: &str,
) -> Result<(Vec<String>, usize), String> {
    if !inline_val.is_empty() {
        if inline_val.starts_with('[') && inline_val.ends_with(']') {
            let inner = &inline_val[1..inline_val.len() - 1];
            let items = parse_flow_list(inner)?;
            return Ok((items, start_idx + 1));
        }
        if matches!(inline_val, "|" | "|-" | ">" | ">-") {
            let (block, next_i) = parse_block_scalar(lines, start_idx + 1, key_indent, inline_val);
            let trimmed = block.trim().to_string();
            let items = if trimmed.is_empty() {
                Vec::new()
            } else {
                vec![trimmed]
            };
            return Ok((items, next_i));
        }
        let unquoted = unquote_yaml_scalar(inline_val);
        let items = if unquoted.is_empty() {
            Vec::new()
        } else {
            vec![unquoted]
        };
        return Ok((items, start_idx + 1));
    }

    // Block list on following lines
    let mut items = Vec::new();
    let mut i = start_idx + 1;
    let mut list_indent: Option<usize> = None;

    while i < lines.len() {
        let raw = lines[i];
        let stripped = strip_yaml_comment(raw);
        let trimmed = stripped.trim();
        if trimmed.is_empty() {
            i += 1;
            continue;
        }
        let indent = leading_spaces(raw);
        if indent <= key_indent {
            break;
        }
        if let Some(expected) = list_indent {
            if indent < expected {
                break;
            }
        }
        if let Some(rest) = trimmed.strip_prefix('-') {
            if rest.is_empty() || rest.starts_with(' ') || rest.starts_with('\t') {
                if list_indent.is_none() {
                    list_indent = Some(indent);
                }
                let item_val = rest.trim();
                if matches!(item_val, "|" | "|-" | ">" | ">-") {
                    let (block, next_i) = parse_block_scalar(lines, i + 1, indent, item_val);
                    let t = block.trim().to_string();
                    if !t.is_empty() {
                        items.push(t);
                    }
                    i = next_i;
                    continue;
                }
                let unquoted = unquote_yaml_scalar(item_val);
                if !unquoted.is_empty() {
                    items.push(unquoted);
                }
                i += 1;
                continue;
            }
        }
        break;
    }

    Ok((items, i))
}

fn parse_block_scalar(
    lines: &[&str],
    start_idx: usize,
    parent_indent: usize,
    indicator: &str,
) -> (String, usize) {
    let folded = indicator.starts_with('>');
    let mut collected: Vec<String> = Vec::new();
    let mut block_indent: Option<usize> = None;
    let mut i = start_idx;

    while i < lines.len() {
        let raw = lines[i];
        if raw.trim().is_empty() {
            collected.push(String::new());
            i += 1;
            continue;
        }
        let indent = leading_spaces(raw);
        if indent <= parent_indent {
            break;
        }
        let bi = *block_indent.get_or_insert(indent);
        let slice_start = bi.min(raw.len());
        collected.push(raw[slice_start..].to_string());
        i += 1;
    }

    while collected.last().is_some_and(|s| s.is_empty()) {
        collected.pop();
    }

    let joined = if folded {
        collected.join(" ")
    } else {
        collected.join("\n")
    };
    (joined, i)
}

fn parse_flow_list(inner: &str) -> Result<Vec<String>, String> {
    let mut items = Vec::new();
    let mut current = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;

    for ch in inner.chars() {
        if in_double {
            current.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_double = false;
            }
            continue;
        }
        if in_single {
            current.push(ch);
            if ch == '\'' {
                in_single = false;
            }
            continue;
        }
        match ch {
            '"' => {
                in_double = true;
                current.push(ch);
            }
            '\'' => {
                in_single = true;
                current.push(ch);
            }
            ',' => {
                let val = unquote_yaml_scalar(current.trim());
                if !val.is_empty() {
                    items.push(val);
                }
                current.clear();
            }
            _ => current.push(ch),
        }
    }
    let tail = unquote_yaml_scalar(current.trim());
    if !tail.is_empty() {
        items.push(tail);
    }
    Ok(items)
}

fn unquote_yaml_scalar(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() >= 2 && trimmed.starts_with('"') && trimmed.ends_with('"') {
        let inner = &trimmed[1..trimmed.len() - 1];
        let mut out = String::with_capacity(inner.len());
        let mut chars = inner.chars();
        while let Some(ch) = chars.next() {
            if ch == '\\' {
                match chars.next() {
                    Some('n') => out.push('\n'),
                    Some('r') => out.push('\r'),
                    Some('t') => out.push('\t'),
                    Some('"') => out.push('"'),
                    Some('\\') => out.push('\\'),
                    Some(other) => {
                        out.push('\\');
                        out.push(other);
                    }
                    None => out.push('\\'),
                }
            } else {
                out.push(ch);
            }
        }
        return out;
    }
    if trimmed.len() >= 2 && trimmed.starts_with('\'') && trimmed.ends_with('\'') {
        let inner = &trimmed[1..trimmed.len() - 1];
        return inner.replace("''", "'");
    }
    trimmed.to_string()
}

/// Validate that a pattern does not attempt path traversal outside the repository root.
pub fn validate_include_pattern(pattern: &str) -> Result<(), String> {
    let p = pattern.trim();
    if p.is_empty() {
        return Err("Empty pattern".to_string());
    }
    let body = p.strip_prefix('!').unwrap_or(p);
    if body.contains('\0') {
        return Err("Pattern contains NUL byte".to_string());
    }
    // Reject UNC paths (`//server/share` or `\\server\share`) and Windows drive letters (`C:\...`)
    if body.starts_with("//") || body.starts_with(r"\\") {
        return Err("Absolute/UNC paths are not allowed in worktree include patterns".to_string());
    }
    let bytes = body.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err("Drive-letter absolute paths are not allowed in worktree include patterns".to_string());
    }
    let normalized = body.replace('\\', "/");
    for seg in normalized.split('/') {
        if seg == ".." {
            return Err("Path traversal ('..') is not allowed in worktree include patterns".to_string());
        }
    }
    Ok(())
}

#[derive(Debug, Clone)]
struct GlobRule {
    negated: bool,
    dir_only: bool,
    anchored: bool,
    pattern: String,
    /// Leading literal directory prefix if anchored (e.g. `"config"` for `config/*.env`)
    first_segment: Option<String>,
}

/// Gitignore-style glob matcher for `.worktreeinclude` and `worktree.include`.
#[derive(Debug, Clone)]
pub struct WorktreeIncludeMatcher {
    rules: Vec<GlobRule>,
    pub rejected_patterns: Vec<(String, String)>,
}

impl WorktreeIncludeMatcher {
    pub fn new(patterns: &[String]) -> Self {
        let mut rules = Vec::new();
        let mut rejected_patterns = Vec::new();

        for raw in patterns {
            if let Err(reason) = validate_include_pattern(raw) {
                rejected_patterns.push((raw.clone(), reason));
                continue;
            }
            let mut s = raw.trim().replace('\\', "/");
            let negated = if let Some(rest) = s.strip_prefix('!') {
                s = rest.to_string();
                true
            } else {
                false
            };
            let dir_only = if let Some(rest) = s.strip_suffix('/') {
                s = rest.to_string();
                true
            } else {
                false
            };
            let leading_slash = if let Some(rest) = s.strip_prefix('/') {
                s = rest.to_string();
                true
            } else {
                false
            };
            if s.is_empty() {
                continue;
            }
            // Per gitignore rules: if the pattern contains a `/` (other than trailing `/`),
            // it is anchored to the repository root.
            let anchored = leading_slash || s.contains('/');
            let first_segment = if anchored {
                let first = s.split('/').next().unwrap_or("");
                if !first.is_empty() && !has_glob_meta(first) {
                    Some(first.to_string())
                } else {
                    None
                }
            } else {
                None
            };

            rules.push(GlobRule {
                negated,
                dir_only,
                anchored,
                pattern: s,
                first_segment,
            });
        }

        Self {
            rules,
            rejected_patterns,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }

    /// Evaluate whether `rel_path` (normalized with `/`, no leading `/`) is included.
    pub fn is_included(&self, rel_path: &str, is_dir: bool) -> bool {
        let norm = rel_path.trim_matches('/');
        if norm.is_empty() {
            return false;
        }
        let mut included = false;
        for rule in &self.rules {
            if rule_matches(rule, norm, is_dir) {
                included = !rule.negated;
            }
        }
        included
    }

    /// Fast check for whether any positive rule could match a file inside `rel_dir`.
    /// Used to avoid descending into huge unrelated gitignored directories like `target/` or `node_modules/`.
    pub fn could_match_inside_dir(&self, rel_dir: &str) -> bool {
        let norm = rel_dir.trim_matches('/');
        if norm.is_empty() {
            return false;
        }
        let top_segment = norm.split('/').next().unwrap_or("");
        for rule in &self.rules {
            if rule.negated {
                continue;
            }
            if !rule.anchored {
                // Unanchored patterns (e.g. `*.env`, `.env.local`) can match in any subdirectory
                return true;
            }
            if rule.pattern.starts_with("**/") || rule.pattern == "**" {
                return true;
            }
            if let Some(ref first) = rule.first_segment {
                if first == top_segment {
                    return true;
                }
            } else {
                // Anchored with glob in first segment (e.g. `app*/.env`)
                let first_pat = rule.pattern.split('/').next().unwrap_or("");
                if glob_segment_matches(first_pat, top_segment) {
                    return true;
                }
            }
        }
        false
    }
}

fn has_glob_meta(s: &str) -> bool {
    s.contains('*') || s.contains('?') || s.contains('[')
}

fn rule_matches(rule: &GlobRule, rel_path: &str, is_dir: bool) -> bool {
    if rule.dir_only {
        // Matches the directory itself OR any descendant under a matching directory prefix
        if is_dir && path_matches_pattern(&rule.pattern, rel_path, rule.anchored) {
            return true;
        }
        // Check ancestor directory prefixes of `rel_path`
        let parts: Vec<&str> = rel_path.split('/').collect();
        for len in 1..parts.len() {
            let prefix = parts[..len].join("/");
            if path_matches_pattern(&rule.pattern, &prefix, rule.anchored) {
                return true;
            }
        }
        return false;
    }

    if path_matches_pattern(&rule.pattern, rel_path, rule.anchored) {
        return true;
    }
    // If a pattern matches a directory prefix (e.g. `certs` matches `certs/dev.pem`),
    // include descendants of that directory as well.
    let parts: Vec<&str> = rel_path.split('/').collect();
    for len in 1..parts.len() {
        let prefix = parts[..len].join("/");
        if path_matches_pattern(&rule.pattern, &prefix, rule.anchored) {
            return true;
        }
    }
    false
}

fn path_matches_pattern(pattern: &str, rel_path: &str, anchored: bool) -> bool {
    if !anchored {
        // Match against basename (last path segment)
        let basename = rel_path.rsplit('/').next().unwrap_or(rel_path);
        if glob_segment_matches(pattern, basename) {
            return true;
        }
    }
    let pat_segs: Vec<&str> = pattern.split('/').collect();
    let path_segs: Vec<&str> = rel_path.split('/').collect();
    match_segments(&pat_segs, &path_segs)
}

fn match_segments(pat: &[&str], path: &[&str]) -> bool {
    if pat.is_empty() {
        return path.is_empty();
    }
    if pat[0] == "**" {
        // `**` matches 0 or more path segments
        if match_segments(&pat[1..], path) {
            return true;
        }
        if !path.is_empty() && match_segments(pat, &path[1..]) {
            return true;
        }
        return false;
    }
    if path.is_empty() {
        return false;
    }
    if glob_segment_matches(pat[0], path[0]) {
        match_segments(&pat[1..], &path[1..])
    } else {
        false
    }
}

/// Match a single path segment against a glob pattern (`*`, `?`, `[abc]`, `[!abc]`, `[a-z]`).
fn glob_segment_matches(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    glob_chars_match(&p, &t)
}

fn glob_chars_match(p: &[char], t: &[char]) -> bool {
    if p.is_empty() {
        return t.is_empty();
    }
    match p[0] {
        '*' => {
            // Collapse consecutive `*`
            let mut next = 1;
            while next < p.len() && p[next] == '*' {
                next += 1;
            }
            if glob_chars_match(&p[next..], t) {
                return true;
            }
            if !t.is_empty() {
                return glob_chars_match(&p[next - 1..], &t[1..]);
            }
            false
        }
        '?' => {
            if t.is_empty() {
                false
            } else {
                glob_chars_match(&p[1..], &t[1..])
            }
        }
        '[' => {
            if t.is_empty() {
                return false;
            }
            if let Some(close_rel) = p[1..].iter().position(|&c| c == ']') {
                let class = &p[1..1 + close_rel];
                let ch = t[0];
                let (negated, chars) = if !class.is_empty() && (class[0] == '!' || class[0] == '^')
                {
                    (true, &class[1..])
                } else {
                    (false, class)
                };
                let mut matched = false;
                let mut idx = 0;
                while idx < chars.len() {
                    if idx + 2 < chars.len() && chars[idx + 1] == '-' {
                        if ch >= chars[idx] && ch <= chars[idx + 2] {
                            matched = true;
                        }
                        idx += 3;
                    } else {
                        if ch == chars[idx] {
                            matched = true;
                        }
                        idx += 1;
                    }
                }
                let ok = if negated { !matched } else { matched };
                if ok {
                    return glob_chars_match(&p[2 + close_rel..], &t[1..]);
                }
                return false;
            }
            // Unclosed `[` treated literally
            t[0] == '[' && glob_chars_match(&p[1..], &t[1..])
        }
        c => !t.is_empty() && t[0] == c && glob_chars_match(&p[1..], &t[1..]),
    }
}
