//! A small OpenID Connect provider with discovery, signing keys and a token
//! endpoint that checks PKCE. Tests approve a login by registering the ID token
//! that a code should be exchanged for

use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    routing::{get, post},
    Form, Json, Router,
};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use ring::{
    digest::{digest, SHA256},
    rand::SystemRandom,
    signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_FIXED_SIGNING},
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    env,
    sync::{Arc, LazyLock, Mutex},
    thread,
};

pub(crate) const CLIENT_ID: &str = "praxis";
pub(crate) const REDIRECT_URL: &str = "http://localhost:3000/auth/sso/callback";
const CLIENT_SECRET: &str = "provider-test-secret";
const KEY_ID: &str = "test-key";

/// Started once for the test binary, since the settings that point the API at
/// it are environment variables
pub(crate) static PROVIDER: LazyLock<Provider> = LazyLock::new(Provider::start);

#[derive(Clone)]
pub(crate) struct Provider {
    pub(crate) issuer: String,
    signing_key: Vec<u8>,
    approved_logins: Arc<Mutex<HashMap<String, ApprovedLogin>>>,
}

struct ApprovedLogin {
    pkce_challenge: String,
    id_token: String,
}

impl Provider {
    fn start() -> Self {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let provider = Self {
            issuer: format!("http://{}", listener.local_addr().unwrap()),
            signing_key: generate_signing_key(),
            approved_logins: Arc::default(),
        };

        env::set_var("OIDC_ISSUER_URL", &provider.issuer);
        env::set_var("OIDC_CLIENT_ID", CLIENT_ID);
        env::set_var("OIDC_CLIENT_SECRET", CLIENT_SECRET);
        env::set_var("OIDC_REDIRECT_URL", REDIRECT_URL);

        // Each test has its own runtime, so the provider needs one that
        // outlives them
        let router = Router::new()
            .route("/.well-known/openid-configuration", get(discovery))
            .route("/jwks", get(jwks))
            .route("/token", post(token))
            .with_state(provider.clone());
        thread::spawn(move || {
            tokio::runtime::Runtime::new().unwrap().block_on(async {
                let listener =
                    tokio::net::TcpListener::from_std(listener).unwrap();
                axum::serve(listener, router).await.unwrap();
            });
        });

        provider
    }

    pub(crate) fn sign(&self, claims: &Value) -> String {
        sign_with(&self.signing_key, claims)
    }

    /// Returns a code that can be exchanged once for the ID token
    pub(crate) fn approve(
        &self,
        pkce_challenge: &str,
        id_token: String,
    ) -> String {
        let code = uuid::Uuid::new_v4().to_string();
        self.approved_logins.lock().unwrap().insert(
            code.clone(),
            ApprovedLogin {
                pkce_challenge: pkce_challenge.to_owned(),
                id_token,
            },
        );
        code
    }
}

pub(crate) fn sign_with_unknown_key(claims: &Value) -> String {
    sign_with(&generate_signing_key(), claims)
}

pub(crate) fn unsigned(claims: &Value) -> String {
    let encode_part =
        |part: &Value| URL_SAFE_NO_PAD.encode(part.to_string().as_bytes());
    format!(
        "{}.{}.",
        encode_part(&json!({ "alg": "none" })),
        encode_part(claims)
    )
}

fn sign_with(key: &[u8], claims: &Value) -> String {
    let header = Header {
        kid: Some(KEY_ID.to_owned()),
        ..Header::new(Algorithm::ES256)
    };
    encode(&header, claims, &EncodingKey::from_ec_der(key)).unwrap()
}

fn generate_signing_key() -> Vec<u8> {
    EcdsaKeyPair::generate_pkcs8(
        &ECDSA_P256_SHA256_FIXED_SIGNING,
        &SystemRandom::new(),
    )
    .unwrap()
    .as_ref()
    .to_vec()
}

async fn discovery(State(provider): State<Provider>) -> Json<Value> {
    let issuer = provider.issuer;
    Json(json!({
        "issuer": issuer,
        "authorization_endpoint": format!("{issuer}/authorize"),
        "token_endpoint": format!("{issuer}/token"),
        "jwks_uri": format!("{issuer}/jwks"),
        "response_types_supported": ["code"],
        "subject_types_supported": ["public"],
        "id_token_signing_alg_values_supported": ["ES256"],
    }))
}

async fn jwks(State(provider): State<Provider>) -> Json<Value> {
    let key_pair = EcdsaKeyPair::from_pkcs8(
        &ECDSA_P256_SHA256_FIXED_SIGNING,
        &provider.signing_key,
        &SystemRandom::new(),
    )
    .unwrap();
    // An uncompressed point is 0x04, then x and y
    let (x, y) = key_pair.public_key().as_ref()[1..].split_at(32);
    Json(json!({
        "keys": [{
            "kty": "EC",
            "crv": "P-256",
            "kid": KEY_ID,
            "alg": "ES256",
            "use": "sig",
            "x": URL_SAFE_NO_PAD.encode(x),
            "y": URL_SAFE_NO_PAD.encode(y),
        }],
    }))
}

async fn token(
    State(provider): State<Provider>,
    headers: HeaderMap,
    Form(form): Form<HashMap<String, String>>,
) -> (StatusCode, Json<Value>) {
    let credentials = STANDARD.encode(format!("{CLIENT_ID}:{CLIENT_SECRET}"));
    let approved_login = provider
        .approved_logins
        .lock()
        .unwrap()
        .remove(&form["code"])
        .filter(|login| {
            let challenge = digest(&SHA256, form["code_verifier"].as_bytes());
            headers[header::AUTHORIZATION] == format!("Basic {credentials}")
                && form["grant_type"] == "authorization_code"
                && form["redirect_uri"] == REDIRECT_URL
                && URL_SAFE_NO_PAD.encode(challenge) == login.pkce_challenge
        });

    match approved_login {
        Some(login) => (
            StatusCode::OK,
            Json(json!({
                "access_token": "unused",
                "token_type": "Bearer",
                "id_token": login.id_token,
            })),
        ),
        None => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "invalid_grant" })),
        ),
    }
}
