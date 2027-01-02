#[allow(dead_code)]
#[path = "../support/mod.rs"]
mod support;

mod provider;

use axum::{
    body::Body,
    http::{Response, StatusCode},
};
use entity::{user_identities, users};
use openidconnect::url::Url;
use sea_orm::{
    ActiveModelTrait, EntityTrait, IntoActiveModel, PaginatorTrait, Set,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    time::{SystemTime, UNIX_EPOCH},
};

use provider::{
    sign_with_unknown_key, unsigned, CLIENT_ID, PROVIDER, REDIRECT_URL,
};
use support::{json_body, TestApp};

const PASSWORD: &str = "correct horse battery staple";

/// A login the API started, before the provider has approved it
struct StartedLogin {
    params: HashMap<String, String>,
    flow_token: String,
}

#[tokio::test]
async fn start_returns_the_provider_url_for_the_code_flow_with_pkce() {
    let app = new_app().await;

    let status = json_body(app.get("/api/auth/sso").await).await;
    assert_eq!(status["enabled"], true);

    let login = start(&app).await;
    assert_eq!(login.params["response_type"], "code");
    assert_eq!(login.params["client_id"], CLIENT_ID);
    assert_eq!(login.params["redirect_uri"], REDIRECT_URL);
    assert_eq!(login.params["scope"], "openid email profile");
    assert_eq!(login.params["code_challenge_method"], "S256");

    let other_login = start(&app).await;
    for param in ["state", "nonce", "code_challenge"] {
        assert_ne!(login.params[param], other_login.params[param]);
    }
}

#[tokio::test]
async fn first_login_creates_an_account_that_later_logins_open() {
    let app = new_app().await;

    let first = log_in(&app, maria()).await;
    assert_eq!(first["user"]["name"], "maria_lopez");
    assert_eq!(first["user"]["email"], "maria@example.com");
    assert_eq!(first["isNewUser"], true);
    assert_eq!(first["suggestedName"], "maria_lopez");
    let me = current_user(&app, &first).await;
    assert_eq!(me["serversCount"], 1);
    assert_ne!(me["permissions"]["instance"], json!([]));

    // The subject identifies the user, whatever else the provider changes
    let changed = json!({ "sub": "maria", "email": "new@example.com" });
    let second = log_in(&app, changed).await;
    assert_eq!(second["user"], first["user"]);
    assert_eq!(second["isNewUser"], false);
    assert_eq!(second["suggestedName"], Value::Null);

    let other = log_in(&app, json!({ "sub": "other" })).await;
    assert_ne!(other["user"]["id"], first["user"]["id"]);
    let me = current_user(&app, &other).await;
    assert_eq!(me["permissions"]["instance"], json!([]));
}

#[tokio::test]
async fn users_without_an_email_or_username_can_log_in() {
    let app = new_app().await;

    for claims in [
        json!({ "sub": "no-email" }),
        json!({ "sub": "empty-email", "email": "" }),
        json!({ "sub": "non-latin", "email": "", "preferred_username": "мария" }),
    ] {
        let session = log_in(&app, claims).await;
        assert_eq!(session["user"]["email"], Value::Null);
        let name = session["user"]["name"].as_str().unwrap();
        assert!(name.starts_with("user_"));
        assert_eq!(session["isNewUser"], true);
        assert_eq!(session["suggestedName"], Value::Null);
    }
}

#[tokio::test]
async fn usernames_never_come_from_an_email() {
    let app = new_app().await;

    for claims in [
        json!({ "sub": "no-username", "email": "maria@example.com" }),
        json!({ "sub": "email", "preferred_username": "maria@example.com" }),
    ] {
        let session = log_in(&app, claims).await;
        let name = session["user"]["name"].as_str().unwrap();
        assert!(name.starts_with("user_"), "{name}");
        assert_eq!(session["suggestedName"], Value::Null);
    }
}

