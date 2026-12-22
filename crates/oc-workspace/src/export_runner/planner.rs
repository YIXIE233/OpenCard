use crate::CommittedFreeze;
pub use oc_domain::card::CardFaceKey as ExportFace;
use oc_domain::{markup::escape_markup_text, project::*};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
    path::PathBuf,
};

type Variables = BTreeMap<String, String>;
#[derive(Clone, Debug)]
pub struct ExportOptions {
    pub profile: ExportProfile,
    /// Frozen project, profile and clock values. No wall-clock reads during a run.
    pub variables: Variables,
    pub dictionary: Variables,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            profile: create_export_profile("default".into(), "Default".into()),
            variables: Variables::new(),
            dictionary: Variables::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ExportPlanEntry {
    pub source_path: String,
    pub instance_id: Option<String>,
    pub face: ExportFace,
    pub output_path: PathBuf,
    pub copy_index: usize,
    pub bleed_mm: f64,
    pub width_mm: f64,
    pub height_mm: f64,
    pub watermark: Option<ExportWatermark>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ExportPlanError {
    MissingSource(String),
    InvalidDocument(String),
    InvalidProfile(&'static str),
    UnknownVariable(String),
    DuplicateObject(String),
    Empty,
    PaperTooSmall,
    TooManyCopies,
}
use ExportPlanError as Error;

#[derive(Clone, Debug)]
pub struct ExportPlan {
    pub(crate) revision: oc_domain::DocRev,
    pub(super) documents: BTreeMap<String, blake3::Hash>,
    pub profile: ExportProfile,
    pub entries: Vec<ExportPlanEntry>,
    pub sheets: Vec<super::Sheet>,
    pub objects: Vec<ObjectPlan>,
}

#[derive(Clone, Debug)]
pub struct ObjectPlan {
    pub output_path: PathBuf,
    pub first_face: usize,
}

pub struct ExportPlanner;

fn sanitize(text: &str, fallback: &str) -> String {
    let text = text.trim();
    let text = if text.to_ascii_lowercase().ends_with(".ocdocument") {
        &text[..text.len() - 11]
    } else {
        text
    };
    let mut s = String::new();
    let mut last = 0;
    for c in text.chars() {
        let kind = if "<>:\"/\\|?*".contains(c) || c < ' ' {
            1
        } else if c.is_whitespace() {
            2
        } else {
            0
        };
        if kind == 0 {
            s.push(c)
        } else if last != kind {
            s.push('_')
        }
        last = kind;
    }
    let s = s.trim_end_matches(['.', ' ', '_']);
    if s.is_empty() {
        fallback.into()
    } else {
        s.into()
    }
}

pub(super) fn expand(template: &str, vars: &Variables, rich: bool) -> Result<String, Error> {
    let mut rem = template;
    let mut out = String::new();
    while let Some((head, tail)) = rem.split_once("{{") {
        out.push_str(head);
        let (key, after) = tail
            .split_once("}}")
            .ok_or_else(|| Error::UnknownVariable(tail.into()))?;
        let value = vars
            .get(key.trim())
            .ok_or_else(|| Error::UnknownVariable(key.trim().into()))?;
        let text = if rich {
            escape_markup_text(value)
        } else {
            sanitize(value, "")
        };
        out.push_str(&text);
        rem = after;
    }
    out.push_str(rem);
    if let Some((_, tail)) = out.split_once("{{") {
        return Err(Error::UnknownVariable(
            tail.split("}}").next().unwrap().into(),
        ));
    }
    Ok(out)
}

fn resolve_name(raw: &str, dict: &Variables, stack: &mut Vec<String>) -> String {
    let mut rest = raw;
    let mut out = String::new();
    while let Some((prefix, tail)) = rest.split_once("{{dictionary:") {
        let Some((key, after)) = tail.split_once("}}") else {
            break;
        };
        let key = key.trim();
        out.push_str(prefix);
        if let Some(value) = dict
            .get(key)
            .filter(|_| stack.len() < 32 && !stack.iter().any(|s| s == key))
        {
            stack.push(key.into());
            out.push_str(&resolve_name(value, dict, stack));
            stack.pop();
        } else {
            out.push_str(key)
        }
        rest = after;
    }
    out + rest
}

fn scalar(vars: &mut Variables, scope: &str, item: &Value) {
    if let Some(map) = item.as_object() {
        for (key, val) in map {
            let text = match val {
                Value::String(s) if !s.is_empty() => s.clone(),
                Value::Number(n) => n.to_string(),
                _ => continue,
            };
            vars.insert(format!("{scope}:{key}"), text);
        }
    }
}

fn number(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str()?.trim().trim_end_matches("mm").parse().ok())
        .filter(|v| v.is_finite())
}

fn match_sources<'a>(
    freeze: &'a CommittedFreeze,
    patterns: &[String],
) -> Result<Vec<&'a String>, Error> {
    let mut seen = HashSet::new();
    let mut paths = vec![];
    if patterns.is_empty() {
        return Err(Error::InvalidProfile("documents-required"));
    }
    for raw in patterns {
        let mut path = raw.trim().replace('\\', "/");
        if path.is_empty()
            || path.starts_with('/')
            || path.contains(':')
            || path.split('/').any(|p| p == "..")
        {
            return Err(Error::InvalidProfile("invalid-document-path"));
        }
        if !path.to_ascii_lowercase().ends_with(".ocdocument") {
            path = format!("{}/**/*.ocdocument", path.trim_end_matches('/'))
        }
        let glob = glob::Pattern::new(&path.replace('[', "[[]"))
            .map_err(|_| Error::InvalidProfile("invalid-document-path"))?;
        let mut found = false;
        for key in freeze.sources().keys() {
            if glob.matches_with(
                key,
                glob::MatchOptions {
                    case_sensitive: false,
                    require_literal_separator: true,
                    ..Default::default()
                },
            ) {
                found = true;
                if seen.insert(key.to_lowercase()) {
                    paths.push(key)
                }
            }
        }
        if !found && !path.contains(['*', '?']) {
            return Err(Error::MissingSource(path));
        }
    }
    Ok(paths)
}

