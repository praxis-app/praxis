use axum::{
    routing::{get, post},
    Router,
};

use super::handlers::{complete_sso, get_sso_status, start_sso};
use crate::auth::handlers::AuthState;

pub(in crate::auth) fn router() -> Router<AuthState> {
    Router::new()
        .route("/auth/sso", get(get_sso_status))
        .route("/auth/sso/start", post(start_sso))
        .route("/auth/sso/complete", post(complete_sso))
}
