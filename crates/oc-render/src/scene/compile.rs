use super::BindingContext;
use crate::text::rich::{RichLayoutResult, RichMode};
use oc_domain::card::{
    BlockKind, CardBlock, CardDocument, CardFace, CardFaceKey, CardInstanceRecord, CardStoredValue,
    ChildLocation, LocatedBlock, ReadAt, resolve_field, resolve_instance_layers,
};
use oc_domain::geometry::{
    AnchorPosition, CardSceneGraph, ContainerKind, FlowAlign, FlowDirection, SceneBlockInput,
    SceneChildInput, ScenePlacement, compute_scene_layout, evaluate_render_length,
};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use super::CustomBlockLimits;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CompileDiagnostic {
    CustomSourceUnavailable { block_id: String, source: String },
    CustomExpansionLimited { block_id: String, source: String },
}

#[derive(Clone, Debug)]
pub struct NodePlace {
    pub node_index: usize,
    pub location: ChildLocation,
    /// Only writable host fields have tickets. Private package fields stay read-only.
    pub fields: BTreeMap<String, ReadAt>,
    pub clips: Vec<usize>,
}

pub type PlaceMap = HashMap<String, NodePlace>;

#[derive(Clone, Debug)]
pub struct ProofData {
    pub scene: CardSceneGraph,
    pub blocks: Vec<CardBlock>,
    pub scopes: Vec<String>,
    pub places: PlaceMap,
    pub face_background: String,
    pub diagnostics: Vec<CompileDiagnostic>,
    pub text: HashMap<usize, RichLayoutResult>,
    pub mode: RichMode,
    pub(super) raw_text: HashMap<usize, String>,
}

/// Cheap immutable snapshot shared between viewport, editor and export jobs.
#[derive(Clone, Debug)]
pub struct Proof(Arc<ProofData>);

impl std::ops::Deref for Proof {
    type Target = ProofData;
    fn deref(&self) -> &ProofData {
        &self.0
    }
}

impl Proof {
    pub fn block(&self, index: usize) -> Option<&CardBlock> {
        self.blocks.get(index)
    }

    pub fn field_scope(&self, index: usize, key: &str) -> &str {
        self.places
            .get(self.blocks[index].id())
            .and_then(|p| p.fields.get(key))
            .map_or(&self.scopes[index], |at| at.scope.as_str())
    }

    /// Freeze font choices and glyph positions once, before replay at any DPI.
    pub fn prepare_text(
        mut self,
        port: &dyn crate::RenderResourcePort,
        mode: RichMode,
    ) -> Result<Self, String> {
        let mut layouts = HashMap::new();
        for &i in &self.scene.paint_order {
            let block = &self.blocks[i];
            if block.kind != BlockKind::Text {
                continue;
            }
            let rect = self.scene.nodes[i].local_rect;
            let content = if mode == RichMode::Editor {
                self.raw_text
                    .get(&i)
                    .map(String::as_str)
                    .unwrap_or_default()
            } else {
                value(block, "content")
            };
            if content.is_empty() || rect.width <= 0.0 || rect.height <= 0.0 {
                continue;
            }
            let layout = crate::painter::layout_text_block(
                block,
                content,
                rect.width as f32,
                rect.height as f32,
                port,
                self.field_scope(i, "content"),
                mode,
            )?;
            layouts.insert(i, layout);
        }
        let data = Arc::make_mut(&mut self.0);
        data.text = layouts;
        data.mode = mode;
        Ok(self)
    }
}

pub fn compile_face(face: &CardFace, width_mm: f64, height_mm: f64) -> Proof {
    compile_face_with(face, width_mm, height_mm, "project", |_, _| None, None)
}

pub fn compile_card(
    doc: &CardDocument,
    key: CardFaceKey,
    instance: Option<&CardInstanceRecord>,
) -> Proof {
    compile_card_with(
        doc,
        key,
        instance,
        "project",
        BindingContext::default(),
        |_, _| None,
    )
}

