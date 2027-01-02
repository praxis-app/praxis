use axum::http::StatusCode;
use entity::user_identities;
use jsonwebtoken::{
    decode, encode, DecodingKey, EncodingKey, Header, Validation,
};
use openidconnect::{
    core::{
        CoreAuthenticationFlow, CoreClient, CoreIdTokenClaims,
        CoreProviderMetadata,
    },
    AuthorizationCode, CsrfToken, EndpointMaybeSet, EndpointNotSet,
    EndpointSet, Nonce, PkceCodeChallenge, PkceCodeVerifier, Scope,
};
use sea_orm::{
    prelude::Uuid, ActiveModelTrait, ColumnTrait, DatabaseConnection,
    EntityTrait, QueryFilter, Set,
};

use super::{
    config::{is_https_or_local, SsoConfig},
    types::{CompleteSsoRequest, FlowClaims, SsoLogin, StartSsoResponse},
};
use crate::{
    auth::{
        handlers::AuthState,
        service::{
            create_account, current_unix_timestamp, get_account_revocation,
            internal_error,
        },
    },
    common::{ApiError, AppResult},
    users::{self, UserRecord, NAME_MAX_LENGTH, NAME_MIN_LENGTH},
};

const FLOW_TOKEN_TTL_SECONDS: u64 = 60 * 10;

/// A client whose endpoints come from the provider's discovery document
type ProviderClient = CoreClient<
    EndpointSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointMaybeSet,
    EndpointMaybeSet,
>;

pub(super) async fn start_login(
    auth_state: &AuthState,
) -> AppResult<StartSsoResponse> {
    let config = get_config(auth_state)?;
    let client = discover_provider(config).await?;

    let (pkce_challenge, pkce_verifier) =
        PkceCodeChallenge::new_random_sha256();
    let (authorization_url, state, nonce) = client
        .authorize_url(
            CoreAuthenticationFlow::AuthorizationCode,
            CsrfToken::new_random,
            Nonce::new_random,
        )
        .add_scope(Scope::new("email".to_owned()))
        .add_scope(Scope::new("profile".to_owned()))
        .set_pkce_challenge(pkce_challenge)
        .url();

    let flow_token = encode(
        &Header::default(),
        &FlowClaims {
            state: state.into_secret(),
            nonce: nonce.secret().clone(),
            pkce_verifier: pkce_verifier.into_secret(),
            exp: current_unix_timestamp() + FLOW_TOKEN_TTL_SECONDS,
        },
        &EncodingKey::from_secret(auth_state.jwt_secret.as_bytes()),
    )
    .map_err(internal_error)?;

    Ok(StartSsoResponse {
        authorization_url: authorization_url.into(),
        flow_token,
    })
}

pub(super) async fn complete_login(
    auth_state: &AuthState,
    payload: CompleteSsoRequest,
) -> AppResult<SsoLogin> {
    let config = get_config(auth_state)?;
    let flow = decode::<FlowClaims>(
        &payload.flow_token,
        &DecodingKey::from_secret(auth_state.jwt_secret.as_bytes()),
        &Validation::default(),
    )
    .ok()
    .map(|token| token.claims)
    .filter(|flow| flow.state == payload.state)
    .ok_or_else(|| {
        ApiError::new(StatusCode::BAD_REQUEST, "Login expired. Try again.")
    })?;

    let claims = request_id_token_claims(
        config,
        payload.code,
        flow.nonce,
        flow.pkce_verifier,
    )
    .await?;

    let database = &auth_state.database;
    match find_user_id(database, &claims).await? {
        Some(user_id) => Ok(SsoLogin {
            user: get_active_user(database, user_id).await?,
            is_new_user: false,
            suggested_name: None,
        }),
        None => {
            let suggested_name = get_suggested_name(&claims);
            let name = suggested_name.clone().unwrap_or_else(generate_name);
            Ok(SsoLogin {
                user: create_sso_user(database, &claims, name).await?,
                is_new_user: true,
                suggested_name,
            })
        }
    }
}

fn get_config(auth_state: &AuthState) -> AppResult<&SsoConfig> {
    auth_state.sso_config.as_deref().ok_or_else(|| {
        ApiError::new(StatusCode::NOT_FOUND, "SSO is not enabled.")
    })
}

