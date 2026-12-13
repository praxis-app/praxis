use axum::http::StatusCode;
use entity::push_subscriptions;
use sea_orm::{prelude::Uuid, ActiveValue::Set, EntityTrait};
use serde_json::{json, Value};

use super::support::{json_body, TestApp};

const SUBSCRIPTIONS_PATH: &str = "/api/push/subscriptions";
const STATUS_PATH: &str = "/api/push/subscriptions/status";
const ENDPOINT: &str = "https://fcm.googleapis.com/fcm/send/device-1";
const P256DH: &str =
    "BLn9b-VR0ca83knDNZ32dCHGyjJp-1riX9ZTN40MqV8K_LpQmLqxC_DoHvqvFXO_nGdAB4W9dogZb_sM-uV4JbY";
const AUTH: &str = "_ordMnz7uTCmrpBTeUV4Bw";
const OTHER_AUTH: &str = "AAAAAAAAAAAAAAAAAAAAAA";

struct User {
    id: Uuid,
    token: String,
}

async fn push_app() -> TestApp {
    super::config::enable_for_tests();
    TestApp::new().await
}

fn subscription(endpoint: &str, auth: &str) -> Value {
    json!({ "endpoint": endpoint, "keys": { "p256dh": P256DH, "auth": auth } })
}

async fn signup(app: &TestApp, name: &str) -> User {
    let response = app
        .post_json(
            "/api/auth/signup",
            &json!({
                "email": format!("{name}@example.com"),
                "name": name,
                "password": "correct horse battery staple",
            }),
        )
        .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let body = json_body(response).await;
    User {
        id: body["user"]["id"].as_str().unwrap().parse().unwrap(),
        token: body["access_token"].as_str().unwrap().to_owned(),
    }
}

async fn register(app: &TestApp, user: &User, body: &Value) -> StatusCode {
    app.post_json_with_bearer(SUBSCRIPTIONS_PATH, body, &user.token)
        .await
        .status()
}

async fn unregister(app: &TestApp, user: &User) -> StatusCode {
    app.delete_json_with_bearer(
        SUBSCRIPTIONS_PATH,
        &json!({ "endpoint": ENDPOINT }),
        &user.token,
    )
    .await
    .status()
}

async fn stored_subscriptions(app: &TestApp) -> Vec<push_subscriptions::Model> {
    push_subscriptions::Entity::find()
        .all(app.database())
        .await
        .unwrap()
}

#[tokio::test]
async fn invalid_subscriptions_are_rejected() {
    let app = push_app().await;
    let user = signup(&app, "person").await;
    let insecure =
        subscription("http://fcm.googleapis.com/fcm/send/device-1", AUTH);
    let bad_keys = json!({ "endpoint": ENDPOINT, "keys": { "p256dh": "not-a-key", "auth": AUTH } });

    for body in [insecure, bad_keys] {
        assert_eq!(register(&app, &user, &body).await, StatusCode::BAD_REQUEST);
    }
    assert!(stored_subscriptions(&app).await.is_empty());
}

#[tokio::test]
async fn users_cannot_delete_another_users_subscription() {
    let app = push_app().await;
    let owner = signup(&app, "owner").await;
    let other = signup(&app, "other").await;

    assert_eq!(
        register(&app, &owner, &subscription(ENDPOINT, AUTH)).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(unregister(&app, &other).await, StatusCode::NO_CONTENT);
    assert_eq!(stored_subscriptions(&app).await.len(), 1);

    assert_eq!(unregister(&app, &owner).await, StatusCode::NO_CONTENT);
    assert!(stored_subscriptions(&app).await.is_empty());
}

#[tokio::test]
async fn registering_an_existing_endpoint_moves_it_to_the_new_user() {
    let app = push_app().await;
    let first = signup(&app, "first").await;
    let second = signup(&app, "second").await;

    for user in [&first, &first, &second] {
        assert_eq!(
            register(&app, user, &subscription(ENDPOINT, AUTH)).await,
            StatusCode::NO_CONTENT
        );
    }

    let subscriptions = stored_subscriptions(&app).await;
    assert_eq!(subscriptions.len(), 1);
    assert_eq!(subscriptions[0].user_id, second.id);
}

#[tokio::test]
async fn registering_another_users_endpoint_with_different_keys_is_rejected() {
    let app = push_app().await;
    let owner = signup(&app, "owner").await;
    let other = signup(&app, "other").await;

    assert_eq!(
        register(&app, &owner, &subscription(ENDPOINT, AUTH)).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        register(&app, &other, &subscription(ENDPOINT, OTHER_AUTH)).await,
        StatusCode::CONFLICT
    );

    let subscriptions = stored_subscriptions(&app).await;
    assert_eq!(subscriptions.len(), 1);
    assert_eq!(subscriptions[0].auth, AUTH);
    assert_eq!(subscriptions[0].user_id, owner.id);
}

#[tokio::test]
async fn subscription_status_is_scoped_to_the_authenticated_owner() {
    let app = push_app().await;
    let owner = signup(&app, "owner").await;
    let other = signup(&app, "other").await;
    let current = subscription(ENDPOINT, AUTH);
    let stale = subscription(ENDPOINT, OTHER_AUTH);
    assert_eq!(
        register(&app, &owner, &current).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        app.post_json(STATUS_PATH, &current).await.status(),
        StatusCode::UNAUTHORIZED
    );

    for (user, body, expected) in [
        (&owner, &current, true),
        (&other, &current, false),
        (&owner, &stale, false),
    ] {
        let response = app
            .post_json_with_bearer(STATUS_PATH, body, &user.token)
            .await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            json_body(response).await,
            json!({ "subscribed": expected })
        );
    }
}

#[tokio::test]
async fn concurrent_registrations_respect_device_limit_and_allow_refresh() {
    let app = push_app().await;
    let user = signup(&app, "owner").await;
    let device =
        |name: &str, auth| subscription(&format!("{ENDPOINT}/{name}"), auth);
    for i in 0..4 {
        assert_eq!(
            register(&app, &user, &device(&i.to_string(), AUTH)).await,
            StatusCode::NO_CONTENT
        );
    }

    let (first, second) = (device("first", AUTH), device("second", AUTH));
    let (a, b) = tokio::join!(
        register(&app, &user, &first),
        register(&app, &user, &second)
    );
    let mut statuses = [a, b];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::NO_CONTENT, StatusCode::CONFLICT]);
    assert_eq!(
        register(&app, &user, &device("0", OTHER_AUTH)).await,
        StatusCode::NO_CONTENT
    );

    let rows = stored_subscriptions(&app).await;
    assert_eq!(rows.len(), 5);
    assert!(rows.iter().any(|row| row.auth == OTHER_AUTH));
}

#[tokio::test]
async fn anonymous_accounts_cannot_register_devices() {
    let app = push_app().await;
    let user = signup(&app, "owner").await;
    entity::users::Entity::update(entity::users::ActiveModel {
        id: Set(user.id),
        anonymous: Set(true),
        ..Default::default()
    })
    .exec(app.database())
    .await
    .unwrap();

    assert_eq!(
        register(&app, &user, &subscription(ENDPOINT, AUTH)).await,
        StatusCode::FORBIDDEN
    );
    assert!(stored_subscriptions(&app).await.is_empty());
}
