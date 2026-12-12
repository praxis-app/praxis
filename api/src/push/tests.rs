use axum::http::StatusCode;
use entity::push_subscriptions;
use sea_orm::EntityTrait;
use serde_json::{json, Value};

use super::support::{json_body, TestApp};

const SUBSCRIPTIONS_PATH: &str = "/api/push/subscriptions";
const ENDPOINT: &str = "https://fcm.googleapis.com/fcm/send/device-1";
const P256DH: &str =
    "BLn9b-VR0ca83knDNZ32dCHGyjJp-1riX9ZTN40MqV8K_LpQmLqxC_DoHvqvFXO_nGdAB4W9dogZb_sM-uV4JbY";
const AUTH: &str = "_ordMnz7uTCmrpBTeUV4Bw";
const OTHER_AUTH: &str = "AAAAAAAAAAAAAAAAAAAAAA";

async fn push_app() -> TestApp {
    super::config::enable_for_tests();
    TestApp::new().await
}

#[tokio::test]
async fn invalid_subscriptions_are_rejected() {
    let app = push_app().await;
    let token = signup(&app, "person@example.com").await;

    let insecure_response = app
        .post_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &subscription("http://fcm.googleapis.com/fcm/send/device-1"),
            &token,
        )
        .await;
    assert_eq!(insecure_response.status(), StatusCode::BAD_REQUEST);

    let bad_keys_response = app
        .post_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &json!({
                "endpoint": ENDPOINT,
                "keys": { "p256dh": "not-a-key", "auth": AUTH },
            }),
            &token,
        )
        .await;
    assert_eq!(bad_keys_response.status(), StatusCode::BAD_REQUEST);

    assert!(stored_subscriptions(&app).await.is_empty());
}

#[tokio::test]
async fn endpoints_outside_known_push_services_are_rejected() {
    let app = push_app().await;
    let token = signup(&app, "person@example.com").await;

    for endpoint in [
        "https://127.0.0.1/send/device-1",
        "https://localhost/send/device-1",
        "https://10.0.0.5/send/device-1",
        "https://internal.example.com/send/device-1",
        "https://fcm.googleapis.com.example.com/send/device-1",
        "https://fcm.googleapis.com:8443/fcm/send/device-1",
    ] {
        let response = app
            .post_json_with_bearer(
                SUBSCRIPTIONS_PATH,
                &subscription(endpoint),
                &token,
            )
            .await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{endpoint}");
    }

    assert!(stored_subscriptions(&app).await.is_empty());
}

#[tokio::test]
async fn users_cannot_delete_another_users_subscription() {
    let app = push_app().await;
    let owner_token = signup(&app, "owner@example.com").await;
    let other_token = signup(&app, "other@example.com").await;

    let create_response = app
        .post_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &subscription(ENDPOINT),
            &owner_token,
        )
        .await;
    assert_eq!(create_response.status(), StatusCode::NO_CONTENT);

    let delete_response = app
        .delete_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &json!({ "endpoint": ENDPOINT }),
            &other_token,
        )
        .await;
    assert_eq!(delete_response.status(), StatusCode::NO_CONTENT);
    assert_eq!(stored_subscriptions(&app).await.len(), 1);

    let owner_delete_response = app
        .delete_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &json!({ "endpoint": ENDPOINT }),
            &owner_token,
        )
        .await;
    assert_eq!(owner_delete_response.status(), StatusCode::NO_CONTENT);
    assert!(stored_subscriptions(&app).await.is_empty());
}

#[tokio::test]
async fn registering_an_existing_endpoint_moves_it_to_the_new_user() {
    let app = push_app().await;
    let first_token = signup(&app, "first@example.com").await;
    let second_token = signup(&app, "second@example.com").await;

    for token in [&first_token, &first_token, &second_token] {
        let response = app
            .post_json_with_bearer(
                SUBSCRIPTIONS_PATH,
                &subscription(ENDPOINT),
                token,
            )
            .await;
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
    }

    let subscriptions = stored_subscriptions(&app).await;
    assert_eq!(subscriptions.len(), 1);
    assert_eq!(
        subscriptions[0].user_id.to_string(),
        current_user_id(&app, &second_token).await
    );
}

