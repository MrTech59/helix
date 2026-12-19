use helix_core::db::init_memory_db;
use helix_core::secrets::SecretStore;
use helix_core::service;
use helix_core::worker_nodes::{
    create_worker_node, delete_project_node_mapping, delete_worker_node,
    get_local_worker_capabilities, get_worker_node, get_worker_node_token,
    list_project_node_mappings, list_worker_nodes, update_worker_node,
    upsert_project_node_mapping, UpsertProjectNodeMappingInput, UpsertWorkerNodeInput,
};

#[tokio::test]
async fn worker_node_crud_and_encrypted_token_lifecycle() {
    let db = init_memory_db().await.unwrap();
    let store = SecretStore::ephemeral();

    let created = create_worker_node(
        &db,
        &store,
        UpsertWorkerNodeInput {
            name: "Mac Mini".to_string(),
            kind: "remote_helix".to_string(),
            url: "http://100.64.0.10:7420/".to_string(),
            auth_token: Some("tok-secret-123".to_string()),
            device_id: Some("dev-1".to_string()),
            pairing_code: None,
            environment_id: None,
            max_permission_mode: None,
            labels: vec!["macOS".to_string(), " arm64 ".to_string(), "macos".to_string()],
            default_agent_connection_id: None,
            config_json: "{}".to_string(),
            enabled: true,
        },
    )
    .await
    .unwrap();

    assert_eq!(created.name, "Mac Mini");
    assert_eq!(created.url, "http://100.64.0.10:7420");
    assert!(created.has_token);
    assert_eq!(created.labels, vec!["macos", "arm64"]);

    let decrypted = get_worker_node_token(&db, &store, &created.id)
        .await
        .unwrap();
    assert_eq!(decrypted.as_deref(), Some("tok-secret-123"));

    // Updating without providing a new token preserves the existing encrypted token.
    let updated = update_worker_node(
        &db,
        &store,
        &created.id,
        UpsertWorkerNodeInput {
            name: "Mac Mini M4".to_string(),
            kind: "remote_helix".to_string(),
            url: "http://100.64.0.10:7420".to_string(),
            auth_token: None,
            device_id: None,
            pairing_code: None,
            environment_id: None,
            max_permission_mode: None,
            labels: vec!["macos".to_string(), "xcode".to_string()],
            default_agent_connection_id: Some("remote-ag-1".to_string()),
            config_json: r#"{"maxConcurrency":2}"#.to_string(),
            enabled: true,
        },
    )
    .await
    .unwrap();

    assert_eq!(updated.name, "Mac Mini M4");
    assert!(updated.has_token);
    assert_eq!(updated.default_agent_connection_id.as_deref(), Some("remote-ag-1"));
    assert_eq!(
        get_worker_node_token(&db, &store, &created.id)
            .await
            .unwrap()
            .as_deref(),
        Some("tok-secret-123")
    );

    let list = list_worker_nodes(&db).await.unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, created.id);

    delete_worker_node(&db, &created.id).await.unwrap();
    assert!(list_worker_nodes(&db).await.unwrap().is_empty());
    assert!(get_worker_node(&db, &created.id).await.is_err());
}

#[tokio::test]
async fn project_node_mappings_upsert_and_cascade_delete() {
    let db = init_memory_db().await.unwrap();
    let store = SecretStore::ephemeral();

    let project = service::create_project(
        &db,
        "Helix".to_string(),
        "".to_string(),
        "".to_string(),
        "C:\\dev\\helix-acp".to_string(),
        None,
        None,
        None,
    )
    .await
    .unwrap();

    let node = create_worker_node(
        &db,
        &store,
        UpsertWorkerNodeInput {
            name: "Ubuntu CI".to_string(),
            kind: "remote_helix".to_string(),
            url: "http://100.64.0.11:7420".to_string(),
            auth_token: Some("tok-ubuntu".to_string()),
            device_id: Some("dev-ubuntu".to_string()),
            pairing_code: None,
            environment_id: None,
            max_permission_mode: None,
            labels: vec!["linux".to_string()],
            default_agent_connection_id: None,
            config_json: "{}".to_string(),
            enabled: true,
        },
    )
    .await
    .unwrap();

    let m1 = upsert_project_node_mapping(
        &db,
        UpsertProjectNodeMappingInput {
            project_id: project.id.clone(),
            node_id: node.id.clone(),
            remote_working_dir: "/home/dev/helix-acp".to_string(),
            sync_strategy: "git_remote".to_string(),
            remote_agent_connection_id: None,
        },
    )
    .await
    .unwrap();
    assert_eq!(m1.remote_working_dir, "/home/dev/helix-acp");
    assert_eq!(m1.sync_strategy, "git_remote");

    // Upserting the same (project_id, node_id) updates in place.
    let m2 = upsert_project_node_mapping(
        &db,
        UpsertProjectNodeMappingInput {
            project_id: project.id.clone(),
            node_id: node.id.clone(),
            remote_working_dir: "/srv/helix-acp".to_string(),
            sync_strategy: "git_bundle".to_string(),
            remote_agent_connection_id: Some("ag-linux".to_string()),
        },
    )
    .await
    .unwrap();
    assert_eq!(m2.id, m1.id);
    assert_eq!(m2.remote_working_dir, "/srv/helix-acp");
    assert_eq!(m2.sync_strategy, "git_bundle");

    let by_node = list_project_node_mappings(&db, None, Some(&node.id))
        .await
        .unwrap();
    assert_eq!(by_node.len(), 1);

    delete_project_node_mapping(&db, &m2.id).await.unwrap();
    assert!(list_project_node_mappings(&db, Some(&project.id), None)
        .await
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn local_worker_capabilities_reports_os_and_agents() {
    let db = init_memory_db().await.unwrap();
    service::create_agent_connection(
        &db,
        "Claude Code".to_string(),
        "stdio".to_string(),
        r#"{"command":"claude"}"#.to_string(),
        None,
    )
    .await
    .unwrap();

    let caps = get_local_worker_capabilities(&db).await.unwrap();
    assert_eq!(caps.os, std::env::consts::OS);
    assert_eq!(caps.arch, std::env::consts::ARCH);
    assert_eq!(caps.agents.len(), 1);
    assert_eq!(caps.agents[0].name, "Claude Code");
}
