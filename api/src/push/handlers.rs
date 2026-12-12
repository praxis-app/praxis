use axum::{extract::State, http::StatusCode, response::Json};
use sea_orm::DatabaseConnection;
use std::sync::Arc;

use super::{
    service,
    types::{
        CreateSubscriptionRequest, DeleteSubscriptionRequest,
        PublicKeyResponse, SubscriptionStatus,
    },
};
use crate::{
    auth::{AuthenticatedUser, HasJwtSecret},
    common::AppResult,
};

#[derive(Clone, Debug)]
pub(super) struct PushState {
    database: DatabaseConnection,
    jwt_secret: Arc<str>,
}

impl PushState {
    pub(super) fn new(
        database: DatabaseConnection,
        jwt_secret: String,
    ) -> Self {
        Self {
            database,
            jwt_secret: Arc::<str>::from(jwt_secret),
        }
    }
}

impl HasJwtSecret for PushState {
    fn jwt_secret(&self) -> &str {
        &self.jwt_secret
    }
}

pub(super) async fn get_public_key() -> Json<PublicKeyResponse> {
    Json(PublicKeyResponse {
        public_key: service::public_key(),
    })
}

#[tracing::instrument(skip_all, fields(%user_id))]
pub(super) async fn create_subscription(
    State(state): State<PushState>,
    AuthenticatedUser(user_id): AuthenticatedUser,
    Json(request): Json<CreateSubscriptionRequest>,
) -> AppResult<StatusCode> {
    service::upsert_subscription(&state.database, user_id, request).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[tracing::instrument(skip_all, fields(%user_id))]
pub(super) async fn subscription_status(
    State(state): State<PushState>,
    AuthenticatedUser(user_id): AuthenticatedUser,
    Json(request): Json<CreateSubscriptionRequest>,
) -> AppResult<Json<SubscriptionStatus>> {
    let subscribed =
        service::owns_subscription(&state.database, user_id, request).await?;
    Ok(Json(SubscriptionStatus { subscribed }))
}

#[tracing::instrument(skip_all, fields(%user_id))]
pub(super) async fn delete_subscription(
    State(state): State<PushState>,
    AuthenticatedUser(user_id): AuthenticatedUser,
    Json(request): Json<DeleteSubscriptionRequest>,
) -> AppResult<StatusCode> {
    service::delete_subscription(&state.database, user_id, &request.endpoint)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