pub fn compile_card_with(
    doc: &CardDocument,
    key: CardFaceKey,
    instance: Option<&CardInstanceRecord>,
    scope: &str,
    bindings: BindingContext,
    resolve: impl FnMut(&str, &str) -> Option<(CardBlock, String)>,
) -> Proof {
    compile_card_with_limits(doc, key, instance, scope, bindings, resolve, CustomBlockLimits::default())
}

pub fn compile_card_with_limits(
    doc: &CardDocument,
    key: CardFaceKey,
    instance: Option<&CardInstanceRecord>,
    scope: &str,
    mut bindings: BindingContext,
    resolve: impl FnMut(&str, &str) -> Option<(CardBlock, String)>,
    limits: CustomBlockLimits,
) -> Proof {
    let empty = CardFace::default();
    let face = doc.faces.get(&key).unwrap_or(&empty);
    let layers = instance
        .map(|root| resolve_instance_layers(&doc.instances, root))
        .unwrap_or_default();
    bindings.document(doc, key, instance);
    let dim =
        |text: &str, default| evaluate_render_length(&bindings.expand(text, &[]), default, default);
    let size = (dim(&doc.width, 63.0), dim(&doc.height, 88.0));
    build(face, size, scope, &layers, bindings, resolve, limits)
}

/// The catalog returns a template root and its namespace. Its "publicFields"
/// object (or array of keys) declares the only host-overridable properties.
pub fn compile_face_with(
    face: &CardFace,
    width: f64,
    height: f64,
    scope: &str,
    resolve: impl FnMut(&str, &str) -> Option<(CardBlock, String)>,
    instance: Option<&CardInstanceRecord>,
) -> Proof {
    compile_face_with_limits(face, width, height, scope, resolve, instance, CustomBlockLimits::default())
}

pub fn compile_face_with_limits(
    face: &CardFace,
    width: f64,
    height: f64,
    scope: &str,
    resolve: impl FnMut(&str, &str) -> Option<(CardBlock, String)>,
    instance: Option<&CardInstanceRecord>,
    limits: CustomBlockLimits,
) -> Proof {
    let mut bindings = BindingContext::default();
    bindings.face(face, instance);
    build(
        face,
        (width, height),
        scope,
        instance.as_slice(),
        bindings,
        resolve,
        limits,
    )
}

struct Payload {
    block: CardBlock,
    scope: String,
    place: NodePlace,
    raw: Option<String>,
}

fn build(
    face: &CardFace,
    size: (f64, f64),
    scope: &str,
    layers: &[&CardInstanceRecord],
    bindings: BindingContext,
    resolve: impl FnMut(&str, &str) -> Option<(CardBlock, String)>,
    limits: CustomBlockLimits,
) -> Proof {
    let mut state = BuildState {
        resolve,
        layers,
        bindings,
        items: Vec::new(),
        stack: Vec::new(),
        diagnostics: Vec::new(),
        limits,
    };
    let roots = state.children(&face.children, scope, "", &mut Vec::new());
    let mut scene = compute_scene_layout(size.0.max(0.0), size.1.max(0.0), &roots);
    let mut blocks = Vec::new();
    let mut scopes = Vec::new();
    let mut raw_text = HashMap::new();
    let mut places = PlaceMap::new();
    // Domain flow sorts by index. Use a private ordinal rather than matching
    // potentially duplicate author IDs or assuming insertion order survived.
    for i in 0..scene.nodes.len() {
        let token = scene.nodes[i].id.parse::<usize>().expect("layout token");
        let mut p = state.items[token].take().expect("unique layout token");
        p.place.node_index = i;
        let mut ancestor = scene.nodes[i].parent_index;
        scene.nodes[i].parent_id = ancestor.map(|a| scene.nodes[a].id.clone());
        while let Some(a) = ancestor {
            if scene.nodes[a].clip {
                p.place.clips.push(a);
            }
            ancestor = scene.nodes[a].parent_index;
        }
        let mut id = p.block.id().to_owned();
        if places.contains_key(&id) {
            let base = id;
            let mut suffix = i;
            loop {
                id = format!("{base}#{suffix}");
                if !places.contains_key(&id) {
                    break;
                }
                suffix += 1;
            }
            p.block.fields.insert("id".into(), id.clone().into());
        }
        scene.nodes[i].id = id.clone();
        places.insert(id, p.place);
        if let Some(raw) = p.raw {
            raw_text.insert(i, raw);
        }
        blocks.push(p.block);
        scopes.push(p.scope);
    }
    Proof(Arc::new(ProofData {
        scene,
        blocks,
        scopes,
        places,
        raw_text,
        face_background: state.bindings.expand(&face.background, &[]),
        diagnostics: state.diagnostics,
        text: HashMap::new(),
        mode: RichMode::Print,
    }))
}