impl ExportPlanner {
    pub fn plan(
        freeze: &CommittedFreeze,
        opts: &ExportOptions,
    ) -> Result<Vec<ExportPlanEntry>, Error> {
        Ok(Self::prepare(freeze, opts)?.entries)
    }

    pub fn prepare(freeze: &CommittedFreeze, opts: &ExportOptions) -> Result<ExportPlan, Error> {
        let p = &opts.profile;
        let mut vars = opts.variables.clone();
        vars.insert("profile:name".into(), p.name.clone());
        let dir = PathBuf::from(expand(&p.output.directory, &vars, false)?);
        if dir.as_os_str().is_empty() {
            return Err(Error::InvalidProfile("output-required"));
        }
        let mut pdf_path = None;
        let mut objects = false;
        let mut use_amount = false;
        let mut ext = "png";
        let mut duplex = false;
        let (name, dpi, faces) = match &p.rule {
            ExportRule::Images {
                kind,
                format,
                file_name,
                dpi,
                faces,
                ..
            } => {
                objects = *kind == ExportImageRuleKind::Objects;
                if *format == ExportImageFormat::Jpeg {
                    ext = "jpg"
                }
                (
                    file_name,
                    *dpi,
                    if objects { ExportFaces::Both } else { *faces },
                )
            }
            ExportRule::Pdf {
                paper,
                file_name,
                dpi,
                faces,
                use_amount: copies,
            } => {
                pdf_path = Some(dir.join(format!(
                    "{}.pdf",
                    sanitize(&expand(file_name, &vars, false)?, "cards")
                )));
                use_amount = *copies;
                duplex = *faces == ExportFaces::Both && paper.duplex != PaperDuplex::None;
                (file_name, *dpi, *faces)
            }
        };
        if !dpi.is_finite() || dpi < 72. {
            return Err(Error::InvalidProfile("invalid-scale"));
        }
        if name.trim().is_empty() {
            return Err(Error::InvalidProfile("invalid-file-name"));
        }
        let faces: &[_] = match faces {
            ExportFaces::Front => &[ExportFace::Front],
            ExportFaces::Back => &[ExportFace::Back],
            ExportFaces::Both => &[ExportFace::Front, ExportFace::Back],
        };
        let mut entries = vec![];
        let mut backs = vec![];
        let mut definitions = vec![];
        let mut used = HashSet::new();
        let mut documents = BTreeMap::new();
        for path in match_sources(freeze, &p.documents)? {
            documents.insert(
                path.clone(),
                blake3::hash(freeze.sources()[path].as_bytes()),
            );
            let doc: Value = serde_json::from_slice(freeze.sources()[path].as_bytes())
                .map_err(|_| Error::InvalidDocument(path.clone()))?;
            if !doc.is_object() || doc.get("instances").is_some_and(|v| !v.is_array()) {
                return Err(Error::InvalidDocument(path.clone()));
            }
            let instances = doc["instances"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            let blueprint = if objects {
                instances.is_empty()
            } else {
                p.selection != ExportSelection::Instances
            };
            let instances = instances
                .iter()
                .filter(|_| objects || p.selection != ExportSelection::Blueprint)
                .filter(|i| i["excludeFromExport"] != "true" && i["excludeFromExport"] != true);
            let filename = path.rsplit(['/', '\\']).next().unwrap();
            let mut base = vars.clone();
            base.insert("card:name".into(), filename.into());
            scalar(&mut base, "document", &doc);
            scalar(&mut base, "card", &doc);
            base.insert("document:file".into(), filename.into());
            for instance in blueprint
                .then_some(None)
                .into_iter()
                .chain(instances.map(Some))
            {
                let mut values = base.clone();
                let mut copies = 1;
                let mut id = None;
                if let Some(i) = instance {
                    id = Some(
                        i["id"]
                            .as_str()
                            .ok_or_else(|| Error::InvalidDocument(path.clone()))?
                            .to_owned(),
                    );
                    scalar(&mut values, "card", i);
                    if let Some(s) = i["name"].as_str().filter(|s| !s.is_empty()) {
                        values.insert(
                            "card:name".into(),
                            resolve_name(s, &opts.dictionary, &mut vec![]),
                        );
                    }
                    if use_amount {
                        let n = if i["amount"].as_str().is_some_and(|s| s.trim().is_empty()) {
                            0.
                        } else {
                            number(&i["amount"]).unwrap_or(1.)
                        };
                        if n >= 0. {
                            copies = n.floor() as usize
                        }
                    }
                }
                if copies > 1_000_000
                    || entries.len() + backs.len() + copies * faces.len() > 1_000_000
                {
                    return Err(Error::TooManyCopies);
                }
                let object_dir = if objects {
                    let stem = sanitize(&expand(name, &values, false)?, "card");
                    if !used.insert(stem.to_lowercase()) {
                        return Err(Error::DuplicateObject(stem));
                    }
                    let folder = dir.join(format!("{stem}.ocobject"));
                    definitions.push(ObjectPlan {
                        output_path: folder.join("object.json"),
                        first_face: entries.len(),
                    });
                    Some(folder)
                } else {
                    None
                };
                for copy_index in 0..copies {
                    for &face in faces {
                        let key = face.as_str();
                        values.insert("face:key".into(), key.into());
                        let output_path = if let Some(pdf) = &pdf_path {
                            pdf.clone()
                        } else if let Some(folder) = &object_dir {
                            folder.join(format!("{key}.{ext}"))
                        } else {
                            let stem = sanitize(&expand(name, &values, false)?, "card");
                            let mut file = format!("{stem}.{ext}");
                            let mut suffix = 2;
                            while !used.insert(file.to_lowercase()) {
                                file = format!("{stem}_{suffix}.{ext}");
                                suffix += 1;
                            }
                            dir.join(file)
                        };
                        let watermark = if pdf_path.is_none() && p.watermark.enabled {
                            Some(ExportWatermark {
                                text: expand(&p.watermark.text, &values, true)?,
                                ..p.watermark.clone()
                            })
                        } else {
                            None
                        };
                        let entry = ExportPlanEntry {
                            source_path: path.clone(),
                            instance_id: id.clone(),
                            face,
                            output_path,
                            copy_index,
                            bleed_mm: if objects {
                                0.
                            } else {
                                number(&doc["bleed"]).unwrap_or(0.).max(0.)
                            },
                            width_mm: number(&doc["width"]).unwrap_or(63.),
                            height_mm: number(&doc["height"]).unwrap_or(88.),
                            watermark,
                        };
                        if duplex && face == ExportFace::Back {
                            backs.push(entry)
                        } else {
                            entries.push(entry)
                        }
                    }
                }
            }
        }
        if entries.is_empty() {
            return Err(Error::Empty);
        }
        let count = entries.len();
        entries.extend(backs);
        let sheets = if let ExportRule::Pdf { paper, .. } = &p.rule {
            super::impose(&entries, count, paper, &p.watermark, &vars)?
        } else {
            vec![]
        };
        Ok(ExportPlan {
            documents,
            revision: freeze.revision,
            profile: p.clone(),
            entries,
            sheets,
            objects: definitions,
        })
    }
}
