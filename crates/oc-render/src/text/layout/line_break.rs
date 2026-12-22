use super::{Alignment, Kind, LogicalLine, Unit};

pub(super) fn break_lines(units: Vec<Unit>, limit: f32) -> Vec<LogicalLine> {
    let mut lines = Vec::new();
    let mut current = Vec::new();
    let mut width = 0.0;
    for unit in units {
        if unit.kind == Kind::Break {
            trim_spaces(&mut current);
            lines.push(LogicalLine {
                units: current,
                hard: true,
            });
            current = Vec::new();
            width = 0.0;
        } else if unit.kind == Kind::Space {
            if !current.is_empty() {
                width += unit.advance;
                current.push(unit);
            }
        } else {
            let hanging = unit.text.chars().count() == 1
                && "，。、；：！？）】」』》〉”’·…—～".contains(&unit.text);
            if !current.is_empty() && width + unit.advance > limit + 1e-6 && !hanging {
                trim_spaces(&mut current);
                lines.push(LogicalLine {
                    units: current,
                    hard: false,
                });
                current = Vec::new();
                width = 0.0;
            }
            width += unit.advance;
            current.push(unit);
        }
    }
    trim_spaces(&mut current);
    lines.push(LogicalLine {
        units: current,
        hard: true,
    });
    lines
}

fn trim_spaces(units: &mut Vec<Unit>) {
    while units.last().is_some_and(|unit| unit.kind == Kind::Space) {
        units.pop();
    }
}

pub(super) fn alignment_start(align: Alignment, extra: f32) -> f32 {
    match align {
        Alignment::Start | Alignment::Justify => 0.0,
        Alignment::Center => extra / 2.0,
        Alignment::End => extra,
    }
}

pub(super) fn justify_after(line: &LogicalLine, align: Alignment, extra: f32) -> Vec<f32> {
    let mut result = vec![0.0; line.units.len()];
    if align != Alignment::Justify || line.hard || extra <= 0.0 || line.units.len() < 2 {
        return result;
    }
    let spaces: Vec<usize> = line
        .units
        .iter()
        .enumerate()
        .filter_map(|(index, unit)| {
            (unit.kind == Kind::Space && index + 1 < line.units.len()).then_some(index)
        })
        .collect();
    let targets = if spaces.is_empty() {
        (0..line.units.len() - 1).collect()
    } else {
        spaces
    };
    for index in &targets {
        result[*index] = extra / targets.len() as f32;
    }
    result
}

pub(super) fn natural_width(line: &LogicalLine, spacing: f32) -> f32 {
    let width: f32 = line.units.iter().map(|unit| unit.advance).sum();
    if line
        .units
        .last()
        .is_some_and(|unit| unit.kind == Kind::Text)
    {
        width - spacing
    } else {
        width
    }
}