struct BuildState<'a, F> {
    resolve: F,
    layers: &'a [&'a CardInstanceRecord],
    bindings: BindingContext,
    items: Vec<Option<Payload>>,
    stack: Vec<(String, String)>,
    diagnostics: Vec<CompileDiagnostic>,
    limits: CustomBlockLimits,
}

impl<F: FnMut(&str, &str) -> Option<(CardBlock, String)>> BuildState<'_, F> {
    fn children(
        &mut self,
        children: &[LocatedBlock],
        scope: &str,
        prefix: &str,
        parents: &mut Vec<CardBlock>,
    ) -> Vec<SceneChildInput> {
        let mut output = Vec::new();
        for (n, item) in children.iter().enumerate() {
            if self.items.len() >= self.limits.max_nodes || parents.len() >= 128 {
                self.diagnostics
                    .push(CompileDiagnostic::CustomExpansionLimited {
                        block_id: item.block.id().into(),
                        source: value(&item.block, "source").into(),
                    });
                break;
            }
            let original = &item.block;
            let local = original.id().trim();
            let local = if local.is_empty() {
                format!("child-{n}")
            } else {
                local.to_owned()
            };
            let id = if prefix.is_empty() {
                local
            } else {
                format!("{prefix}/{local}")
            };
            let mut block = CardBlock {
                kind: original.kind,
                fields: original.fields.clone(),
                additional_field_definition: original.additional_field_definition.clone(),
                children: vec![],
            };
            let mut fields = BTreeMap::new();
            let mut location = item.location.clone();
            if prefix.is_empty() {
                let defaults = CardBlock::defaults(block.kind);
                for layer in self.layers {
                    if let Some(data) = layer.data.get(original.id()) {
                        for key in data
                            .keys()
                            .filter(|key| !oc_domain::card::is_non_overridable_field(key))
                        {
                            block.fields.entry(key.clone()).or_insert_with(|| "".into());
                        }
                    }
                }
                for (key, v) in &mut block.fields {
                    let default = defaults
                        .fields
                        .get(key)
                        .cloned()
                        .unwrap_or_else(|| "".into());
                    let resolved = resolve_field(
                        default,
                        original.fields.get(key).cloned(),
                        original.id(),
                        key,
                        self.layers,
                        scope,
                    );
                    *v = resolved.value;
                    fields.insert(key.clone(), resolved.at);
                }
                apply_location(&mut location, self.layers, scope);
            } else {
                let (ChildLocation::Simple { id, .. } | ChildLocation::Flow { id, .. }) =
                    &mut location;
                *id = format!("{prefix}/{id}");
            }
            let mut next_scope = scope.to_owned();
            let mut next_prefix = prefix;
            let mut children = &original.children[..];
            let owned_children;
            let mut expanded = false;
            if block.kind == BlockKind::Custom {
                let source = value(&block, "source").to_owned();
                let resolved = (self.resolve)(&source, scope);
                let key = (
                    resolved.as_ref().map_or(scope, |(_, s)| s).to_owned(),
                    source.clone(),
                );
                if self.stack.len() >= self.limits.max_depth || self.stack.contains(&key) {
                    self.diagnostics
                        .push(CompileDiagnostic::CustomExpansionLimited {
                            block_id: id.clone(),
                            source,
                        });
                    block = fallback_container(block);
                    children = &[];
                } else if let Some((mut template, namespace)) =
                    resolved.filter(|(b, _)| b.kind.is_container())
                {
                    self.stack.push(key);
                    expanded = true;
                    next_scope = namespace;
                    next_prefix = &id;
                    owned_children = std::mem::take(&mut template.children);
                    children = &owned_children;
                    let public = template.fields.remove("publicFields");
                    fields.retain(|key, _| public_key(public.as_ref(), key));
                    for (key, v) in &block.fields {
                        if public_key(public.as_ref(), key)
                            || (key == "name" && !value(&block, "name").is_empty())
                        {
                            template.fields.insert(key.clone(), v.clone());
                        }
                    }
                    block = template;
                } else {
                    self.diagnostics
                        .push(CompileDiagnostic::CustomSourceUnavailable {
                            block_id: id.clone(),
                            source,
                        });
                    block = fallback_container(block);
                    children = &[];
                }
            }
            block.fields.insert("id".into(), id.clone().into());
            let raw = (block.kind == BlockKind::Text).then(|| value(&block, "content").to_owned());
            parents.push(block);
            let mut block = parents.last().unwrap().clone();
            for (key, stored) in &mut block.fields {
                if key != "id"
                    && let CardStoredValue::String(s) = stored
                    && s.contains("{{")
                {
                    *s = self.bindings.expand(s, parents);
                }
            }
            for (_, v) in location_fields(&mut location).1 {
                *v = self.bindings.expand(v, parents);
            }
            let mut input = scene_block(&block, self.items.len());
            let placement = placement(&location);
            let place = NodePlace {
                location,
                fields,
                clips: Vec::new(),
                node_index: 0,
            };
            self.items.push(Some(Payload {
                block,
                scope: next_scope.clone(),
                place,
                raw,
            }));
            input.children = self.children(children, &next_scope, next_prefix, parents);
            parents.pop();
            if expanded {
                self.stack.pop();
            }
            output.push(SceneChildInput {
                block: input,
                placement,
            });
        }
        output
    }
}

