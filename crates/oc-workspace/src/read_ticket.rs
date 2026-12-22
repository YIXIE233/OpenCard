use oc_domain::card::ReadAt;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum ReadDependency {
    Source(String),
    Field(String),
    Resource(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReadRecord {
    pub dependency: ReadDependency,
    /// `None` is a negative resource lookup ticket (the resource was absent).
    pub provenance: Option<ReadAt>,
    pub found: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ReadTicket {
    pub reads: Vec<ReadRecord>,
}

impl ReadTicket {
    pub fn field(&mut self, key: impl Into<String>, provenance: ReadAt) {
        self.reads.push(ReadRecord {
            dependency: ReadDependency::Field(key.into()),
            provenance: Some(provenance),
            found: true,
        });
    }

    pub fn resource(&mut self, path: impl Into<String>, found: bool) {
        self.reads.push(ReadRecord {
            dependency: ReadDependency::Resource(path.into()),
            provenance: None,
            found,
        });
    }

    fn intersects(&self, changed: &BTreeSet<ReadDependency>) -> bool {
        self.reads.iter().any(|read| {
            changed.contains(&read.dependency)
                || read
                    .provenance
                    .as_ref()
                    .is_some_and(|at| changed.contains(&ReadDependency::Source(at.scope.clone())))
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Evaluation<V> {
    pub value: V,
    pub ticket: ReadTicket,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Recheck<K> {
    pub key: K,
    pub value_changed: bool,
}

#[derive(Clone, Debug, Default)]
pub struct ReadTicketCache<K, V> {
    entries: BTreeMap<K, Evaluation<V>>,
}

impl<K: Ord + Clone, V: PartialEq> ReadTicketCache<K, V> {
    pub fn get(&self, key: &K) -> Option<&Evaluation<V>> {
        self.entries.get(key)
    }
    pub fn len(&self) -> usize {
        self.entries.len()
    }
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
    pub fn clear(&mut self) {
        self.entries.clear();
    }

    pub fn evaluate(
        &mut self,
        key: K,
        evaluator: impl FnOnce(&K) -> Evaluation<V>,
    ) -> &Evaluation<V> {
        self.entries.insert(key.clone(), evaluator(&key));
        self.entries.get(&key).expect("evaluation just inserted")
    }

    /// Replaces provenance/read sets before comparing outputs. Equal outputs
    /// are reported to the caller as a cutoff: no fragment repaint is needed.
    pub fn invalidate(
        &mut self,
        changed: impl IntoIterator<Item = ReadDependency>,
        mut evaluator: impl FnMut(&K) -> Evaluation<V>,
    ) -> Vec<Recheck<K>> {
        let changed: BTreeSet<_> = changed.into_iter().collect();
        let affected: Vec<_> = self
            .entries
            .iter()
            .filter(|(_, cached)| cached.ticket.intersects(&changed))
            .map(|(key, _)| key.clone())
            .collect();
        affected
            .into_iter()
            .map(|key| {
                let next = evaluator(&key);
                let current = self.entries.get_mut(&key).expect("affected cache entry");
                current.ticket = next.ticket;
                let value_changed = current.value != next.value;
                if value_changed {
                    current.value = next.value
                }
                Recheck { key, value_changed }
            })
            .collect()
    }

    pub fn iter(&self) -> impl Iterator<Item = (&K, &Evaluation<V>)> {
        self.entries.iter()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_domain::card::{ReadOrigin, WriteTarget};
    use std::collections::HashMap;

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Override {
        Absent,
        Reset,
        Value(i32),
    }

    fn evaluate_model(
        key: &str,
        model: &HashMap<String, Override>,
        inheritance: &HashMap<String, String>,
        resources: &std::collections::HashSet<String>,
    ) -> Evaluation<i32> {
        let parent_id = inheritance
            .get(key)
            .map(String::as_str)
            .unwrap_or("parent-a");
        let parent_key = format!("{parent_id}:{key}");
        let child_key = format!("child:{key}");
        let parent = model
            .get(&parent_key)
            .copied()
            .unwrap_or(Override::Value(0));
        let child = model.get(&child_key).copied().unwrap_or(Override::Absent);
        let (mut value, mut source) = match parent {
            Override::Value(value) => (value, parent_id.to_owned()),
            Override::Absent | Override::Reset => (0, "default".to_owned()),
        };
        match child {
            Override::Absent => {}
            Override::Reset => {
                value = 0;
                source = "default".into();
            }
            Override::Value(next) => {
                value = next;
                source = "child".into();
            }
        }
        let mut ticket = ReadTicket::default();
        ticket.field(
            format!("inherit:{key}"),
            ReadAt {
                read_origin: ReadOrigin::Default,
                write_target: WriteTarget::Instance("child".into()),
                scope: "model".into(),
                span_id: None,
            },
        );
        ticket.field(
            parent_key,
            ReadAt {
                read_origin: if source == parent_id {
                    ReadOrigin::Blueprint
                } else {
                    ReadOrigin::Default
                },
                write_target: WriteTarget::Blueprint,
                scope: "model".into(),
                span_id: None,
            },
        );
        ticket.field(
            child_key,
            ReadAt {
                read_origin: if source == "child" {
                    ReadOrigin::Instance("child".into())
                } else {
                    ReadOrigin::Default
                },
                write_target: WriteTarget::Instance("child".into()),
                scope: "model".into(),
                span_id: None,
            },
        );
        ticket.resource(format!("icons/{key}.png"), resources.contains(key));
        Evaluation { value, ticket }
    }

    #[test]
    fn negative_resource_reads_and_same_value_provenance_refresh() {
        let model = HashMap::new();
        let inheritance = HashMap::new();
        let resources = std::collections::HashSet::new();
        let mut cache = ReadTicketCache::<String, i32>::default();
        cache.evaluate("x".to_owned(), |key| {
            evaluate_model(key, &model, &inheritance, &resources)
        });
        let changed = cache.invalidate([ReadDependency::Field("child:x".into())], |key| {
            let mut next = model.clone();
            next.insert("child:x".into(), Override::Value(0));
            evaluate_model(key, &next, &inheritance, &resources)
        });
        assert_eq!(
            changed,
            [Recheck {
                key: "x".into(),
                value_changed: false
            }]
        );
        let provenance = &cache.get(&"x".into()).unwrap().ticket.reads[2];
        assert!(matches!(
            provenance.provenance.as_ref().unwrap().read_origin,
            ReadOrigin::Instance(_)
        ));
        assert!(
            cache
                .invalidate([ReadDependency::Resource("icons/x.png".into())], |key| {
                    let mut next = resources.clone();
                    next.insert("x".into());
                    evaluate_model(key, &model, &inheritance, &next)
                })
                .len()
                == 1
        );
    }

    #[test]
    fn thousand_random_mutations_match_full_cache_cleared_evaluation() {
        let mut state = 0x7f4a_7c15_u32;
        let mut model = HashMap::<String, Override>::new();
        let mut inheritance = HashMap::<String, String>::new();
        let mut resources = std::collections::HashSet::new();
        let mut cache = ReadTicketCache::<String, i32>::default();
        let keys: Vec<_> = (0..16).map(|i| format!("field-{i}")).collect();
        for key in &keys {
            cache.evaluate(key.clone(), |key| {
                evaluate_model(key, &model, &inheritance, &resources)
            });
        }
        for _ in 0..1_000 {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let key = &keys[(state as usize >> 8) % keys.len()];
            let dependency = match state % 5 {
                0..=2 => {
                    let parent_id = if state.is_multiple_of(5) {
                        "parent-a"
                    } else {
                        "parent-b"
                    };
                    let dependency = format!("{parent_id}:{key}");
                    let value = match (state >> 1) % 4 {
                        0 => Override::Absent,
                        1 => Override::Reset,
                        _ => Override::Value(((state >> 8) % 5) as i32),
                    };
                    if value == Override::Absent {
                        model.remove(&dependency);
                    } else {
                        model.insert(dependency.clone(), value);
                    }
                    ReadDependency::Field(dependency)
                }
                3 => {
                    let dependency = format!("child:{key}");
                    let value = match (state >> 1) % 4 {
                        0 => Override::Absent,
                        1 => Override::Reset,
                        _ => Override::Value(((state >> 8) % 5) as i32),
                    };
                    if value == Override::Absent {
                        model.remove(&dependency);
                    } else {
                        model.insert(dependency.clone(), value);
                    }
                    ReadDependency::Field(dependency)
                }
                _ => {
                    if state & (1 << 8) == 0 {
                        inheritance.remove(key);
                    } else {
                        inheritance.insert(key.clone(), "parent-b".into());
                    }
                    ReadDependency::Field(format!("inherit:{key}"))
                }
            };
            if state & (1 << 12) != 0 {
                if resources.contains(key) {
                    resources.remove(key);
                } else {
                    resources.insert(key.clone());
                }
                cache.invalidate(
                    [ReadDependency::Resource(format!("icons/{key}.png"))],
                    |target| evaluate_model(target, &model, &inheritance, &resources),
                );
            }
            cache.invalidate([dependency], |target| {
                evaluate_model(target, &model, &inheritance, &resources)
            });
            for target in &keys {
                let full = evaluate_model(target, &model, &inheritance, &resources);
                assert_eq!(cache.get(target), Some(&full), "step mutation key={key}");
            }
        }
    }
}
