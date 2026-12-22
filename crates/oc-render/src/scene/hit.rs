use oc_domain::geometry::{
    CardSceneGraph, Point2D, Rect2D, is_clipped_by_ancestors, point_in_node_local_box,
};

/// Topmost visible block at a world-space millimetre coordinate.
pub fn hit_test(scene: &CardSceneGraph, point: Point2D) -> Option<usize> {
    scene.paint_order.iter().rev().copied().find(|&index| {
        let node = &scene.nodes[index];
        hittable(node)
            && point_in_node_local_box(node, point)
            && !is_clipped_by_ancestors(scene, index, point)
    })
}

/// Returns visible nodes whose OBB intersects the world-space selection rectangle.
pub fn box_select(scene: &CardSceneGraph, rect: Rect2D) -> Vec<usize> {
    if ![rect.x, rect.y, rect.width, rect.height]
        .iter()
        .all(|v| v.is_finite())
        || rect.width <= 0.0
        || rect.height <= 0.0
    {
        return Vec::new();
    }
    scene
        .paint_order
        .iter()
        .copied()
        .filter(|&index| {
            let node = &scene.nodes[index];
            hittable(node)
                && aabb_intersects(node.world_aabb, rect)
                && obb_rect_intersects(scene, index, rect)
        })
        .collect()
}

fn hittable(node: &oc_domain::geometry::SceneNodeLayout) -> bool {
    let [a, b, c, d, _, _] = node.world_matrix;
    node.visible
        && node.local_rect.width > 0.0
        && node.local_rect.height > 0.0
        && (a * d - b * c).abs() > 1e-12
}

fn aabb_intersects(a: Rect2D, b: Rect2D) -> bool {
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
}

fn obb_rect_intersects(scene: &CardSceneGraph, index: usize, rect: Rect2D) -> bool {
    let node = &scene.nodes[index];
    let box_corners = [
        Point2D::new(rect.x, rect.y),
        Point2D::new(rect.x + rect.width, rect.y),
        Point2D::new(rect.x + rect.width, rect.y + rect.height),
        Point2D::new(rect.x, rect.y + rect.height),
    ];
    let mut polygon = node.obb_corners.to_vec();
    polygon = clip_convex(&polygon, &box_corners);
    let mut parent = node.parent_index;
    while !polygon.is_empty() {
        let Some(parent_index) = parent else { break };
        let ancestor = &scene.nodes[parent_index];
        if ancestor.clip {
            polygon = clip_convex(&polygon, &ancestor.obb_corners);
        }
        parent = ancestor.parent_index;
    }
    !polygon.is_empty()
}

fn clip_convex(subject: &[Point2D], boundary: &[Point2D; 4]) -> Vec<Point2D> {
    let forward = inside(boundary[0], boundary[1], boundary[2]);
    let mut output = subject.to_vec();
    for edge in 0..4 {
        if output.is_empty() {
            break;
        }
        let (a, b) = (boundary[edge], boundary[(edge + 1) % 4]);
        let (start, end) = if forward { (a, b) } else { (b, a) };
        let input = std::mem::take(&mut output);
        let mut previous = *input.last().unwrap_or(&start);
        let mut previous_inside = inside(start, end, previous);
        for current in input {
            let current_inside = inside(start, end, current);
            if current_inside != previous_inside {
                output.push(intersection(start, end, previous, current));
            }
            if current_inside {
                output.push(current);
            }
            previous = current;
            previous_inside = current_inside;
        }
    }
    output
}

fn inside(a: Point2D, b: Point2D, point: Point2D) -> bool {
    (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) >= -1e-9
}

fn intersection(a: Point2D, b: Point2D, p: Point2D, q: Point2D) -> Point2D {
    let (dx, dy) = (q.x - p.x, q.y - p.y);
    let (ex, ey) = (b.x - a.x, b.y - a.y);
    let denominator = dx * ey - dy * ex;
    if denominator.abs() < 1e-12 {
        return p;
    }
    let t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / denominator;
    Point2D::new(p.x + t * dx, p.y + t * dy)
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_domain::geometry::{
        SceneBlockInput, SceneChildInput, ScenePlacement, compute_scene_layout,
    };

    #[test]
    fn rotated_obb_and_topmost_hit() {
        let mut first = SceneBlockInput::new("first");
        first.width = "10mm".into();
        first.height = "10mm".into();
        first.rotation_deg = 45.0;
        let mut second = first.clone();
        second.id = "second".into();
        second.rotation_deg = 0.0;
        let roots = [
            SceneChildInput {
                block: first,
                placement: ScenePlacement::Content,
            },
            SceneChildInput {
                block: second,
                placement: ScenePlacement::Content,
            },
        ];
        let scene = compute_scene_layout(100.0, 100.0, &roots);
        assert_eq!(hit_test(&scene, Point2D::new(5.0, 5.0)), Some(1));
        assert_eq!(
            box_select(
                &scene,
                Rect2D {
                    x: 4.9,
                    y: 4.9,
                    width: 0.2,
                    height: 0.2
                }
            ),
            vec![0, 1]
        );
    }
}