#[tokio::test]
async fn suggested_names_fit_the_rules_for_profile_names() {
    let app = new_app().await;

    for (username, suggested_name) in
        [("Bob", "bob"), ("Maria-Fernanda.Lopez", "maria_fernanda_")]
    {
        let claims = json!({ "sub": username, "preferred_username": username });
        let session = log_in(&app, claims).await;
        assert_eq!(session["suggestedName"], suggested_name);

        let response = app
            .put_json_with_bearer(
                "/api/users/profile",
                &json!({ "name": suggested_name }),
                session["access_token"].as_str().unwrap(),
            )
            .await;
        assert!(response.status().is_success(), "{username}");
    }
}

#[tokio::test]
async fn login_never_opens_a_password_account_with_the_same_email() {
    let app = new_app().await;
    sign_up(&app, "maria@example.com").await;

    let claims = json!({
        "sub": "maria",
        "email": "Maria@example.com",
        "email_verified": true,
    });
    let response = attempt_login(&app, claims).await;

    assert_eq!(response.status(), StatusCode::CONFLICT);
    assert_eq!(count_users(&app).await, 1);
    assert_eq!(count_identities(&app).await, 0);
    let login = password_login(&app, "maria@example.com").await;
    assert_eq!(login.status(), StatusCode::OK);
}

#[tokio::test]
async fn suspended_and_deleted_users_cannot_log_in() {
    let app = new_app().await;
    log_in(&app, maria()).await;
    let user = users::Entity::find().one(app.database()).await.unwrap();
    let mut user = user.unwrap().into_active_model();

    user.locked = Set(true);
    let suspended = user.update(app.database()).await.unwrap();
    let response = attempt_login(&app, maria()).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    let body = json_body(response).await;
    assert_eq!(body["error"], "This account is suspended.");
    assert!(body.get("access_token").is_none());

    let mut user = suspended.into_active_model();
    user.email = Set(None);
    user.deleted_at = Set(Some(chrono::Utc::now().fixed_offset()));
    user.update(app.database()).await.unwrap();
    let response = attempt_login(&app, maria()).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        json_body(response).await["error"],
        "This account has been deleted."
    );
    assert_eq!(count_users(&app).await, 1);
}

#[tokio::test]
async fn invalid_id_tokens_are_rejected() {
    let app = new_app().await;
    let changes = [
        ("nonce", json!("another-nonce")),
        ("nonce", Value::Null),
        ("iss", json!("https://other.example.com")),
        ("aud", json!("another-client")),
        ("aud", json!([CLIENT_ID, "another-client"])),
        ("exp", json!(unix_timestamp() - 60)),
    ];
    for (claim, value) in changes {
        let login = start(&app).await;
        let mut claims = id_token_claims(&login, maria());
        claims[claim] = value;
        let id_token = PROVIDER.sign(&claims);
        assert_id_token_rejected(&app, &login, id_token, claim).await;
    }

    for (reason, sign) in [
        ("unknown key", sign_with_unknown_key as fn(&Value) -> String),
        ("unsigned", unsigned),
    ] {
        let login = start(&app).await;
        let id_token = sign(&id_token_claims(&login, maria()));
        assert_id_token_rejected(&app, &login, id_token, reason).await;
    }
    assert_eq!(count_users(&app).await, 0);
}

