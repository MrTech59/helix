use chrono::Utc;
use helix_acp_harness_lib::acp::protocol::PermissionOption;
use helix_acp_harness_lib::commands::{
    build_context, extract_working_dir, parse_default_config_options, pick_allow_option_id,
    shorten_session_title,
};
use helix_acp_harness_lib::models::{Project, Skill};

fn sample_project(instructions: &str, working_dir: &str) -> Project {
    let now = Utc::now();
    Project {
        id: "p1".to_string(),
        name: "Test".to_string(),
        description: "".to_string(),
        instructions: instructions.to_string(),
        working_dir: working_dir.to_string(),
        default_agent_connection_id: None,
        default_config_options: "{}".to_string(),
        permission_policy: "ask".to_string(),
        created_at: now,
        updated_at: now,
    }
}

fn sample_skill(name: &str, content: &str) -> Skill {
    Skill {
        id: "sk1".to_string(),
        project_id: "p1".to_string(),
        name: name.to_string(),
        content: content.to_string(),
        created_at: Utc::now(),
    }
}

#[test]
fn build_context_formats_instructions_and_skills() {
    let empty_proj = sample_project("", "");
    assert_eq!(build_context(&empty_proj, &[]), "");

    let inst_proj = sample_project("Always write tests.", "");
    assert_eq!(
        build_context(&inst_proj, &[]),
        "[Instructions]\nAlways write tests.\n\n"
    );

    let skills = vec![
        sample_skill("Rust", "Use cargo test"),
        sample_skill("TS", "Use vitest"),
    ];
    let both = build_context(&inst_proj, &skills);
    assert!(both.contains("[Instructions]\nAlways write tests."));
    assert!(both.contains("[Skills]\nRust: Use cargo test\n\nTS: Use vitest\n\n"));
}

#[test]
fn extract_working_dir_prefers_project_then_agent_config_then_current_dir() {
    let proj_with_dir = sample_project("", "  C:\\dev\\my-project  ");
    assert_eq!(
        extract_working_dir(&proj_with_dir, r#"{"working_dir":"C:\\other"}"#),
        "C:\\dev\\my-project"
    );

    let proj_without_dir = sample_project("", "   ");
    assert_eq!(
        extract_working_dir(&proj_without_dir, r#"{"working_dir":"C:\\agent-dir"}"#),
        "C:\\agent-dir"
    );
    assert_eq!(
        extract_working_dir(&proj_without_dir, r#"{"cwd":"C:\\agent-cwd"}"#),
        "C:\\agent-cwd"
    );

    let fallback = extract_working_dir(&proj_without_dir, r#"{"command":"agy"}"#);
    assert!(!fallback.is_empty());
}

#[test]
fn parse_default_config_options_orders_model_first_and_skips_empty() {
    let parsed = parse_default_config_options(
        r#"{"thought_level":"medium","model":"gemini-4-neon","mode":" "}"#,
    );
    assert_eq!(
        parsed,
        vec![
            ("model".to_string(), "gemini-4-neon".to_string()),
            ("thought_level".to_string(), "medium".to_string()),
        ]
    );
    assert!(parse_default_config_options("not-json").is_empty());
}

#[test]
fn pick_allow_option_id_prefers_allow_kind_then_name() {
    let opts = vec![
        PermissionOption {
            option_id: "deny".to_string(),
            name: "Deny".to_string(),
            kind: Some("reject_once".to_string()),
        },
        PermissionOption {
            option_id: "allow_once".to_string(),
            name: "Allow".to_string(),
            kind: Some("allow_once".to_string()),
        },
    ];
    assert_eq!(pick_allow_option_id(&opts).as_deref(), Some("allow_once"));
    assert_eq!(pick_allow_option_id(&[]), None);
}

#[test]
fn shorten_session_title_caps_words_and_length() {
    assert_eq!(
        shorten_session_title("  \"Contents of Temp Live-Kill Folder\"  "),
        "Contents of Temp Live-Kill"
    );
    assert_eq!(
        shorten_session_title("hello\nsecond line ignored"),
        "hello"
    );
    assert_eq!(shorten_session_title("   "), "");
}

#[test]
fn is_default_session_title_matches_new_and_quick_chat() {
    assert!(helix_core::service::is_default_session_title("New chat"));
    assert!(helix_core::service::is_default_session_title("Quick chat"));
    assert!(!helix_core::service::is_default_session_title("Debug auth"));
}
