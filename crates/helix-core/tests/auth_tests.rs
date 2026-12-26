use helix_core::auth::{
    list_paired_devices, rename_paired_device, revoke_paired_device, verify_device_token, AuthManager,
};
use helix_core::db::init_memory_db;

#[tokio::test]
async fn pairing_code_is_single_use_and_token_is_device_locked() {
    let db = init_memory_db().await.expect("init memory db");
    let auth = AuthManager::default();

    let code_info = auth.generate_pairing_code().await;
    assert_eq!(code_info.code.len(), 9); // XXXX-XXXX

    // Wrong code fails
    let bad = auth
        .pair_device(&db, "WRONG-CODE", "dev-1", "Laptop")
        .await;
    assert!(bad.is_err());

    // Valid code succeeds (case-insensitive & dash-insensitive)
    let normalized_input = code_info.code.replace('-', "").to_lowercase();
    let paired = auth
        .pair_device(&db, &normalized_input, "dev-1", "Laptop")
        .await
        .expect("pair device");
    assert_eq!(paired.device_id, "dev-1");
    assert!(!paired.token.is_empty());

    // Code is single-use
    let reused = auth
        .pair_device(&db, &code_info.code, "dev-2", "Phone")
        .await;
    assert!(reused.is_err());

    // Token verifies only for matching device_id
    assert!(verify_device_token(&db, &paired.token, "dev-1")
        .await
        .unwrap());
    assert!(!verify_device_token(&db, &paired.token, "dev-2")
        .await
        .unwrap());
    assert!(!verify_device_token(&db, "wrong-token", "dev-1")
        .await
        .unwrap());

    // Listing and revoking
    let devices = list_paired_devices(&db).await.unwrap();
    assert_eq!(devices.len(), 1);
    assert_eq!(devices[0].device_name, "Laptop");

    let renamed = rename_paired_device(&db, &devices[0].id, "  Office iPad  ")
        .await
        .unwrap();
    assert_eq!(renamed.device_name, "Office iPad");
    let devices = list_paired_devices(&db).await.unwrap();
    assert_eq!(devices[0].device_name, "Office iPad");

    let err = rename_paired_device(&db, &devices[0].id, "   ").await.unwrap_err();
    assert!(err.contains("cannot be empty"));

    revoke_paired_device(&db, &devices[0].id).await.unwrap();
    assert!(!verify_device_token(&db, &paired.token, "dev-1")
        .await
        .unwrap());
}
