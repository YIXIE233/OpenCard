use super::common::*;
use crate::json_value::JsonValue as J;
use crate::project::*;

fn parse_remote(value: &J) -> Option<RemoteResources> {
    let fields = object(value)?;
    if fields
        .iter()
        .any(|(key, _)| !matches!(key.as_str(), "mode" | "allowedHosts"))
    {
        return None;
    }
    match text(value, "mode")? {
        "deny" if field(value, "allowedHosts").is_none() => Some(RemoteResources::Deny),
        "allow-all" if field(value, "allowedHosts").is_none() => Some(RemoteResources::AllowAll),
        "allowlist" => {
            let hosts = array(value, "allowedHosts")?
                .iter()
                .map(|host| string(host).map(str::to_owned))
                .collect::<Option<Vec<_>>>()?;
            normalize_remote_resources(&RemoteResources::Allowlist(hosts))
        }
        _ => None,
    }
}

fn remote_json(value: &RemoteResources) -> J {
    match value {
        RemoteResources::Deny => obj(vec![("mode", string_value("deny"))]),
        RemoteResources::AllowAll => obj(vec![("mode", string_value("allow-all"))]),
        RemoteResources::Allowlist(hosts) => obj(vec![
            ("mode", string_value("allowlist")),
            ("allowedHosts", arr(hosts.iter().cloned().map(string_value))),
        ]),
    }
}

pub fn parse_project_profile_json(text_value: &str) -> Option<ProjectProfile> {
    let value = parse_json(text_value).ok()?;
    object(&value)?;
    for key in ["name", "description", "version", "author"] {
        if field(&value, key).is_some_and(|item| string(item).is_none()) {
            return None;
        }
    }
    let mut profile = ProjectProfile::default();
    profile.name = text(&value, "name")
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    profile.description = text(&value, "description")
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    profile.version = text(&value, "version")
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    profile.author = text(&value, "author")
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    profile.cover = text(&value, "cover").and_then(normalize_project_relative_cover_path);
    profile.open_card_version = text(&value, "openCardVersion").and_then(normalize_package_version);
    if let Some(remote) = field(&value, "remoteResources") {
        profile.remote_resources = Some(parse_remote(remote)?);
    }
    normalize_project_profile(&profile)
}

pub fn serialize_project_profile_json(profile: &ProjectProfile) -> Result<String, &'static str> {
    let profile = normalize_project_profile(profile).ok_or("Invalid project profile")?;
    let mut fields = Vec::new();
    for (key, value) in [
        ("name", &profile.name),
        ("description", &profile.description),
        ("version", &profile.version),
        ("author", &profile.author),
        ("cover", &profile.cover),
    ] {
        if let Some(value) = value {
            fields.push((key, string_value(value.clone())));
        }
    }
    if let Some(value) = &profile.remote_resources {
        fields.push(("remoteResources", remote_json(value)));
    }
    if let Some(value) = &profile.open_card_version {
        fields.push(("openCardVersion", string_value(value.clone())));
    }
    Ok(pretty(&obj(fields)))
}