async fn discover_provider(config: &SsoConfig) -> AppResult<ProviderClient> {
    let metadata = CoreProviderMetadata::discover_async(
        config.issuer_url.clone(),
        &config.http_client,
    )
    .await
    .map_err(provider_unavailable)?;
    // The browser opens this one, so the HTTP client never checks it
    if !is_https_or_local(metadata.authorization_endpoint().url()) {
        return Err(provider_unavailable(
            "the authorization endpoint must use HTTPS",
        ));
    }

    Ok(CoreClient::from_provider_metadata(
        metadata,
        config.client_id.clone(),
        Some(config.client_secret.clone()),
    )
    .set_redirect_uri(config.redirect_url.clone()))
}

fn provider_unavailable(error: impl std::fmt::Display) -> ApiError {
    tracing::error!("SSO provider discovery failed: {error}");
    ApiError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "The SSO provider is unavailable. Try again later.",
    )
}

/// Exchanges the code for an ID token. Its claims are returned only once the
/// signature, issuer, audience, expiry and nonce have been verified
async fn request_id_token_claims(
    config: &SsoConfig,
    code: String,
    nonce: String,
    pkce_verifier: String,
) -> AppResult<CoreIdTokenClaims> {
    let client = discover_provider(config).await?;
    let response = client
        .exchange_code(AuthorizationCode::new(code))
        .map_err(login_failed)?
        .set_pkce_verifier(PkceCodeVerifier::new(pkce_verifier))
        .request_async(&config.http_client)
        .await
        .map_err(login_failed)?;

    let id_token = response
        .extra_fields()
        .id_token()
        .ok_or_else(|| login_failed("the provider sent no ID token"))?;
    let claims = id_token
        .claims(&client.id_token_verifier(), &Nonce::new(nonce))
        .map_err(login_failed)?;

    Ok(claims.clone())
}

async fn find_user_id(
    database: &DatabaseConnection,
    claims: &CoreIdTokenClaims,
) -> AppResult<Option<Uuid>> {
    user_identities::Entity::find()
        .filter(user_identities::Column::Issuer.eq(claims.issuer().as_str()))
        .filter(user_identities::Column::Subject.eq(claims.subject().as_str()))
        .one(database)
        .await
        .map(|identity| identity.map(|identity| identity.user_id))
        .map_err(internal_error)
}

async fn get_active_user(
    database: &DatabaseConnection,
    user_id: Uuid,
) -> AppResult<UserRecord> {
    if let Some(revocation) = get_account_revocation(database, user_id).await? {
        return Err(ApiError::new(StatusCode::UNAUTHORIZED, revocation.error));
    }

    users::get_user_by_id(database, user_id)
        .await
        .map_err(internal_error)?
        .ok_or_else(|| login_failed("the user no longer exists"))
}

/// Creates the user along with their identity. An email that another account
/// has is refused, since an email alone must never link two accounts
async fn create_sso_user(
    database: &DatabaseConnection,
    claims: &CoreIdTokenClaims,
    name: String,
) -> AppResult<UserRecord> {
    // Some providers send an empty email for users without one
    let email = claims
        .email()
        .map(|email| email.to_string())
        .filter(|email| !email.is_empty());
    let (transaction, user) =
        create_account(database, email, name, None, None).await?;

    user_identities::ActiveModel {
        id: Set(Uuid::new_v4()),
        user_id: Set(user.id),
        issuer: Set(claims.issuer().to_string()),
        subject: Set(claims.subject().to_string()),
        ..Default::default()
    }
    .insert(&transaction)
    .await
    .map_err(internal_error)?;
    transaction.commit().await.map_err(internal_error)?;

    Ok(user)
}

/// Fits the provider's username to the rules for profile names. An email is
/// never used, since the name is visible to other members
fn get_suggested_name(claims: &CoreIdTokenClaims) -> Option<String> {
    let username = claims
        .preferred_username()
        .map(|username| username.as_str())
        .filter(|username| !username.contains('@'))?;
    let name: String = username
        .to_lowercase()
        .chars()
        .filter(char::is_ascii)
        .map(|ch| match ch {
            'a'..='z' | '0'..='9' => ch,
            _ => '_',
        })
        .take(NAME_MAX_LENGTH)
        .collect();

    (name.len() >= NAME_MIN_LENGTH).then_some(name)
}

fn generate_name() -> String {
    format!("user_{}", &Uuid::new_v4().simple().to_string()[..8])
}

/// The reason is only logged, since it can describe the provider's setup
fn login_failed(error: impl std::fmt::Display) -> ApiError {
    tracing::warn!("SSO login failed: {error}");
    ApiError::new(StatusCode::UNAUTHORIZED, "Login failed. Try again.")
}