#[tokio::test]
async fn a_code_works_once_and_only_in_the_login_it_was_issued_for() {
    let app = new_app().await;

    let login = start(&app).await;
    let code = approve(&login, maria());
    let first = complete(&app, &login, &code).await;
    assert_eq!(first.status(), StatusCode::OK);
    let replay = complete(&app, &login, &code).await;
    assert_eq!(replay.status(), StatusCode::UNAUTHORIZED);

    let code = approve(&start(&app).await, maria());
    let injected = complete(&app, &start(&app).await, &code).await;
    assert_eq!(injected.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn state_and_flow_token_must_belong_to_the_same_login() {
    let app = new_app().await;
    let session = log_in(&app, maria()).await;
    let access_token = session["access_token"].as_str().unwrap();

    let mut wrong_state = start(&app).await;
    wrong_state.params = start(&app).await.params;
    let mut altered = start(&app).await;
    altered.flow_token.push('x');
    let mut access_token_as_flow = start(&app).await;
    access_token_as_flow.flow_token = access_token.to_owned();
    for login in [wrong_state, altered, access_token_as_flow] {
        let code = approve(&login, maria());
        let response = complete(&app, &login, &code).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    let flow_token = start(&app).await.flow_token;
    let response = app.get_with_bearer("/api/users/me", &flow_token).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn simultaneous_first_logins_create_one_account() {
    let app = new_app().await;
    log_in(&app, maria()).await;
    let claims = json!({ "sub": "new" });

    let (first, second) = tokio::join!(
        attempt_login(&app, claims.clone()),
        attempt_login(&app, claims.clone()),
    );

    assert!(first.status().is_success() || second.status().is_success());
    assert_eq!(count_users(&app).await, 2);
    assert_eq!(count_identities(&app).await, 2);
    log_in(&app, claims).await;
}

async fn new_app() -> TestApp {
    // The settings must be in place before the API reads them
    std::sync::LazyLock::force(&PROVIDER);
    TestApp::new().await
}

fn maria() -> Value {
    json!({
        "sub": "maria",
        "email": "maria@example.com",
        "preferred_username": "Maria.Lopez",
    })
}

async fn sign_up(app: &TestApp, email: &str) -> Value {
    let credentials =
        json!({ "email": email, "name": "Maria", "password": PASSWORD });
    let response = app.post_json("/api/auth/signup", &credentials).await;
    assert_eq!(response.status(), StatusCode::CREATED);
    json_body(response).await
}

async fn password_login(app: &TestApp, email: &str) -> Response<Body> {
    let credentials = json!({ "email": email, "password": PASSWORD });
    app.post_json("/api/auth/login", &credentials).await
}

async fn log_in(app: &TestApp, claims: Value) -> Value {
    let response = attempt_login(app, claims).await;
    assert_eq!(response.status(), StatusCode::OK);
    json_body(response).await
}

async fn attempt_login(app: &TestApp, claims: Value) -> Response<Body> {
    let login = start(app).await;
    let code = approve(&login, claims);
    complete(app, &login, &code).await
}

async fn start(app: &TestApp) -> StartedLogin {
    let response = app.post_json("/api/auth/sso/start", &json!({})).await;
    assert_eq!(response.status(), StatusCode::OK);

    let body = json_body(response).await;
    let url = Url::parse(body["authorizationUrl"].as_str().unwrap()).unwrap();
    assert!(url.as_str().starts_with(&PROVIDER.issuer));
    StartedLogin {
        params: url.query_pairs().into_owned().collect(),
        flow_token: body["flowToken"].as_str().unwrap().to_owned(),
    }
}

fn approve(login: &StartedLogin, claims: Value) -> String {
    let id_token = PROVIDER.sign(&id_token_claims(login, claims));
    PROVIDER.approve(&login.params["code_challenge"], id_token)
}

async fn complete(
    app: &TestApp,
    login: &StartedLogin,
    code: &str,
) -> Response<Body> {
    app.post_json(
        "/api/auth/sso/complete",
        &json!({
            "code": code,
            "state": login.params["state"],
            "flowToken": login.flow_token,
        }),
    )
    .await
}

fn id_token_claims(login: &StartedLogin, mut claims: Value) -> Value {
    claims["iss"] = json!(PROVIDER.issuer);
    claims["aud"] = json!(CLIENT_ID);
    claims["iat"] = json!(unix_timestamp());
    claims["exp"] = json!(unix_timestamp() + 60);
    claims["nonce"] = json!(login.params["nonce"]);
    claims
}

async fn assert_id_token_rejected(
    app: &TestApp,
    login: &StartedLogin,
    id_token: String,
    reason: &str,
) {
    let code = PROVIDER.approve(&login.params["code_challenge"], id_token);
    let response = complete(app, login, &code).await;
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{reason}");
}

async fn current_user(app: &TestApp, session: &Value) -> Value {
    let token = session["access_token"].as_str().unwrap();
    let response = app.get_with_bearer("/api/users/me", token).await;
    assert_eq!(response.status(), StatusCode::OK);
    json_body(response).await["user"].take()
}

async fn count_users(app: &TestApp) -> u64 {
    users::Entity::find().count(app.database()).await.unwrap()
}

async fn count_identities(app: &TestApp) -> u64 {
    user_identities::Entity::find()
        .count(app.database())
        .await
        .unwrap()
}

fn unix_timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
}
