use super::{number, text};
use oc_domain::geometry::{
    Matrix2D, Point2D, anchor_fractions_str, evaluate_render_length, identity_matrix,
    invert_matrix, multiply_matrix, resolve_block_translation, rotation_matrix, scale_matrix,
    transform_vector,
};
use serde_json::{Value, json};

/// Only the linear part of the ancestor transform is needed for drag deltas.
#[derive(Clone, Copy)]
pub(super) struct Frame {
    width: f64,
    height: f64,
    world: Matrix2D,
    vertical: bool,
}

fn length(v: &Value, span: f64) -> f64 {
    v.as_f64()
        .unwrap_or_else(|| evaluate_render_length(text(v), span, 0.0))
}

fn matrix(block: &Value) -> Matrix2D {
    let scale = |key: &str| {
        let v = &block[key];
        v.as_f64().or_else(|| text(v).parse().ok()).unwrap_or(1.0)
    };
    multiply_matrix(
        rotation_matrix(number(&block["rotation"])),
        scale_matrix(scale("scaleX"), scale("scaleY")),
    )
}

fn mm(value: f64) -> Value {
    // Match useCdeSelectionCommands.formatLength, including negative ties.
    let rounded = (value * 100.0 + 0.5).floor() / 100.0;
    json!(format!("{rounded}mm"))
}

fn signed(v: f64, fraction: f64) -> f64 {
    if fraction == 1.0 { -v } else { v }
}

impl Frame {
    pub(super) fn document(doc: &Value) -> Self {
        Self {
            width: length(&doc["width"], 0.0),
            height: length(&doc["height"], 0.0),
            world: identity_matrix(),
            vertical: false,
        }
    }

    pub(super) fn child(self, block: &Value) -> Self {
        Self {
            width: length(&block["width"], self.width),
            height: length(&block["height"], self.height),
            world: multiply_matrix(self.world, matrix(block)),
            vertical: matches!(text(&block["direction"]), "tb" | "bt"),
        }
    }

