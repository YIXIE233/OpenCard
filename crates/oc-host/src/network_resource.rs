use futures_util::StreamExt;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::io::AsyncWriteExt;

const MAX_RESOURCE_BYTES: u64 = 100 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_REDIRECTS: usize = 10;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkResourceProgress {
    pub url: String,
    pub received_bytes: u64,
    pub total_bytes: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkResourceDownload {
    pub content_type: Option<String>,
    pub received_bytes: u64,
}

fn validate_destination(cache_root: &str, destination: &Path) -> Result<(), String> {
    if destination.extension().and_then(|value| value.to_str()) != Some("download") {
        return Err("Network resources must download to a .download temporary file".into());
    }
    let root = PathBuf::from(cache_root)
        .canonicalize()
        .map_err(|error| format!("Could not access the OpenCard cache directory: {error}"))?;
    let parent = destination
        .parent()
        .ok_or("Network resource destination has no parent directory")?
        .canonicalize()
        .map_err(|error| format!("Could not access the cache destination directory: {error}"))?;
    if !parent.starts_with(&root) {
        return Err("Network resource destination is outside the OpenCard cache directory".into());
    }
    Ok(())
}

fn redirect_target_allowed(source_host: &str, target: &reqwest::Url) -> bool {
    target.scheme() == "https" && target.host_str() == Some(source_host)
}

fn create_client(source_url: &reqwest::Url) -> Result<reqwest::Client, String> {
    let source_host = source_url
        .host_str()
        .ok_or("Network resource URL has no host")?
        .to_owned();
    let redirect_policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            return attempt.error("too many network resource redirects");
        }
        if !redirect_target_allowed(&source_host, attempt.url()) {
            return attempt
                .error("network resource redirects must remain HTTPS on the original host");
        }
        attempt.follow()
    });
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .redirect(redirect_policy)
        .build()
        .map_err(|error| format!("Could not create network client: {error}"))
}

async fn remove_temp(path: &Path) {
    let _ = tokio::fs::remove_file(path).await;
}

pub async fn download_network_resource(
    url: String,
    destination_path: String,
    cache_root: String,
    mut on_progress: impl FnMut(NetworkResourceProgress) + Send,
) -> Result<NetworkResourceDownload, String> {
    let parsed = reqwest::Url::parse(&url)
        .map_err(|error| format!("Network resource URL is invalid: {error}"))?;
    if parsed.scheme() != "https" {
        return Err("Network resources must use HTTPS".into());
    }
    let destination = PathBuf::from(destination_path);
    validate_destination(&cache_root, &destination)?;
    remove_temp(&destination).await;
    let response = create_client(&parsed)?
        .get(parsed)
        .send()
        .await
        .map_err(|error| format!("Network resource request failed: {error}"))?;
    if !response.status().is_success() {
        remove_temp(&destination).await;
        return Err(format!(
            "Network resource request returned HTTP {}",
            response.status()
        ));
    }
    let total_bytes = response.content_length();
    if total_bytes.is_some_and(|size| size > MAX_RESOURCE_BYTES) {
        remove_temp(&destination).await;
        return Err("Network resource exceeds the 100 MiB limit".into());
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let mut stream = response.bytes_stream();
    let mut file = match tokio::fs::File::create(&destination).await {
        Ok(file) => file,
        Err(error) => {
            remove_temp(&destination).await;
            return Err(format!(
                "Could not create network resource temporary file: {error}"
            ));
        }
    };
    let mut received = 0_u64;
    on_progress(NetworkResourceProgress {
        url: url.clone(),
        received_bytes: received,
        total_bytes,
    });
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(error) => {
                drop(file);
                remove_temp(&destination).await;
                return Err(format!("Could not read network resource response: {error}"));
            }
        };
        received = received.saturating_add(chunk.len() as u64);
        if received > MAX_RESOURCE_BYTES {
            drop(file);
            remove_temp(&destination).await;
            return Err("Network resource exceeds the 100 MiB limit".into());
        }
        if let Err(error) = file.write_all(&chunk).await {
            drop(file);
            remove_temp(&destination).await;
            return Err(format!(
                "Could not write network resource temporary file: {error}"
            ));
        }
        on_progress(NetworkResourceProgress {
            url: url.clone(),
            received_bytes: received,
            total_bytes,
        });
    }
    if received == 0 {
        drop(file);
        remove_temp(&destination).await;
        return Err("Network resource response is empty".into());
    }
    if let Err(error) = file.flush().await {
        drop(file);
        remove_temp(&destination).await;
        return Err(format!(
            "Could not flush network resource temporary file: {error}"
        ));
    }
    Ok(NetworkResourceDownload {
        content_type,
        received_bytes: received,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricts_redirects_and_cache_destinations() {
        let host = "assets.example.com";
        assert!(redirect_target_allowed(
            host,
            &reqwest::Url::parse("https://assets.example.com/a").unwrap()
        ));
        assert!(!redirect_target_allowed(
            host,
            &reqwest::Url::parse("https://evil.example.com/a").unwrap()
        ));
        assert!(!redirect_target_allowed(
            host,
            &reqwest::Url::parse("http://assets.example.com/a").unwrap()
        ));
        assert_eq!(MAX_RESOURCE_BYTES, 104_857_600);
        assert_eq!(MAX_REDIRECTS, 10);
    }

    #[test]
    fn rejects_paths_outside_cache_and_non_temporary_names() {
        let root = tempfile::tempdir().unwrap();
        let inside = root.path().join("inside");
        let outside = tempfile::tempdir().unwrap();
        std::fs::create_dir(&inside).unwrap();
        assert!(
            validate_destination(
                root.path().to_str().unwrap(),
                &inside.join("image.png.download")
            )
            .is_ok()
        );
        assert!(
            validate_destination(root.path().to_str().unwrap(), &inside.join("image.png")).is_err()
        );
        assert!(
            validate_destination(
                root.path().to_str().unwrap(),
                &outside.path().join("image.download")
            )
            .is_err()
        );
    }
}