fn public_key(public: Option<&CardStoredValue>, key: &str) -> bool {
    if oc_domain::card::is_non_overridable_field(key) {
        return false;
    }
    match public {
        Some(CardStoredValue::Object(keys)) => keys.contains_key(key),
        Some(CardStoredValue::Array(keys)) => keys
            .iter()
            .any(|k| matches!(k,CardStoredValue::String(v) if v==key)),
        _ => false,
    }
}

fn location_fields(loc: &mut ChildLocation) -> (&str, Vec<(&'static str, &mut String)>) {
    match loc {
        ChildLocation::Simple { id, x, y, anchor } => {
            (id, vec![("x", x), ("y", y), ("anchor", anchor)])
        }
        ChildLocation::Flow { id, index, align } => (id, vec![("index", index), ("align", align)]),
    }
}

fn apply_location(loc: &mut ChildLocation, layers: &[&CardInstanceRecord], scope: &str) {
    let (id, fields) = location_fields(loc);
    for (key, s) in fields {
        let default = match key {
            "align" => "start",
            "anchor" => "cc",
            _ => "0",
        };
        if let CardStoredValue::String(next) = resolve_field(
            default.into(),
            Some(s.clone().into()),
            id,
            key,
            layers,
            scope,
        )
        .value
        {
            *s = next;
        }
    }
}

fn scene_block(block: &CardBlock, token: usize) -> SceneBlockInput {
    let mut input = SceneBlockInput::new(token.to_string());
    input.width = value(block, "width").into();
    input.height = value(block, "height").into();
    input.translate_x = value(block, "translateX").into();
    input.translate_y = value(block, "translateY").into();
    input.rotation_deg = parse(value(block, "rotation"), 0.0);
    input.scale_x = parse(value(block, "scaleX"), 1.0);
    input.scale_y = parse(value(block, "scaleY"), 1.0);
    input.transform_anchor =
        AnchorPosition::from_code(value(block, "transformAnchor")).unwrap_or(AnchorPosition::Cc);
    input.visible = block.is_visible();
    input.z_index = value(block, "zIndex").parse().unwrap_or(0);
    input.clip = value(block, "clip") == "true";
    input.container = match block.kind {
        BlockKind::SimpleContainer => Some(ContainerKind::Simple),
        BlockKind::FlowContainer => Some(ContainerKind::Flow {
            direction: match value(block, "direction") {
                "rl" => FlowDirection::Rl,
                "tb" => FlowDirection::Tb,
                "bt" => FlowDirection::Bt,
                _ => FlowDirection::Lr,
            },
            gap: value(block, "gap").into(),
        }),
        _ => None,
    };
    input
}

fn placement(location: &ChildLocation) -> ScenePlacement {
    match location {
        ChildLocation::Simple { anchor, x, y, .. } => ScenePlacement::Simple {
            anchor: AnchorPosition::from_code(anchor).unwrap_or(AnchorPosition::Cc),
            x: x.clone(),
            y: y.clone(),
        },
        ChildLocation::Flow { index, align, .. } => ScenePlacement::Flow {
            index: index.parse().unwrap_or(0),
            align: match align.as_str() {
                "center" => FlowAlign::Center,
                "end" => FlowAlign::End,
                "justify" => FlowAlign::Justify,
                _ => FlowAlign::Start,
            },
        },
    }
}

fn fallback_container(mut block: CardBlock) -> CardBlock {
    block.kind = oc_domain::card::BlockKind::SimpleContainer;
    block.fields.insert(
        "type".into(),
        CardStoredValue::String("simple-container-block".into()),
    );
    block.children.clear();
    block
}

fn value<'a>(block: &'a CardBlock, key: &str) -> &'a str {
    match block.fields.get(key) {
        Some(CardStoredValue::String(value)) => value,
        _ => "",
    }
}

