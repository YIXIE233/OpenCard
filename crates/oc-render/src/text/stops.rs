#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Affinity {
    Upstream,
    Downstream,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stop {
    pub byte: usize,
    pub utf16: usize,
    pub grapheme: usize,
    pub x: f32,
    pub y: f32,
    pub line: usize,
    pub affinity: Affinity,
    pub cross_start: f32,
    pub cross_extent: f32,
    pub vertical: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SelectionRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub line: usize,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stops {
    entries: Vec<Stop>,
}

impl Stops {
    pub fn new(mut entries: Vec<Stop>) -> Self {
        entries.sort_by(|a, b| {
            (a.byte, a.line, affinity_order(a.affinity)).cmp(&(
                b.byte,
                b.line,
                affinity_order(b.affinity),
            ))
        });
        Self { entries }
    }

    pub fn entries(&self) -> &[Stop] {
        &self.entries
    }

    pub fn byte_to_utf16(&self, byte: usize) -> Option<usize> {
        self.closest_byte(byte).map(|stop| stop.utf16)
    }

    pub fn utf16_to_byte(&self, utf16: usize) -> Option<usize> {
        self.entries
            .iter()
            .min_by_key(|stop| stop.utf16.abs_diff(utf16))
            .map(|stop| stop.byte)
    }

    pub fn grapheme_to_byte(&self, grapheme: usize) -> Option<usize> {
        self.entries
            .iter()
            .min_by_key(|stop| stop.grapheme.abs_diff(grapheme))
            .map(|stop| stop.byte)
    }

    pub fn byte_to_grapheme(&self, byte: usize) -> Option<usize> {
        self.closest_byte(byte).map(|s| s.grapheme)
    }

    pub fn hit_test(&self, x: f32, y: f32) -> Option<Stop> {
        self.entries.iter().copied().min_by(|left, right| {
            distance(left.x, left.y, x, y).total_cmp(&distance(right.x, right.y, x, y))
        })
    }

    pub fn selection_rects(&self, start_byte: usize, end_byte: usize) -> Vec<SelectionRect> {
        let (start, end) = if start_byte <= end_byte {
            (start_byte, end_byte)
        } else {
            (end_byte, start_byte)
        };
        let mut rects: Vec<SelectionRect> = Vec::new();
        for pair in self.entries.windows(2) {
            let left = pair[0];
            let right = pair[1];
            if left.line != right.line || right.byte <= start || left.byte >= end {
                continue;
            }
            let rect = if left.vertical {
                SelectionRect {
                    x: left.cross_start,
                    y: left.y.min(right.y),
                    width: left.cross_extent,
                    height: (right.y - left.y).abs(),
                    line: left.line,
                }
            } else {
                SelectionRect {
                    x: left.x.min(right.x),
                    y: left.cross_start,
                    width: (right.x - left.x).abs(),
                    height: left.cross_extent,
                    line: left.line,
                }
            };
            if let Some(previous) = rects.last_mut() {
                if previous.line == rect.line && (previous.y - rect.y).abs() < 1e-4 {
                    if previous.width > 0.0 {
                        let right_edge = rect.x + rect.width;
                        let left_edge = rect.x.min(previous.x);
                        previous.width = right_edge.max(previous.x + previous.width) - left_edge;
                        previous.x = left_edge;
                        continue;
                    }
                }
                if previous.line == rect.line && (previous.x - rect.x).abs() < 1e-4 {
                    if previous.height > 0.0 {
                        let bottom = rect.y + rect.height;
                        let top = rect.y.min(previous.y);
                        previous.height = bottom.max(previous.y + previous.height) - top;
                        previous.y = top;
                        continue;
                    }
                }
            }
            rects.push(rect);
        }
        rects
    }

    fn closest_byte(&self, byte: usize) -> Option<&Stop> {
        self.entries
            .iter()
            .min_by_key(|stop| stop.byte.abs_diff(byte))
    }
}

fn affinity_order(affinity: Affinity) -> u8 {
    match affinity {
        Affinity::Upstream => 0,
        Affinity::Downstream => 1,
    }
}

fn distance(x1: f32, y1: f32, x2: f32, y2: f32) -> f32 {
    (x1 - x2).mul_add(x1 - x2, (y1 - y2) * (y1 - y2))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_utf8_utf16_grapheme_and_visual_caret() {
        let stops = Stops::new(vec![
            Stop {
                byte: 0,
                utf16: 0,
                grapheme: 0,
                x: 4.0,
                y: 10.0,
                line: 0,
                affinity: Affinity::Downstream,
                cross_start: 5.0,
                cross_extent: 16.0,
                vertical: false,
            },
            Stop {
                byte: 4,
                utf16: 2,
                grapheme: 1,
                x: 18.0,
                y: 10.0,
                line: 0,
                affinity: Affinity::Upstream,
                cross_start: 5.0,
                cross_extent: 16.0,
                vertical: false,
            },
        ]);
        assert_eq!(stops.byte_to_utf16(2), Some(0));
        assert_eq!(stops.utf16_to_byte(1), Some(0));
        assert_eq!(stops.grapheme_to_byte(1), Some(4));
        assert_eq!(stops.hit_test(17.0, 10.0).unwrap().byte, 4);
        assert_eq!(stops.selection_rects(0, 4).len(), 1);
        assert_eq!(stops.selection_rects(0, 4)[0].height, 16.0);
    }
}
