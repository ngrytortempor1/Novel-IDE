use serde_json::{json, Value};
fn xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn ruby(base: &str, reading: &str, format: &str) -> Value {
    let (kind, body) = match format {
        "docx" => (
            "openxml",
            format!(
                r#"<w:r><w:ruby><w:rubyPr><w:rubyAlign w:val="center"/><w:hps w:val="11"/><w:hpsRaise w:val="22"/><w:hpsBaseText w:val="22"/><w:lid w:val="ja-JP"/></w:rubyPr><w:rt><w:r><w:rPr><w:sz w:val="11"/></w:rPr><w:t>{}</w:t></w:r></w:rt><w:rubyBase><w:r><w:t>{}</w:t></w:r></w:rubyBase></w:ruby></w:r>"#,
                xml(reading),
                xml(base)
            ),
        ),
        "pdf" => (
            "typst",
            format!(
                "#novelruby({}, {})",
                serde_json::to_string(base).unwrap(),
                serde_json::to_string(reading).unwrap()
            ),
        ),
        _ => (
            "html",
            format!("<ruby>{}<rt>{}</rt></ruby>", xml(base), xml(reading)),
        ),
    };
    json!({"t":"RawInline","c":[kind,body]})
}
fn split(text: &str, format: &str) -> Vec<Value> {
    let chars: Vec<char> = text.chars().collect();
    let mut out = vec![];
    let mut plain = String::new();
    let mut i = 0;
    while i < chars.len() {
        if matches!(chars[i], '｜' | '|') {
            let mut end_base = i + 1;
            while end_base < chars.len()
                && end_base - i <= 80
                && !chars[end_base].is_whitespace()
                && !matches!(chars[end_base], '《' | '》' | '｜' | '|')
            {
                end_base += 1;
            }
            if end_base > i + 1 && chars.get(end_base) == Some(&'《') {
                let mut end_reading = end_base + 1;
                while end_reading < chars.len()
                    && end_reading - end_base <= 80
                    && !chars[end_reading].is_whitespace()
                    && !matches!(chars[end_reading], '《' | '》')
                {
                    end_reading += 1;
                }
                if end_reading > end_base + 1 && chars.get(end_reading) == Some(&'》') {
                    if !plain.is_empty() {
                        out.push(json!({"t":"Str","c":plain}));
                        plain.clear();
                    }
                    out.push(ruby(
                        &chars[i + 1..end_base].iter().collect::<String>(),
                        &chars[end_base + 1..end_reading].iter().collect::<String>(),
                        format,
                    ));
                    i = end_reading + 1;
                    continue;
                }
            }
        }
        plain.push(chars[i]);
        i += 1;
    }
    if !plain.is_empty() {
        out.push(json!({"t":"Str","c":plain}));
    }
    out
}
// Transform prose inline nodes only, preserving code, links and raw blocks.
pub fn ruby_inlines(ast: &mut Value, format: &str) {
    if let Some(items) = ast.as_array_mut() {
        let mut result = Vec::with_capacity(items.len());
        for mut item in items.drain(..) {
            if item["t"] == "Str" {
                result.extend(split(item["c"].as_str().unwrap_or(""), format));
            } else {
                ruby_inlines(&mut item, format);
                result.push(item);
            }
        }
        *items = result;
    } else if let Some(obj) = ast.as_object_mut() {
        if obj
            .get("t")
            .and_then(Value::as_str)
            .is_some_and(|t| matches!(t, "Code" | "CodeBlock" | "RawInline" | "RawBlock"))
        {
            return;
        }
        if let Some(content) = obj.get_mut("c") {
            ruby_inlines(content, format);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ruby_preserves_unicode_and_escapes_xml() {
        let mut ast = json!([{ "t":"Para", "c":[{"t":"Str","c":"前｜𠮷&《よし》後"},{"t":"Code","c":[["",[],[]],"｜漢字《かんじ》"]}]}]);
        ruby_inlines(&mut ast, "docx");
        assert_eq!(ast[0]["c"][0]["c"], "前");
        assert!(ast[0]["c"][1]["c"][1].as_str().unwrap().contains("𠮷&amp;"));
        assert_eq!(ast[0]["c"][3]["t"], "Code");
    }
}
