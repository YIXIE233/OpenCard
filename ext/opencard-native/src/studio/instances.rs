use oc_workspace::{GridCommand, InstanceEdit, Session};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Operation {
    Delete,
    Duplicate,
}

#[derive(Deserialize)]
struct Inheritance {
    id: String,
    parents: Vec<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Request {
    Instance {
        id: String,
        ids: Option<Vec<String>>,
        action: Operation,
    },
    AddInstance {
        #[serde(default)]
        parents: Vec<String>,
    },
    MoveInstances {
        ids: Vec<String>,
        before: Option<String>,
    },
    ExcludeFromExport {
        id: String,
        ids: Option<Vec<String>>,
        exclude: bool,
    },
    Amount {
        id: String,
        amount: u64,
    },
    Inherit {
        changes: Vec<Inheritance>,
    },
}

fn new_id() -> String {
    format!("instance-{}", uuid::Uuid::new_v4())
}

pub(super) fn apply(session: &mut Session, action: &Value) -> Result<(), String> {
    let request = Request::deserialize(action).map_err(|e| e.to_string())?;
    let edit = match request {
        Request::AddInstance { parents } => InstanceEdit::Create {
            id: new_id(),
            parents,
        },
        Request::Instance { id, ids, action } => {
            let ids = ids.unwrap_or_else(|| vec![id]);
            match action {
                Operation::Delete => InstanceEdit::Delete(ids),
                Operation::Duplicate => InstanceEdit::Duplicate {
                    copies: ids.iter().map(|_| new_id()).collect(),
                    ids,
                },
            }
        }
        Request::Amount { id, amount } => InstanceEdit::Amount { id, amount },
        Request::MoveInstances { ids, before } => InstanceEdit::Move { ids, before },
        Request::ExcludeFromExport { id, ids, exclude } => InstanceEdit::Exclude {
            ids: ids.unwrap_or_else(|| vec![id]),
            exclude,
        },
        Request::Inherit { changes } => {
            let commands = changes
                .into_iter()
                .map(|change| GridCommand::SetCombination {
                    card_id: change.id,
                    parent_ids: change.parents,
                })
                .collect::<Vec<_>>();
            return session
                .grid_batch(session.revision(), &commands)
                .map(|_| ())
                .map_err(|e| e.to_string());
        }
    };
    session
        .edit_instances(session.revision(), edit)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_domain::{SessionId, source::Source};
    use oc_workspace::TextAddress;
    use serde_json::json;

    #[test]
    fn summary_and_edits_share_the_export_contract() {
        let raw = r#"{"instances":[{"id":"a","excludeFromExport":"true"},{"id":"b","excludeFromExport":true}]}"#;
        let mut s = Session::new(
            SessionId("s".into()),
            1,
            TextAddress::parse("a.ocdocument").unwrap(),
            Source::from_str(raw).unwrap(),
        );
        let view: Value =
            serde_json::from_str(&super::super::summary(&s, "front").unwrap()).unwrap();
        assert_eq!(view["instances"][0]["excludeFromExport"], true);
        assert_eq!(view["instances"][1]["excludeFromExport"], true);
        let run = |s: &mut Session, req: Value| {
            super::super::edit(s, &s.revision().to_string(), &req.to_string(), &mut vec![])
        };
        assert!(run(&mut s, json!({"type":"instance","action":"typo","id":"a"})).is_err());
        assert!(run(&mut s, json!({"type":"inherit","changes":[{"id":"b","parents":["a"]},{"id":"a","parents":["b"]}]})).is_err());
        assert_eq!(s.source().as_bytes(), raw.as_bytes());
        run(
            &mut s,
            json!({"type":"excludeFromExport","id":"a","ids":["a","b"],"exclude":false}),
        )
        .unwrap();
        assert_eq!(
            s.source().as_bytes(),
            br#"{"instances":[{"id":"a"},{"id":"b"}]}"#
        );
        run(
            &mut s,
            json!({"type":"inherit","changes":[{"id":"b","parents":["a"]}]}),
        )
        .unwrap();
        run(
            &mut s,
            json!({"type":"inherit","changes":[{"id":"b","parents":[]}]}),
        )
        .unwrap();
        assert_eq!(
            s.source().as_bytes(),
            br#"{"instances":[{"id":"a"},{"id":"b"}]}"#
        );
        run(
            &mut s,
            json!({"type":"instance","action":"duplicate","id":"a"}),
        )
        .unwrap();
        let view: Value =
            serde_json::from_str(&super::super::summary(&s, "front").unwrap()).unwrap();
        assert!(
            view["instances"][1]["id"]
                .as_str()
                .unwrap()
                .starts_with("instance-")
        );
    }
}
