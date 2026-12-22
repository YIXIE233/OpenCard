//! Canvas-style 2D geometry ported from card-rendering/geometry
//! (matrix2d, lengthMath, anchor, sceneLayout, hitTest).
//! Scene layout is a flat arena: block payloads stay with the caller;
//! only the geometric inputs/outputs of upstream scene layout live here.
use std::collections::HashMap;

pub type Matrix2D = [f64; 6];
pub const SINGULAR_EPSILON: f64 = 1e-12;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point2D { pub x: f64, pub y: f64 }
impl Point2D { pub const fn new(x: f64, y: f64) -> Self { Self { x, y } } }

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect2D { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SceneSize { pub width: f64, pub height: f64 }

pub const fn identity_matrix() -> Matrix2D { [1.0, 0.0, 0.0, 1.0, 0.0, 0.0] }

/// Returns `a . b`: applies `b` first, then `a`.
pub fn multiply_matrix(a: Matrix2D, b: Matrix2D) -> Matrix2D {
    [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3],
     a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
}

/// Singular matrices (zero scale) fall back to identity instead of spreading NaN.
pub fn invert_matrix(m: Matrix2D) -> Matrix2D {
    let det = m[0] * m[3] - m[1] * m[2];
    if det.abs() < SINGULAR_EPSILON { return identity_matrix(); }
    [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
     (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]
}

pub fn transform_point(m: Matrix2D, pt: Point2D) -> Point2D {
    Point2D::new(m[0] * pt.x + m[2] * pt.y + m[4], m[1] * pt.x + m[3] * pt.y + m[5])
}
/// Linear part only (ignores translation), for transforming displacement vectors.
pub fn transform_vector(m: Matrix2D, v: Point2D) -> Point2D {
    Point2D::new(m[0] * v.x + m[2] * v.y, m[1] * v.x + m[3] * v.y)
}
pub const fn translation_matrix(x: f64, y: f64) -> Matrix2D { [1.0, 0.0, 0.0, 1.0, x, y] }
/// Rotation in degrees (Canvas direction: clockwise for positive angles).
pub fn rotation_matrix(deg: f64) -> Matrix2D {
    let (sin, cos) = (deg * std::f64::consts::PI / 180.0).sin_cos();
    [cos, sin, -sin, cos, 0.0, 0.0]
}
pub const fn scale_matrix(sx: f64, sy: f64) -> Matrix2D { [sx, 0.0, 0.0, sy, 0.0, 0.0] }

/// Evaluates a card length expression: bare numbers are mm; units `mm`, `cm`,
/// `in`, `pt`, `%` (of `parent_span`); ops `+ - * / ( )`, unary, optional
/// `calc(...)`. Syntax error, unknown unit, trailing text, empty input, or
/// division by zero yields `fallback`.
pub fn evaluate_render_length(expr: &str, parent_span: f64, fallback: f64) -> f64 {
    let mut parser = LengthParser::new(expr, parent_span);
    match parser.parse() { Some(v) if v.is_finite() => v, _ => fallback }
}

struct LengthParser { src: Vec<char>, pos: usize, span: f64, failed: bool }
impl LengthParser {
    fn new(src: &str, span: f64) -> Self { Self { src: src.chars().collect(), pos: 0, span, failed: false } }
    fn parse(&mut self) -> Option<f64> {
        self.skip_space();
        if self.pos >= self.src.len() { return None; }
        let value = self.expression(); self.skip_space();
        if self.failed || self.pos < self.src.len() { None } else { Some(value) }
    }
    fn skip_space(&mut self) { while self.pos < self.src.len() && self.src[self.pos].is_whitespace() { self.pos += 1; } }
    fn peek(&mut self) -> Option<char> { self.skip_space(); self.src.get(self.pos).copied() }
    fn expression(&mut self) -> f64 {
        let mut value = self.term();
        loop { match self.peek() {
            Some(op @ ('+' | '-')) => { self.pos += 1; let rhs = self.term(); value = if op == '+' { value + rhs } else { value - rhs }; }
            _ => return value,
        } }
    }
    fn term(&mut self) -> f64 {
        let mut value = self.unary();
        loop { match self.peek() {
            Some(op @ ('*' | '/')) => {
                self.pos += 1; let rhs = self.unary();
                if op == '/' && rhs == 0.0 { self.failed = true; }
                value = if op == '*' { value * rhs } else { value / rhs };
            }
            _ => return value,
        } }
    }
    fn unary(&mut self) -> f64 {
        match self.peek() {
            Some('-') => { self.pos += 1; -self.unary() }
            Some('+') => { self.pos += 1; self.unary() }
            _ => self.primary(),
        }
    }
    fn calc_body_start(&self) -> Option<usize> {
        if self.pos + 4 > self.src.len() { return None; }
        let head: String = self.src[self.pos..self.pos + 4].iter().collect();
        if !head.eq_ignore_ascii_case("calc") { return None; }
        let mut i = self.pos + 4;
        while i < self.src.len() && self.src[i].is_whitespace() { i += 1; }
        if self.src.get(i) == Some(&'(') { Some(i + 1) } else { None }
    }
    fn starts_with_unit(&self, unit: &str) -> bool {
        let end = self.pos + unit.len();
        if end > self.src.len() { return false; }
        let head: String = self.src[self.pos..end].iter().collect();
        head.eq_ignore_ascii_case(unit) && self.src.get(end).map_or(true, |c| !c.is_ascii_alphabetic())
    }
    fn primary(&mut self) -> f64 {
        match self.peek() {
            Some('(') => { self.pos += 1; return self.group(); }
            Some(_) if self.calc_body_start().is_some() => { self.pos = self.calc_body_start().unwrap(); return self.group(); }
            _ => {}
        }
        let start = self.pos;
        if self.src.get(self.pos) == Some(&'.') {
            self.pos += 1;
            let digits = self.take_digits();
            if digits == 0 { self.failed = true; return 0.0; }
        } else {
            if self.take_digits() == 0 { self.failed = true; return 0.0; }
            if self.src.get(self.pos) == Some(&'.') { self.pos += 1; self.take_digits(); }
        }
        let value: f64 = self.src[start..self.pos].iter().collect::<String>().parse().unwrap_or(0.0);
        if self.src.get(self.pos) == Some(&'%') { self.pos += 1; return value * self.span / 100.0; }
        for (unit, factor) in [("mm", 1.0), ("cm", 10.0), ("in", 25.4), ("pt", 25.4 / 72.0)] {
            if self.starts_with_unit(unit) { self.pos += unit.len(); return value * factor; }
        }
        if self.src.get(self.pos).is_some_and(|c| c.is_ascii_alphabetic()) { self.failed = true; }
        value
    }
    fn take_digits(&mut self) -> usize {
        let from = self.pos;
        while self.pos < self.src.len() && self.src[self.pos].is_ascii_digit() { self.pos += 1; }
        self.pos - from
    }
    fn group(&mut self) -> f64 {
        let value = self.expression();
        if self.peek() == Some(')') { self.pos += 1; } else { self.failed = true; }
        value
    }
}

/// Nine-grid anchor: first char horizontal, second vertical.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum AnchorPosition { Lt, Ct, Rt, Lc, #[default] Cc, Rc, Lb, Cb, Rb }
impl AnchorPosition {
    pub const fn as_code(self) -> &'static str {
        match self { Self::Lt => "lt", Self::Ct => "ct", Self::Rt => "rt", Self::Lc => "lc",
                     Self::Cc => "cc", Self::Rc => "rc", Self::Lb => "lb", Self::Cb => "cb", Self::Rb => "rb" }
    }
    pub fn from_code(code: &str) -> Option<Self> {
        match code.trim().to_ascii_lowercase().as_str() {
            "lt" => Some(Self::Lt), "ct" => Some(Self::Ct), "rt" => Some(Self::Rt),
            "lc" => Some(Self::Lc), "cc" => Some(Self::Cc), "rc" => Some(Self::Rc),
            "lb" => Some(Self::Lb), "cb" => Some(Self::Cb), "rb" => Some(Self::Rb), _ => None,
        }
    }
    pub const fn fractions(self) -> AnchorFractions { anchor_fractions(self) }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AnchorFractions { pub fx: f64, pub fy: f64 }
/// 0 = start edge, 0.5 = center, 1 = end edge.
pub const fn anchor_fractions(anchor: AnchorPosition) -> AnchorFractions {
    let fx = match anchor { AnchorPosition::Lt | AnchorPosition::Lc | AnchorPosition::Lb => 0.0,
                            AnchorPosition::Rt | AnchorPosition::Rc | AnchorPosition::Rb => 1.0, _ => 0.5 };
    let fy = match anchor { AnchorPosition::Lt | AnchorPosition::Ct | AnchorPosition::Rt => 0.0,
                            AnchorPosition::Lb | AnchorPosition::Cb | AnchorPosition::Rb => 1.0, _ => 0.5 };
    AnchorFractions { fx, fy }
}
/// Lenient upstream char checks: `l`->0, `r`->1, else 0.5; `t`->0, `b`->1, else 0.5.
pub fn anchor_fractions_str(anchor: &str) -> AnchorFractions {
    let mut chars = anchor.chars(); let h = chars.next(); let v = chars.next();
    AnchorFractions { fx: if h == Some('l') { 0.0 } else if h == Some('r') { 1.0 } else { 0.5 },
                      fy: if v == Some('t') { 0.0 } else if v == Some('b') { 1.0 } else { 0.5 } }
}
/// Offset -> parent-local position: far-edge anchors accumulate inward.
pub fn offset_to_position(fraction: f64, offset: f64, size: f64, parent_span: f64) -> f64 {
    if fraction == 0.0 { offset } else if fraction == 1.0 { parent_span - size - offset } else { (parent_span - size) / 2.0 + offset }
}
/// Inverse of `offset_to_position`.
pub fn position_to_offset(fraction: f64, position: f64, size: f64, parent_span: f64) -> f64 {
    if fraction == 0.0 { position } else if fraction == 1.0 { parent_span - size - position } else { position - (parent_span - size) / 2.0 }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FlowDirection { Lr, Rl, Tb, Bt }
impl FlowDirection {
    pub const fn is_vertical(self) -> bool { matches!(self, Self::Tb | Self::Bt) }
    pub const fn is_reversed(self) -> bool { matches!(self, Self::Rl | Self::Bt) }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FlowAlign { Start, Center, End, Justify }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ResizeHandleDirection { Lt, Rt, Lb, Rb, L, R, T, B }
impl ResizeHandleDirection {
    pub const fn axes(self) -> (i32, i32) {
        match self { Self::Lt => (-1, -1), Self::Rt => (1, -1), Self::Lb => (-1, 1), Self::Rb => (1, 1),
                     Self::L => (-1, 0), Self::R => (1, 0), Self::T => (0, -1), Self::B => (0, 1) }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub enum ContainerKind {
    Simple,
    Flow { direction: FlowDirection, gap: String },
    /// Custom block: single content child at (0, 0), sized against the block.
    CustomContent,
}
#[derive(Clone, Debug, PartialEq)]
pub enum ScenePlacement {
    Simple { anchor: AnchorPosition, x: String, y: String },
    Flow { index: i64, align: FlowAlign },
    Content,
}
/// Geometric inputs of one block; `children` follow the container placement rule.
#[derive(Clone, Debug)]
pub struct SceneBlockInput {
    pub id: String, pub width: String, pub height: String, pub translate_x: String, pub translate_y: String,
    pub rotation_deg: f64, pub scale_x: f64, pub scale_y: f64, pub transform_anchor: AnchorPosition,
    pub visible: bool, pub z_index: i64, pub clip: bool, pub container: Option<ContainerKind>, pub children: Vec<SceneChildInput>,
}
impl SceneBlockInput {
    pub fn new(id: impl Into<String>) -> Self {
        Self { id: id.into(), width: String::new(), height: String::new(), translate_x: String::new(), translate_y: String::new(),
               rotation_deg: 0.0, scale_x: 1.0, scale_y: 1.0, transform_anchor: AnchorPosition::Cc, visible: true, z_index: 0,
               clip: false, container: None, children: Vec::new() }
    }
}
#[derive(Clone, Debug)]
pub struct SceneChildInput { pub block: SceneBlockInput, pub placement: ScenePlacement }
/// One laid-out node (flat arena; upstream `block` becomes stored geometric
/// inputs, upstream `children` objects become indices).
#[derive(Clone, Debug)]
pub struct SceneNodeLayout {
    pub id: String, pub parent_index: Option<usize>, pub parent_id: Option<String>, pub children: Vec<usize>,
    pub local_rect: Rect2D, pub local_matrix: Matrix2D, pub world_matrix: Matrix2D, pub inverse_world_matrix: Matrix2D,
    pub parent_world_matrix: Matrix2D, pub inverse_parent_world_matrix: Matrix2D,
    pub obb_corners: [Point2D; 4], pub world_aabb: Rect2D, pub transform_center: Point2D, pub world_rotation_deg: f64,
    pub clip: bool, pub z_index: i64, pub visible: bool, pub transform_anchor: AnchorPosition,
    pub translate_x: String, pub translate_y: String, pub parent_size: SceneSize,
}
#[derive(Clone, Debug, Default)]
pub struct CardSceneGraph {
    pub width: f64, pub height: f64, pub nodes: Vec<SceneNodeLayout>, pub root_indices: Vec<usize>,
    /// Pre-order, siblings stable-sorted by z_index ascending, visible only.
    pub paint_order: Vec<usize>,
}
impl CardSceneGraph {
    pub fn node_by_id(&self, id: &str) -> Option<&SceneNodeLayout> { self.nodes.iter().find(|n| n.id == id) }
    pub fn node_index(&self, id: &str) -> Option<usize> { self.nodes.iter().position(|n| n.id == id) }
    pub fn hit_test(&self, world_point: Point2D) -> Option<&SceneNodeLayout> { hit_test_scene(self, world_point) }
}
pub fn get_parent_size(node: &SceneNodeLayout) -> SceneSize { node.parent_size }

/// Block local matrix (parent-local frame): `T(rect+translate) . T(origin) . R . S . T(-origin)`.
pub fn compose_block_local_matrix(rect: Rect2D, anchor: AnchorPosition, translate_x: f64, translate_y: f64,
                                  rotation_deg: f64, scale_x: f64, scale_y: f64) -> Matrix2D {
    let AnchorFractions { fx, fy } = anchor_fractions(anchor);
    let (ox, oy) = (rect.width * fx, rect.height * fy);
    let mut m = translation_matrix(rect.x + translate_x, rect.y + translate_y);
    m = multiply_matrix(m, translation_matrix(ox, oy));
    m = multiply_matrix(m, rotation_matrix(rotation_deg));
    m = multiply_matrix(m, scale_matrix(scale_x, scale_y));
    multiply_matrix(m, translation_matrix(-ox, -oy))
}
pub fn resolve_block_translation(translate_x: &str, translate_y: &str, width: f64, height: f64) -> Point2D {
    Point2D::new(evaluate_render_length(translate_x, width, 0.0), evaluate_render_length(translate_y, height, 0.0))
}
pub fn resolve_block_size(width: &str, height: &str, parent: SceneSize) -> SceneSize {
    SceneSize { width: evaluate_render_length(width, parent.width, 0.0), height: evaluate_render_length(height, parent.height, 0.0) }
}
/// Rect of a child in a simple container, from anchor + offset expressions.
pub fn simple_child_rect(parent: SceneSize, size: SceneSize, anchor: AnchorPosition, x_expr: &str, y_expr: &str) -> Rect2D {
    let AnchorFractions { fx, fy } = anchor_fractions(anchor);
    Rect2D { x: offset_to_position(fx, evaluate_render_length(x_expr, parent.width, 0.0), size.width, parent.width),
             y: offset_to_position(fy, evaluate_render_length(y_expr, parent.height, 0.0), size.height, parent.height),
             width: size.width, height: size.height }
}
/// World-space OBB corners in lt, rt, rb, lb order.
pub fn obb_corners(world: Matrix2D, width: f64, height: f64) -> [Point2D; 4] {
    [transform_point(world, Point2D::new(0.0, 0.0)), transform_point(world, Point2D::new(width, 0.0)),
     transform_point(world, Point2D::new(width, height)), transform_point(world, Point2D::new(0.0, height))]
}
pub fn aabb_from_corners(corners: &[Point2D]) -> Rect2D {
    if corners.is_empty() { return Rect2D::default(); }
    let (mut min_x, mut min_y, mut max_x, mut max_y) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for p in corners { min_x = min_x.min(p.x); min_y = min_y.min(p.y); max_x = max_x.max(p.x); max_y = max_y.max(p.y); }
    Rect2D { x: min_x, y: min_y, width: max_x - min_x, height: max_y - min_y }
}
pub fn world_aabb(world: Matrix2D, width: f64, height: f64) -> Rect2D { aabb_from_corners(&obb_corners(world, width, height)) }

fn placed_children<'a>(block: &'a SceneBlockInput, size: SceneSize) -> Vec<(&'a SceneChildInput, Rect2D)> {
    let child_size = |c: &'a SceneChildInput| resolve_block_size(&c.block.width, &c.block.height, size);
    match &block.container {
        Some(ContainerKind::CustomContent) => block.children.first().map(|child| {
            let s = child_size(child); (child, Rect2D { x: 0.0, y: 0.0, width: s.width, height: s.height })
        }).into_iter().collect(),
        Some(ContainerKind::Flow { direction, gap }) => {
            let (vertical, reversed) = (direction.is_vertical(), direction.is_reversed());
            let main_span = if vertical { size.height } else { size.width };
            let cross_span = if vertical { size.width } else { size.height };
            let gap = evaluate_render_length(gap, main_span, 0.0);
            let mut ordered: Vec<&SceneChildInput> = block.children.iter().collect();
            ordered.sort_by_key(|c| match c.placement { ScenePlacement::Flow { index, .. } => index, _ => 0 });
            let mut cursor = if reversed { main_span } else { 0.0 };
            ordered.into_iter().map(|child| {
                let s = child_size(child);
                if !child.block.visible { return (child, Rect2D { x: 0.0, y: 0.0, width: s.width, height: s.height }); }
                let align = match child.placement { ScenePlacement::Flow { align, .. } => align, _ => FlowAlign::Start };
                let stretch = align == FlowAlign::Justify;
                let main = if vertical { s.height } else { s.width };
                let cross = if stretch { cross_span } else if vertical { s.width } else { s.height };
                let main_pos = if reversed { cursor - main } else { cursor };
                cursor = if reversed { main_pos - gap } else { cursor + main + gap };
                let cross_pos = match align {
                    FlowAlign::Center => (cross_span - cross) / 2.0, FlowAlign::End => cross_span - cross, _ => 0.0
                };
                let rect = if vertical { Rect2D { x: cross_pos, y: main_pos, width: cross, height: s.height } }
                           else { Rect2D { x: main_pos, y: cross_pos, width: s.width, height: cross } };
                (child, rect)
            }).collect()
        }
        _ => block.children.iter().map(|child| {
            let s = child_size(child);
            let rect = match &child.placement {
                ScenePlacement::Simple { anchor, x, y } => simple_child_rect(size, s, *anchor, x, y),
                _ => Rect2D { x: 0.0, y: 0.0, width: s.width, height: s.height },
            };
            (child, rect)
        }).collect(),
    }
}

struct SceneBuilder { nodes: Vec<SceneNodeLayout> }
impl SceneBuilder {
    fn build(&mut self, child: &SceneChildInput, rect: Rect2D, parent_index: Option<usize>,
             parent_world: Matrix2D, parent_visible: bool, parent_size: SceneSize) -> usize {
        let block = &child.block;
        let translation = resolve_block_translation(&block.translate_x, &block.translate_y, rect.width, rect.height);
        let local = compose_block_local_matrix(rect, block.transform_anchor, translation.x, translation.y,
                                               block.rotation_deg, block.scale_x, block.scale_y);
        let world = multiply_matrix(parent_world, local);
        let visible = parent_visible && block.visible;
        let size = SceneSize { width: rect.width, height: rect.height };
        let corners = obb_corners(world, size.width, size.height);
        let fractions = anchor_fractions(block.transform_anchor);
        let index = self.nodes.len();
        let parent_id = parent_index.map(|p| self.nodes[p].id.clone());
        self.nodes.push(SceneNodeLayout {
            id: block.id.clone(), parent_index, parent_id, children: Vec::new(),
            local_rect: rect, local_matrix: local, world_matrix: world, inverse_world_matrix: invert_matrix(world),
            parent_world_matrix: parent_world, inverse_parent_world_matrix: invert_matrix(parent_world), obb_corners: corners,
            world_aabb: aabb_from_corners(&corners),
            transform_center: Point2D::new(rect.x + translation.x + size.width * fractions.fx,
                                          rect.y + translation.y + size.height * fractions.fy),
            world_rotation_deg: world[1].atan2(world[0]) * 180.0 / std::f64::consts::PI,
            clip: block.clip, z_index: block.z_index, visible, transform_anchor: block.transform_anchor,
            translate_x: block.translate_x.clone(), translate_y: block.translate_y.clone(), parent_size,
        });
        let children: Vec<usize> = placed_children(block, size).iter()
            .map(|(placed, r)| self.build(*placed, *r, Some(index), world, visible, size)).collect();
        self.nodes[index].children = children;
        index
    }
}
fn collect_paint_order(nodes: &[SceneNodeLayout], indices: &[usize], out: &mut Vec<usize>) {
    let mut sorted: Vec<usize> = indices.to_vec(); sorted.sort_by_key(|&i| nodes[i].z_index);
    for i in sorted {
        if !nodes[i].visible { continue; }
        out.push(i); let children = nodes[i].children.clone(); collect_paint_order(nodes, &children, out);
    }
}
/// Builds the flat scene graph for a face; roots use the simple-anchor rule.
pub fn compute_scene_layout(face_width: f64, face_height: f64, roots: &[SceneChildInput]) -> CardSceneGraph {
    let face_size = SceneSize { width: face_width, height: face_height };
    let mut builder = SceneBuilder { nodes: Vec::new() };
    let mut root_indices = Vec::new();
    for child in roots {
        let s = resolve_block_size(&child.block.width, &child.block.height, face_size);
        let rect = match &child.placement {
            ScenePlacement::Simple { anchor, x, y } => simple_child_rect(face_size, s, *anchor, x, y),
            _ => Rect2D { x: 0.0, y: 0.0, width: s.width, height: s.height },
        };
        root_indices.push(builder.build(child, rect, None, identity_matrix(), true, face_size));
    }
    let mut paint_order = Vec::new(); collect_paint_order(&builder.nodes, &root_indices, &mut paint_order);
    CardSceneGraph { width: face_width, height: face_height, nodes: builder.nodes, root_indices, paint_order }
}

pub fn point_in_node_local_box(node: &SceneNodeLayout, world: Point2D) -> bool {
    let local = transform_point(node.inverse_world_matrix, world);
    local.x >= 0.0 && local.y >= 0.0 && local.x <= node.local_rect.width && local.y <= node.local_rect.height
}
/// True when any clip ancestor excludes the point (walks the parent chain).
pub fn is_clipped_by_ancestors(scene: &CardSceneGraph, node_index: usize, world: Point2D) -> bool {
    let mut parent = scene.nodes[node_index].parent_index;
    while let Some(idx) = parent {
        let ancestor = &scene.nodes[idx];
        if ancestor.clip && !point_in_node_local_box(ancestor, world) { return true; }
        parent = ancestor.parent_index;
    }
    false
}
/// Topmost visible node under the point; clip-ancestor exclusion means no hit.
pub fn hit_test_scene(scene: &CardSceneGraph, world_point: Point2D) -> Option<&SceneNodeLayout> {
    for &idx in scene.paint_order.iter().rev() {
        if point_in_node_local_box(&scene.nodes[idx], world_point) && !is_clipped_by_ancestors(scene, idx, world_point) {
            return Some(&scene.nodes[idx]);
        }
    }
    None
}
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ProjectedDelta { pub dx: f64, pub dy: f64 }
/// World delta -> location-offset delta; far-edge anchors mirror the sign.
pub fn project_world_delta_to_parent_location(node: &SceneNodeLayout, world_delta: Point2D,
                                              location_anchor: AnchorPosition) -> ProjectedDelta {
    let local = transform_vector(node.inverse_parent_world_matrix, world_delta);
    let f = anchor_fractions(location_anchor);
    ProjectedDelta { dx: if f.fx == 1.0 { -local.x } else { local.x }, dy: if f.fy == 1.0 { -local.y } else { local.y } }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ResizedGeometry { pub width: f64, pub height: f64, pub x: f64, pub y: f64 }
/// Dragging a resize handle keeps the opposite anchor fixed in world space,
/// regardless of own/ancestor rotation or scale; x/y are `location_anchor` offsets.
pub fn compute_resized_block_geometry(node: &SceneNodeLayout, handle: ResizeHandleDirection, world_pointer: Point2D,
                                      min_size: f64, location_anchor: AnchorPosition) -> ResizedGeometry {
    let (hx, hy) = handle.axes(); let (w, h) = (node.local_rect.width, node.local_rect.height); let m = node.local_matrix;
    let fixed = |axis: i32, size: f64| if axis == 1 { 0.0 } else if axis == -1 { size } else { size / 2.0 };
    let fixed_parent = transform_point(m, Point2D::new(fixed(hx, w), fixed(hy, h)));
    let pointer = transform_point(node.inverse_parent_world_matrix, world_pointer);
    let delta = transform_vector(invert_matrix([m[0], m[1], m[2], m[3], 0.0, 0.0]),
                                 Point2D::new(pointer.x - fixed_parent.x, pointer.y - fixed_parent.y));
    let width = if hx == 0 { w } else { f64::max(min_size, hx as f64 * delta.x) };
    let height = if hy == 0 { h } else { f64::max(min_size, hy as f64 * delta.y) };
    let translation = resolve_block_translation(&node.translate_x, &node.translate_y, width, height);
    let of = anchor_fractions(node.transform_anchor);
    let origin = Point2D::new(width * of.fx, height * of.fy);
    let fixed_new = Point2D::new(fixed(hx, width), fixed(hy, height));
    let rotated = transform_vector(m, Point2D::new(fixed_new.x - origin.x, fixed_new.y - origin.y));
    let (rect_x, rect_y) = (fixed_parent.x - translation.x - origin.x - rotated.x, fixed_parent.y - translation.y - origin.y - rotated.y);
    let parent = get_parent_size(node); let f = anchor_fractions(location_anchor);
    ResizedGeometry { width, height, x: position_to_offset(f.fx, rect_x, width, parent.width),
                      y: position_to_offset(f.fy, rect_y, height, parent.height) }
}

/// By-id lookup helper mirroring upstream `nodeMap.get(id)` call sites.
pub fn scene_node_map(scene: &CardSceneGraph) -> HashMap<String, usize> {
    scene.nodes.iter().enumerate().map(|(i, n)| (n.id.clone(), i)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn close(a: f64, b: f64) { assert!((a - b).abs() < 1e-9, "{a} != {b}"); }
    fn block(id: &str, w: &str, h: &str) -> SceneBlockInput {
        let mut b = SceneBlockInput::new(id); b.width = w.into(); b.height = h.into(); b
    }
    fn at(b: SceneBlockInput, a: AnchorPosition, x: &str, y: &str) -> SceneChildInput {
        SceneChildInput { placement: ScenePlacement::Simple { anchor: a, x: x.into(), y: y.into() }, block: b }
    }
    fn flow_at(b: SceneBlockInput, index: i64, align: FlowAlign) -> SceneChildInput {
        SceneChildInput { placement: ScenePlacement::Flow { index, align }, block: b }
    }
    fn face(children: Vec<SceneChildInput>) -> CardSceneGraph { compute_scene_layout(400.0, 300.0, &children) }
    fn rect(scene: &CardSceneGraph, id: &str) -> Rect2D { scene.node_by_id(id).unwrap().local_rect }

    #[test] fn length_percent_and_arithmetic() {
        close(evaluate_render_length("50%", 200.0, 0.0), 100.0);
        close(evaluate_render_length("calc(100% - 2 * (5mm + 5))", 200.0, 0.0), 180.0);
        close(evaluate_render_length("12", 200.0, 0.0), 12.0);
        close(evaluate_render_length(" - (1 + 2) * -3 ", 200.0, 0.0), 9.0);
        close(evaluate_render_length("CALC( 10mm )", 200.0, 0.0), 10.0);
    }
    #[test] fn length_physical_units() {
        close(evaluate_render_length("63mm", 200.0, 0.0), 63.0); close(evaluate_render_length("6.3cm", 200.0, 0.0), 63.0);
        close(evaluate_render_length("2.5in", 200.0, 0.0), 63.5); close(evaluate_render_length(".5in", 0.0, 0.0), 12.7);
        close(evaluate_render_length("10pt", 200.0, 0.0), 10.0 * 25.4 / 72.0); close(evaluate_render_length("100% - 4mm", 63.0, 0.0), 59.0);
    }
    #[test] fn length_fallbacks() {
        for bad in ["auto", "10vw", "1em", "10px", "1/0", "(1+", "", "1 2", "10mmx", "calc(1", ".", "1..2"] {
            assert_eq!(evaluate_render_length(bad, 100.0, -7.0), -7.0, "{bad}");
        }
    }
    #[test] fn matrix_multiply_right_first_and_invert() {
        let m = multiply_matrix(translation_matrix(10.0, 0.0), scale_matrix(2.0, 3.0));
        assert_eq!(transform_point(m, Point2D::new(1.0, 1.0)), Point2D::new(12.0, 3.0));
        assert_eq!(transform_point(invert_matrix(m), Point2D::new(12.0, 3.0)), Point2D::new(1.0, 1.0));
        assert_eq!(invert_matrix([0.0, 0.0, 0.0, 0.0, 5.0, 5.0]), identity_matrix());
        let r = transform_point(rotation_matrix(90.0), Point2D::new(1.0, 0.0)); close(r.x, 0.0); close(r.y, 1.0);
    }
    #[test] fn anchors_nine_grid_and_offsets() {
        assert_eq!(anchor_fractions(AnchorPosition::Lt), AnchorFractions { fx: 0.0, fy: 0.0 });
        assert_eq!(anchor_fractions(AnchorPosition::Cc), AnchorFractions { fx: 0.5, fy: 0.5 });
        assert_eq!(anchor_fractions(AnchorPosition::Rb), AnchorFractions { fx: 1.0, fy: 1.0 });
        assert_eq!(anchor_fractions_str("zz"), AnchorFractions { fx: 0.5, fy: 0.5 });
        close(offset_to_position(1.0, 10.0, 100.0, 400.0), 290.0);
        close(position_to_offset(1.0, offset_to_position(1.0, 10.0, 100.0, 400.0), 100.0, 400.0), 10.0);
        close(position_to_offset(0.5, offset_to_position(0.5, 7.0, 100.0, 400.0), 100.0, 400.0), 7.0);
        assert_eq!(AnchorPosition::from_code("RB"), Some(AnchorPosition::Rb)); assert_eq!(AnchorPosition::Rb.as_code(), "rb");
    }
    #[test] fn scene_simple_anchor_placement() {
        let scene = face(vec![at(block("a", "100", "50"), AnchorPosition::Rb, "10", "20"),
                              at(block("b", "100", "50"), AnchorPosition::Cc, "0", "0")]);
        assert_eq!(rect(&scene, "a"), Rect2D { x: 290.0, y: 230.0, width: 100.0, height: 50.0 });
        assert_eq!(rect(&scene, "b"), Rect2D { x: 150.0, y: 125.0, width: 100.0, height: 50.0 });
    }
    #[test] fn scene_flow_rl_layout() {
        let mut flow = block("flow", "300", "100");
        flow.container = Some(ContainerKind::Flow { direction: FlowDirection::Rl, gap: "10".into() });
        let mut hidden = block("hidden", "100", "50"); hidden.visible = false;
        flow.children = vec![flow_at(block("second", "50", "20"), 2, FlowAlign::End),
                             flow_at(block("first", "40", "20"), 1, FlowAlign::Center), flow_at(hidden, 0, FlowAlign::Start)];
        let scene = face(vec![at(flow, AnchorPosition::Lt, "0", "0")]);
        assert_eq!(rect(&scene, "first"), Rect2D { x: 260.0, y: 40.0, width: 40.0, height: 20.0 });
        assert_eq!(rect(&scene, "second"), Rect2D { x: 200.0, y: 80.0, width: 50.0, height: 20.0 });
    }
    #[test] fn scene_paint_order_z_and_hidden() {
        let mut low = block("low", "10", "10"); low.z_index = 5;
        let mut high = block("high", "10", "10"); high.z_index = 9;
        let mut gone = block("gone", "10", "10"); gone.visible = false;
        let scene = face(vec![at(low, AnchorPosition::Lt, "0", "0"), at(high, AnchorPosition::Lt, "0", "0"),
                              at(gone, AnchorPosition::Lt, "0", "0")]);
        let ids: Vec<&str> = scene.paint_order.iter().map(|&i| scene.nodes[i].id.as_str()).collect();
        assert_eq!(ids, ["low", "high"]);
    }
    #[test] fn scene_transform_center_and_rotation() {
        let mut r = block("r", "100", "50"); r.rotation_deg = 30.0; r.translate_x = "10".into(); r.translate_y = "-5".into();
        let scene = face(vec![at(r, AnchorPosition::Lt, "20", "40")]);
        let node = scene.node_by_id("r").unwrap();
        assert_eq!(node.transform_center, Point2D::new(80.0, 60.0)); close(node.world_rotation_deg, 30.0);
        assert!(node.world_aabb.width > 100.0 && node.world_aabb.height > 50.0);
        assert_eq!(scene_node_map(&scene)["r"], scene.node_index("r").unwrap());
    }
    #[test] fn hit_rotated_topmost() {
        let mut rotated = block("r", "100", "20"); rotated.rotation_deg = 90.0; rotated.z_index = 1;
        let scene = face(vec![at(block("under", "400", "300"), AnchorPosition::Lt, "0", "0"), at(rotated, AnchorPosition::Cc, "0", "0")]);
        assert_eq!(hit_test_scene(&scene, Point2D::new(200.0, 160.0)).unwrap().id, "r");
        assert_eq!(hit_test_scene(&scene, Point2D::new(245.0, 150.0)).unwrap().id, "under");
        assert!(hit_test_scene(&scene, Point2D::new(500.0, 500.0)).is_none());
    }
    #[test] fn hit_respects_clip_ancestors() {
        let mut outer = block("clipper", "50", "50"); outer.clip = true; outer.container = Some(ContainerKind::Simple);
        outer.children = vec![at(block("kid", "200", "200"), AnchorPosition::Lt, "0", "0")];
        let scene = face(vec![at(outer, AnchorPosition::Lt, "0", "0")]);
        assert_eq!(hit_test_scene(&scene, Point2D::new(25.0, 25.0)).unwrap().id, "kid");
        assert!(hit_test_scene(&scene, Point2D::new(100.0, 100.0)).is_none());
    }
    #[test] fn project_delta_undoes_parent_scale() {
        let mut parent = block("p", "100", "50"); parent.scale_x = 2.0; parent.scale_y = 2.0;
        parent.container = Some(ContainerKind::Simple);
        parent.children = vec![at(block("c", "100", "50"), AnchorPosition::Lt, "0", "0")];
        let scene = face(vec![at(parent, AnchorPosition::Lt, "0", "0")]);
        let node = scene.node_by_id("c").unwrap();
        let lt = project_world_delta_to_parent_location(node, Point2D::new(10.0, 4.0), AnchorPosition::Lt);
        assert_eq!(lt, ProjectedDelta { dx: 5.0, dy: 2.0 });
        let rb = project_world_delta_to_parent_location(node, Point2D::new(10.0, 4.0), AnchorPosition::Rb);
        assert_eq!(rb, ProjectedDelta { dx: -5.0, dy: -2.0 });
    }
    #[test] fn resize_keeps_opposite_anchor_still_rotated() {
        let build = |child: &SceneBlockInput, x: &str, y: &str| {
            let mut parent = block("p", "300", "200"); parent.rotation_deg = -20.0; parent.scale_x = 0.9; parent.scale_y = 1.3;
            parent.container = Some(ContainerKind::Simple); parent.children = vec![at(child.clone(), AnchorPosition::Rc, x, y)];
            face(vec![at(parent, AnchorPosition::Cc, "0", "0")])
        };
        let mut child = block("c", "100", "50"); child.rotation_deg = 33.0; child.scale_x = 1.5; child.scale_y = 0.8;
        child.translate_x = "7".into(); child.translate_y = "-3".into(); child.transform_anchor = AnchorPosition::Rb;
        let before = build(&child, "12", "9"); let before_node = before.node_by_id("c").unwrap().clone();
        let fixed_before = transform_point(before_node.world_matrix, Point2D::new(0.0, 0.0));
        let pointer = transform_point(before_node.world_matrix, Point2D::new(140.0, 90.0));
        let geo = compute_resized_block_geometry(&before_node, ResizeHandleDirection::Rb, pointer, 1.0, AnchorPosition::Rc);
        let mut resized = child; resized.width = geo.width.to_string(); resized.height = geo.height.to_string();
        let after = build(&resized, &geo.x.to_string(), &geo.y.to_string());
        let fixed_after = transform_point(after.node_by_id("c").unwrap().world_matrix, Point2D::new(0.0, 0.0));
        close(fixed_after.x, fixed_before.x); close(fixed_after.y, fixed_before.y);
    }
    #[test] fn resize_respects_min_size() {
        let scene = face(vec![at(block("a", "100", "50"), AnchorPosition::Lt, "0", "0")]);
        let node = scene.node_by_id("a").unwrap();
        let geo = compute_resized_block_geometry(node, ResizeHandleDirection::Rb, Point2D::new(-500.0, -500.0), 8.0, AnchorPosition::Lt);
        assert_eq!((geo.width, geo.height), (8.0, 8.0));
    }
    #[test] fn custom_content_child_at_origin() {
        let mut custom = block("custom", "80", "40"); custom.container = Some(ContainerKind::CustomContent);
        custom.children = vec![SceneChildInput { placement: ScenePlacement::Content, block: block("inner", "50%", "25%") }];
        let scene = face(vec![at(custom, AnchorPosition::Lt, "0", "0")]);
        assert_eq!(rect(&scene, "inner"), Rect2D { x: 0.0, y: 0.0, width: 40.0, height: 10.0 });
    }
}
