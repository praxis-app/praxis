//! Login through an OpenID Connect provider. The web app starts a login, sends
//! the browser to the provider and completes the login with the code the
//! provider sends back

mod config;
mod handlers;
mod routes;
mod service;
mod types;

pub(super) use config::SsoConfig;
pub(super) use routes::router;