fn parse(value: &str, fallback: f64) -> f64 {
    value
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .unwrap_or(fallback)
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_domain::card::{BlockKind, CardBlock};

    fn child(id: &str, kind: BlockKind) -> LocatedBlock {
        let mut block = CardBlock::defaults(kind);
        block.fields.insert("id".into(), id.into());
        LocatedBlock {
            block,
            location: ChildLocation::Simple {
                id: id.into(),
                anchor: "lt".into(),
                x: "0mm".into(),
                y: "0mm".into(),
            },
        }
    }

    #[test]
    fn compiles_geometry_payload_and_order_together() {
        let face = CardFace {
            id: "f".into(),
            background: "#fff".into(),
            children: vec![child("a", BlockKind::Shape), child("b", BlockKind::Text)],
        };
        let proof = compile_face(&face, 63.0, 88.0);
        assert_eq!(proof.scene.nodes.len(), 2);
        assert_eq!(proof.blocks.len(), 2);
        assert_eq!(proof.scene.paint_order, vec![0, 1]);
        assert_eq!(proof.face_background, "#fff");
    }

    #[test]
    fn depth_cycles_emit_diagnostics_and_fallback() {
        let mut custom = child("custom", BlockKind::Custom);
        custom.block.fields.insert("source".into(), "loop".into());
        let face = CardFace {
            id: "f".into(),
            background: String::new(),
            children: vec![custom],
        };
        let proof = compile_face_with(
            &face,
            20.0,
            30.0,
            "project",
            |_, scope| {
                let mut block = CardBlock::defaults(BlockKind::SimpleContainer);
                block.fields.insert("id".into(), "inner".into());
                let mut again = child("again", BlockKind::Custom);
                again.block.fields.insert("source".into(), "loop".into());
                block.children.push(again);
                Some((block, scope.to_owned()))
            },
            None,
        );
        assert_eq!(proof.scene.nodes.len(), 2);
        assert!(
            proof
                .diagnostics
                .iter()
                .any(|d| matches!(d, CompileDiagnostic::CustomExpansionLimited { .. }))
        );
    }
}
