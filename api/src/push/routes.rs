use axum::{
    routing::{get, post},
    Router,
};
use sea_orm::DatabaseConnection;

use super::handlers::{
    create_subscription, delete_subscription, get_public_key,
    subscription_status, PushState,
};

pub(crate) fn router(
    database: DatabaseConnection,
    jwt_secret: String,
) -> Router {
    Router::new()
        .route("/push/public-key", get(get_public_key))
        .route(
            "/push/subscriptions",
            post(create_subscription).delete(delete_subscription),
        )
        .route("/push/subscriptions/status", post(subscription_status))
        .with_state(PushState::new(database, jwt_secret))
}