#[tokio::test]
async fn registering_another_users_endpoint_with_different_keys_is_rejected() {
    let app = push_app().await;
    let owner_token = signup(&app, "owner@example.com").await;
    let other_token = signup(&app, "other@example.com").await;

    let create_response = app
        .post_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &subscription(ENDPOINT),
            &owner_token,
        )
        .await;
    assert_eq!(create_response.status(), StatusCode::NO_CONTENT);

    let takeover_response = app
        .post_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &json!({
                "endpoint": ENDPOINT,
                "keys": { "p256dh": P256DH, "auth": OTHER_AUTH },
            }),
            &other_token,
        )
        .await;
    assert_eq!(takeover_response.status(), StatusCode::CONFLICT);

    let subscriptions = stored_subscriptions(&app).await;
    assert_eq!(subscriptions.len(), 1);
    assert_eq!(subscriptions[0].auth, AUTH);
    assert_eq!(
        subscriptions[0].user_id.to_string(),
        current_user_id(&app, &owner_token).await
    );
}

fn subscription(endpoint: &str) -> Value {
    json!({
        "endpoint": endpoint,
        "keys": { "p256dh": P256DH, "auth": AUTH },
    })
}

async fn stored_subscriptions(app: &TestApp) -> Vec<push_subscriptions::Model> {
    push_subscriptions::Entity::find()
        .all(app.database())
        .await
        .unwrap()
}

async fn signup(app: &TestApp, email: &str) -> String {
    let response = app
        .post_json(
            "/api/auth/signup",
            &json!({
                "email": email,
                "name": email.split('@').next().unwrap(),
                "password": "correct horse battery staple",
            }),
        )
        .await;
    assert_eq!(response.status(), StatusCode::CREATED);

    let body = json_body(response).await;
    body["access_token"].as_str().unwrap().to_owned()
}

async fn current_user_id(app: &TestApp, token: &str) -> String {
    let response = app.get_with_bearer("/api/users/me", token).await;
    let body = json_body(response).await;
    body["user"]["id"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn subscription_status_is_scoped_to_the_authenticated_owner() {
    let app = push_app().await;
    let owner = signup(&app, "owner@example.com").await;
    let other = signup(&app, "other@example.com").await;
    let path = "/api/push/subscriptions/status";
    let data = subscription(ENDPOINT);
    let created = app
        .post_json_with_bearer(SUBSCRIPTIONS_PATH, &data, &owner)
        .await;
    assert_eq!(created.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        app.post_json(path, &data).await.status(),
        StatusCode::UNAUTHORIZED
    );
    for (token, expected) in [(&owner, true), (&other, false)] {
        let response = app.post_json_with_bearer(path, &data, token).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(json_body(response).await, json!({"subscribed": expected}));
    }
    let mut stale = data;
    stale["keys"]["auth"] = json!(OTHER_AUTH);
    let response = app.post_json_with_bearer(path, &stale, &owner).await;
    assert_eq!(json_body(response).await, json!({"subscribed": false}));
}

#[tokio::test]
async fn concurrent_registrations_respect_device_limit_and_allow_refresh() {
    let app = push_app().await;
    let token = signup(&app, "owner@example.com").await;
    for i in 0..4 {
        let response = app
            .post_json_with_bearer(
                SUBSCRIPTIONS_PATH,
                &subscription(&format!("{ENDPOINT}/{i}")),
                &token,
            )
            .await;
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
    }
    let first = subscription(&format!("{ENDPOINT}/first"));
    let second = subscription(&format!("{ENDPOINT}/second"));
    let (a, b) = tokio::join!(
        app.post_json_with_bearer(SUBSCRIPTIONS_PATH, &first, &token),
        app.post_json_with_bearer(SUBSCRIPTIONS_PATH, &second, &token)
    );
    let mut statuses = [a.status(), b.status()];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::NO_CONTENT, StatusCode::CONFLICT]);
    let mut refresh = subscription(&format!("{ENDPOINT}/0"));
    refresh["keys"]["auth"] = json!(OTHER_AUTH);
    assert_eq!(
        app.post_json_with_bearer(SUBSCRIPTIONS_PATH, &refresh, &token)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    let rows = stored_subscriptions(&app).await;
    assert_eq!(rows.len(), 5);
    assert!(rows.iter().any(|row| row.auth == OTHER_AUTH));
}

#[tokio::test]
async fn anonymous_accounts_cannot_register_devices() {
    use sea_orm::{prelude::Uuid, ActiveValue::Set};
    let app = push_app().await;
    let token = signup(&app, "owner@example.com").await;
    let id = Uuid::parse_str(&current_user_id(&app, &token).await).unwrap();
    entity::users::Entity::update(entity::users::ActiveModel {
        id: Set(id),
        anonymous: Set(true),
        ..Default::default()
    })
    .exec(app.database())
    .await
    .unwrap();
    let response = app
        .post_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &subscription(ENDPOINT),
            &token,
        )
        .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert!(stored_subscriptions(&app).await.is_empty());
}
