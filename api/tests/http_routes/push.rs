use axum::http::StatusCode;
use entity::push_subscriptions;
use sea_orm::EntityTrait;
use serde_json::{json, Value};

use crate::support::{json_body, TestApp};

const SUBSCRIPTIONS_PATH: &str = "/api/push/subscriptions";
const ENDPOINT: &str = "https://fcm.googleapis.com/fcm/send/device-1";

fn subscription() -> Value {
    json!({
        "endpoint": ENDPOINT,
        "keys": {
            "auth": "_ordMnz7uTCmrpBTeUV4Bw",
            "p256dh": "BLn9b-VR0ca83knDNZ32dCHGyjJp-1riX9ZTN40MqV8K_LpQmLqxC_DoHvqvFXO_nGdAB4W9dogZb_sM-uV4JbY"
        }
    })
}

#[tokio::test]
async fn subscription_routes_require_authentication() {
    let app = TestApp::new().await;

    let create_response =
        app.post_json(SUBSCRIPTIONS_PATH, &subscription()).await;
    assert_eq!(create_response.status(), StatusCode::UNAUTHORIZED);

    let delete_response = app
        .delete_json_with_bearer(
            SUBSCRIPTIONS_PATH,
            &json!({ "endpoint": ENDPOINT }),
            "not-a-token",
        )
        .await;
    assert_eq!(delete_response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn disabled_push_rejects_registration() {
    let app = TestApp::new().await;
    let signup = json!({
        "email": "owner@example.com",
        "name": "owner",
        "password": "correct horse battery staple"
    });
    let response = app.post_json("/api/auth/signup", &signup).await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let user = json_body(response).await;
    let token = user["access_token"].as_str().unwrap();
    let response = app
        .post_json_with_bearer(SUBSCRIPTIONS_PATH, &subscription(), token)
        .await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(push_subscriptions::Entity::find()
        .all(app.database())
        .await
        .unwrap()
        .is_empty());
}