    pub(super) fn apply(self, item: &mut Value, action: &Value) -> Result<(), String> {
        let kind = text(&action["action"]);
        let flow = item["location"]["type"] == "flow-container-location";
        if matches!(kind, "center-cross-axis" | "fill-cross-axis") {
            if !flow {
                return Err("Expected a flow child".into());
            }
            item["location"]["align"] = if kind == "fill-cross-axis" {
                item["block"][if self.vertical { "width" } else { "height" }] = json!("100%");
                json!("justify")
            } else {
                json!("center")
            };
            return Ok(());
        }
        if flow && kind != "resize" {
            return Err("A flow child has no absolute position".into());
        }
        let location = &item["location"];
        let f = anchor_fractions_str(text(&location["anchor"]));
        let x = length(&location["x"], self.width);
        let y = length(&location["y"], self.height);
        let delta = Point2D::new(number(&action["x"]), number(&action["y"]));
        let child = self.child(&item["block"]);
        match kind {
            "move" => {
                let local = transform_vector(invert_matrix(self.world), delta);
                item["location"]["x"] = mm(x + signed(local.x, f.fx));
                item["location"]["y"] = mm(y + signed(local.y, f.fy));
                return Ok(());
            }
            "center" => {
                item["location"]["x"] = mm((self.width - child.width) * (0.5 - f.fx).abs());
                item["location"]["y"] = mm((self.height - child.height) * (0.5 - f.fy).abs());
                return Ok(());
            }
            "fill-parent" => {
                item["block"]["width"] = json!("100%");
                item["block"]["height"] = json!("100%");
                item["location"]["x"] = json!("0mm");
                item["location"]["y"] = json!("0mm");
                return Ok(());
            }
            _ => {}
        }
        let edge = text(&action["edge"]);
        let symmetric = action["symmetric"] == true && !flow;
        // The stage has constrained the pointer. On the unhandled axis it sends
        // the total increase, not the motion of either edge.
        let axis = |old: f64, shift: f64, start: char, end: char| {
            let (change, fixed) = match kind {
                "inset" => (-2.0, 0.5),
                "outset" => (2.0, 0.5),
                _ if edge.contains(start) && symmetric => (-2.0 * shift, 0.5),
                _ if edge.contains(end) && symmetric => (2.0 * shift, 0.5),
                _ if edge.contains(start) => (-shift, 1.0),
                _ if edge.contains(end) => (shift, 0.0),
                _ if action["proportional"] == true && !flow => (shift, 0.5),
                _ => return (0.0, 0.5),
            };
            ((old + change).max(2.0) - old, fixed)
        };
        let (dw, fixed_x) = axis(child.width, delta.x, 'l', 'r');
        let (dh, fixed_y) = axis(child.height, delta.y, 't', 'b');
        let block = &item["block"];
        let origin = anchor_fractions_str(text(&block["transformAnchor"]));
        let translate = |w, h| {
            resolve_block_translation(text(&block["translateX"]), text(&block["translateY"]), w, h)
        };
        let before = translate(child.width, child.height);
        let after = translate(child.width + dw, child.height + dh);
        let shift = transform_vector(
            matrix(block),
            Point2D::new((origin.fx - fixed_x) * dw, (origin.fy - fixed_y) * dh),
        );
        let dx = signed(before.x - after.x + shift.x + (f.fx - origin.fx) * dw, f.fx);
        let dy = signed(before.y - after.y + shift.y + (f.fy - origin.fy) * dh, f.fy);
        for (size, offset, prior, pos, diff, motion) in [
            ("width", "x", child.width, x, dw, dx),
            ("height", "y", child.height, y, dh, dy),
        ] {
            if diff.abs() > 1e-8 {
                item["block"][size] = mm(prior + diff);
            }
            if !flow && (diff.abs() > 1e-8 || motion.abs() > 1e-8) {
                item["location"][offset] = mm(pos + motion);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(anchor: &str) -> (Frame, Value) {
        let frame = Frame::document(&json!({"width":"100", "height":80}));
        let item = json!({"block":{"width":"60%", "height":"20mm"},
            "location":{"type":"simple-container-location","anchor":anchor,"x":"5mm","y":"2mm"}});
        (frame, item)
    }

    #[test]
    fn drag_mirrors_far_anchor_and_projects_rotated_parent() {
        let (frame, mut item) = sample("rb");
        let parent =
            frame.child(&json!({"width":"50%", "height":"80", "rotation":"90", "scaleX":"2"}));
        parent
            .apply(&mut item, &json!({"action":"move","x":-2,"y":4}))
            .unwrap();
        assert_eq!(item["location"]["x"], "3mm");
        assert_eq!(item["location"]["y"], "0mm");
        assert_eq!(mm(10.125), "10.13mm");
        assert_eq!(mm(-0.001), "0mm");
    }

    #[test]
    fn left_handle_and_proportional_cross_axis_keep_opposite_edge_and_middle() {
        let (frame, mut item) = sample("lt");
        frame
            .apply(
                &mut item,
                &json!({"action":"resize","edge":"l","x":-6,"y":2,"proportional":true}),
            )
            .unwrap();
        assert_eq!(item["block"]["width"], "66mm");
        assert_eq!(item["block"]["height"], "22mm");
        assert_eq!(item["location"]["x"], "-1mm");
        assert_eq!(item["location"]["y"], "1mm");
    }

    #[test]
    fn symmetric_resize_preserves_center_and_unmodified_axis() {
        let (frame, mut item) = sample("cc");
        frame
            .apply(
                &mut item,
                &json!({"action":"resize","edge":"t","x":11,"y":3,"symmetric":true}),
            )
            .unwrap();
        assert_eq!(item["block"]["width"], "60%");
        assert_eq!(item["block"]["height"], "14mm");
        assert_eq!(item["location"]["y"], "2mm");
    }

    #[test]
    fn flow_never_gets_coordinates() {
        let (frame, mut item) = sample("cc");
        item["location"] = json!({"type":"flow-container-location"});
        frame
            .apply(&mut item, &json!({"action":"fill-cross-axis"}))
            .unwrap();
        assert_eq!(item["block"]["height"], "100%");
        frame
            .apply(&mut item, &json!({"action":"resize","edge":"b","y":-90}))
            .unwrap();
        assert_eq!(item["block"]["height"], "2mm");
        assert_eq!(
            item["location"],
            json!({"type":"flow-container-location","align":"justify"})
        );
        assert!(
            frame
                .apply(&mut item, &json!({"action":"move","x":1}))
                .is_err()
        );
    }
}
