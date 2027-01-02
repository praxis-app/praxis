use axum::{extract::State, response::Json};

use super::{
    service::{complete_login, start_login},
    types::{
        CompleteSsoRequest, CompleteSsoResponse, SsoStatusResponse,
        StartSsoResponse,
    },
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
) -> AppResult<Json<CompleteSsoResponse>> {
    let login = complete_login(&auth_state, payload).await?;
    let access_token = issue_access_token(&auth_state, login.user.id)?;

    Ok(Json(CompleteSsoResponse {
        session: SessionResponse {
            user: Some(login.user.into()),
            access_token: Some(access_token),
        },
        is_new_user: login.is_new_user,
        suggested_name: login.suggested_name,
    }))
}
