mod config;
mod handlers;
mod routes;
mod service;
mod types;

pub(crate) use config::init_from_env;
pub(crate) use routes::router;
pub(crate) use service::send_notification_pushes;
pub(crate) use types::NotificationPush;

#[cfg(test)]
#[allow(dead_code)]
mod support {
    use crate as api;
    include!("../../tests/support/mod.rs");
}

#[cfg(test)]
mod tests;
