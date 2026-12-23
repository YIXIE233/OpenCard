use oc_render::pdf::{PdfDocument, TextRect};
use serde_json::{Value, json};

fn top_left(rect: TextRect, height: f64) -> TextRect {
    TextRect {
        y0: height - rect.y1,
        y1: height - rect.y0,
        ..rect
    }
}

pub(super) fn page_text(pdf: &PdfDocument, page: usize) -> Result<String, String> {
    let size = pdf.page_size(page).map_err(|e| e.to_string())?;
    let (w, h) = (size.width_pt, size.height_pt);
    let mut text = String::new();
    let mut runs = Vec::new();
    for glyph in pdf.page_glyphs(page).map_err(|e| e.to_string())? {
        text.push_str(&glyph.text);
        let r = glyph.rect.map(|r| top_left(r, h)).unwrap_or_default();
        runs.push(
            json!({"text":glyph.text,"x":r.x0,"y":r.y0,"width":r.x1-r.x0,"height":r.y1-r.y0,
            "normalized":[r.x0/w,r.y0/h,r.x1/w,r.y1/h]}),
        );
    }
    Ok(json!({"text":text,"widthPt":w,"heightPt":h,"runs":runs}).to_string())
}

fn rect(r: TextRect) -> Value {
    json!({"x0":r.x0,"x1":r.x1,"y0":r.y0,"y1":r.y1})
}

pub(super) fn search_document(pdf: &PdfDocument, query: &str) -> Result<String, String> {
    if query.is_empty() {
        return Ok("[]".into());
    }
    let mut hits = Vec::new();
    for page in 0..pdf.page_count() {
        let h = pdf.page_size(page).map_err(|e| e.to_string())?.height_pt;
        let mut text = String::new();
        let mut boxes = Vec::new();
        for glyph in pdf.page_glyphs(page).map_err(|e| e.to_string())? {
            let r = glyph.rect.map(|r| top_left(r, h));
            for c in glyph.text.chars() {
                boxes.push((text.len(), c, r));
                text.push(c);
            }
        }
        let mut cursor = 0;
        for (start, _) in text.match_indices(query) {
            while boxes[cursor].0 < start {
                cursor += 1;
            }
            let mut end = cursor;
            let mut lines = Vec::new();
            let mut line = None;
            let mut bounds = None;
            while end < boxes.len() && boxes[end].0 < start + query.len() {
                let (_, c, r) = boxes[end];
                if c == '\n' {
                    if let Some(r) = line.take() {
                        lines.push(rect(r));
                    }
                } else if let Some(r) = r {
                    extend(&mut line, r);
                    extend(&mut bounds, r);
                }
                end += 1;
            }
            if let Some(r) = line {
                lines.push(rect(r));
            }
            let snippet: String = boxes[cursor.saturating_sub(24)..(end + 24).min(boxes.len())]
                .iter()
                .map(|b| b.1)
                .collect();
            hits.push(json!({"pageIndex":page,"text":query,"snippet":snippet,"rect":rect(bounds.unwrap_or_default()),"rects":lines}));
        }
    }
    serde_json::to_string(&hits).map_err(|e| e.to_string())
}

fn extend(bounds: &mut Option<TextRect>, r: TextRect) {
    let b = bounds.get_or_insert(r);
    b.x0 = b.x0.min(r.x0);
    b.y0 = b.y0.min(r.y0);
    b.x1 = b.x1.max(r.x1);
    b.y1 = b.y1.max(r.y1);
}

#[test]
fn converts_pdf_point_rectangles_to_top_left() {
    let r = top_left(
        TextRect {
            x0: 4.,
            x1: 10.,
            y0: 60.,
            y1: 74.,
        },
        100.,
    );
    assert_eq!(rect(r), json!({"x0":4.,"x1":10.,"y0":26.,"y1":40.}));
}
