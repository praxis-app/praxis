use axum::{extract::State, response::Json};

use super::{
    service::{complete_login, start_login},
    types::{CompleteSsoRequest, SsoStatusResponse, StartSsoResponse},
};
use crate::{
    auth::{
        handlers::AuthState, service::issue_access_token,
        types::SessionResponse,
    },
    common::AppResult,
};

pub(super) async fn get_sso_status(
    State(auth_state): State<AuthState>,
) -> Json<SsoStatusResponse> {
    Json(SsoStatusResponse {
        enabled: auth_state.sso_config.is_some(),
    })
}

pub(super) async fn start_sso(
    State(auth_state): State<AuthState>,
) -> AppResult<Json<StartSsoResponse>> {
    start_login(&auth_state).await.map(Json)
}

pub(super) async fn complete_sso(
    State(auth_state): State<AuthState>,
    Json(payload): Json<CompleteSsoRequest>,
) -> AppResult<Json<SessionResponse>> {
    let user = complete_login(&auth_state, payload).await?;
    let access_token = issue_access_token(&auth_state, user.id)?;

    Ok(Json(SessionResponse {
        user: Some(user.into()),
        access_token: Some(access_token),
    }))
}
