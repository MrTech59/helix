use chrono::{Duration, Utc};
use helix_core::db::init_memory_db;
use helix_core::service::{
    create_project, create_session, get_usage_report, record_turn_metric, TurnMetricInput,
};

#[tokio::test]
async fn usage_report_aggregates_and_filters_by_timeframe() {
    let db = init_memory_db().await.unwrap();
    let proj = create_project(
        &db,
        "Helix".to_string(),
        "".to_string(),
        "".to_string(),
        "".to_string(),
        None,
        None,
        None,
    )
    .await
    .unwrap();
    let s1 = create_session(
        &db,
        Some(proj.id.clone()),
        "Session One".to_string(),
        None,
    )
    .await
    .unwrap();
    let s2 = create_session(&db, None, "Session Two".to_string(), None)
        .await
        .unwrap();

    let now = Utc::now();

    // 1h ago (included in 24h, 7d, 30d, all)
    record_turn_metric(
        &db,
        TurnMetricInput {
            session_id: s1.id.clone(),
            project_id: Some(proj.id.clone()),
            agent_connection_id: Some("a1".to_string()),
            agent_name: Some("OMP".to_string()),
            model_id: Some("kimi-k2.7".to_string()),
            steps: 5,
            llm_ms: 2000,
            tool_ms: 1000,
            ttft_ms: Some(300),
            input_tokens: 1000,
            output_tokens: 400,
            cached_read_tokens: 800,
            total_tokens: 1400,
            created_at: Some((now - Duration::hours(1)).to_rfc3339()),
        },
    )
    .await
    .unwrap();

    // 3d ago (included in 7d, 30d, all)
    record_turn_metric(
        &db,
        TurnMetricInput {
            session_id: s2.id.clone(),
            project_id: None,
            agent_connection_id: Some("a2".to_string()),
            agent_name: Some("Claude Code".to_string()),
            model_id: Some("sonnet".to_string()),
            steps: 3,
            llm_ms: 1000,
            tool_ms: 500,
            ttft_ms: Some(500),
            input_tokens: 500,
            output_tokens: 200,
            cached_read_tokens: 100,
            total_tokens: 700,
            created_at: Some((now - Duration::days(3)).to_rfc3339()),
        },
    )
    .await
    .unwrap();

    // 20d ago (included in 30d, all)
    record_turn_metric(
        &db,
        TurnMetricInput {
            session_id: s1.id.clone(),
            project_id: Some(proj.id.clone()),
            agent_connection_id: Some("a1".to_string()),
            agent_name: Some("OMP".to_string()),
            model_id: Some("kimi-k2.7".to_string()),
            steps: 2,
            llm_ms: 1000,
            tool_ms: 200,
            ttft_ms: Some(400),
            input_tokens: 300,
            output_tokens: 100,
            cached_read_tokens: 0,
            total_tokens: 400,
            created_at: Some((now - Duration::days(20)).to_rfc3339()),
        },
    )
    .await
    .unwrap();

    // 60d ago (only in all)
    record_turn_metric(
        &db,
        TurnMetricInput {
            session_id: s2.id.clone(),
            project_id: None,
            agent_connection_id: Some("a2".to_string()),
            agent_name: Some("Claude Code".to_string()),
            model_id: Some("sonnet".to_string()),
            steps: 1,
            llm_ms: 500,
            tool_ms: 0,
            ttft_ms: None,
            input_tokens: 100,
            output_tokens: 50,
            cached_read_tokens: 0,
            total_tokens: 150,
            created_at: Some((now - Duration::days(60)).to_rfc3339()),
        },
    )
    .await
    .unwrap();

    let r24 = get_usage_report(&db, "24h".to_string()).await.unwrap();
    assert_eq!(r24.total_turns, 1);
    assert_eq!(r24.total_steps, 5);
    assert_eq!(r24.total_tokens, 1400);
    assert_eq!(r24.cache_hit_percent, Some(80));
    let avg_tps = r24.avg_tps.expect("avg_tps");
    assert!((avg_tps - (400.0 / 1.7)).abs() < 0.01);
    assert_eq!(r24.avg_ttft_ms, Some(300.0));

    let r7 = get_usage_report(&db, "7d".to_string()).await.unwrap();
    assert_eq!(r7.total_turns, 2);
    assert_eq!(r7.total_sessions, 2);
    assert_eq!(r7.total_tokens, 2100);
    assert_eq!(r7.by_agent.len(), 2);
    assert_eq!(r7.top_sessions[0].session_title, "Session One");
    assert_eq!(r7.top_sessions[0].project_name.as_deref(), Some("Helix"));

    let r30 = get_usage_report(&db, "30d".to_string()).await.unwrap();
    assert_eq!(r30.total_turns, 3);
    assert_eq!(r30.total_tokens, 2500);

    let r_all = get_usage_report(&db, "all".to_string()).await.unwrap();
    assert_eq!(r_all.total_turns, 4);
    assert_eq!(r_all.total_tokens, 2650);
    assert_eq!(r_all.daily.len(), 4);
}
