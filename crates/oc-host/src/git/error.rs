use git2::{ErrorClass, ErrorCode};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum GitErrorKind {
    NotInitialized,
    AlreadyInitialized,
    InvalidProjectRoot,
    PathOutsideProject,
    NotFound,
    AlreadyExists,
    AuthenticationRequired,
    Conflict,
    Locked,
    InvalidInput,
    NonFastForward,
    Network,
    Git,
    Io,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitServiceError {
    pub kind: GitErrorKind,
    pub message: String,
    pub retryable: bool,
    pub authentication_required: bool,
}

impl GitServiceError {
    pub(crate) fn new(kind: GitErrorKind, message: impl Into<String>) -> Self {
        let authentication_required = kind == GitErrorKind::AuthenticationRequired;
        let retryable = matches!(kind, GitErrorKind::Locked | GitErrorKind::Network);
        Self {
            kind,
            message: message.into(),
            retryable,
            authentication_required,
        }
    }

    pub(crate) fn from_git(error: git2::Error) -> Self {
        let kind = match error.code() {
            ErrorCode::Auth | ErrorCode::Certificate => GitErrorKind::AuthenticationRequired,
            ErrorCode::NotFound | ErrorCode::UnbornBranch => GitErrorKind::NotFound,
            ErrorCode::Exists => GitErrorKind::AlreadyExists,
            ErrorCode::Conflict | ErrorCode::MergeConflict => GitErrorKind::Conflict,
            ErrorCode::Locked => GitErrorKind::Locked,
            ErrorCode::InvalidSpec | ErrorCode::Ambiguous => GitErrorKind::InvalidInput,
            ErrorCode::NotFastForward => GitErrorKind::NonFastForward,
            _ if matches!(
                error.class(),
                ErrorClass::Net | ErrorClass::Http | ErrorClass::Ssh
            ) =>
            {
                GitErrorKind::Network
            }
            _ => GitErrorKind::Git,
        };
        Self::new(kind, error.message())
    }

    pub(crate) fn from_io(error: std::io::Error) -> Self {
        Self::new(GitErrorKind::Io, error.to_string())
    }
}

pub type GitServiceResult<T> = Result<T, GitServiceError>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommandResult<T> {
    pub ok: bool,
    pub value: Option<T>,
    pub error: Option<GitServiceError>,
    pub retryable: bool,
    pub authentication_required: bool,
    pub conflicted: bool,
    pub continuable: bool,
    pub abortable: bool,
}

impl<T> From<GitServiceResult<T>> for GitCommandResult<T> {
    fn from(result: GitServiceResult<T>) -> Self {
        match result {
            Ok(value) => Self {
                ok: true,
                value: Some(value),
                error: None,
                retryable: false,
                authentication_required: false,
                conflicted: false,
                continuable: false,
                abortable: false,
            },
            Err(error) => {
                let conflicted = error.kind == GitErrorKind::Conflict;
                Self {
                    ok: false,
                    value: None,
                    retryable: error.retryable,
                    authentication_required: error.authentication_required,
                    conflicted,
                    continuable: conflicted,
                    abortable: conflicted,
                    error: Some(error),
                }
            }
        }
    }
}

pub(crate) fn command_result_with_conflicts<T>(
    result: GitServiceResult<T>,
    has_conflicts: impl FnOnce(&T) -> bool,
) -> GitCommandResult<T> {
    let mut response: GitCommandResult<T> = result.into();
    if response.value.as_ref().is_some_and(has_conflicts) {
        response.conflicted = true;
        response.continuable = true;
        response.abortable = true;
    }
    response
}
