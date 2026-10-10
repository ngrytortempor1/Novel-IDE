use crate::storage::{error, text, Result};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};

/// Code-point ranges preserve CRLF, combining characters and non-BMP text.
pub fn proposed_text(before: &str, params: &Value) -> Result<String> {
    if params.get("after").is_some() && params.get("patches").is_some() {
        return Err(error("SCHEMA", "全文と範囲パッチは同時に指定できません"));
    }
    let Some(patches) = params.get("patches") else {
        return text(params, "after");
    };
    let patches = patches.as_array().ok_or("SCHEMA: patches")?;
    if patches.is_empty() || patches.len() > 64 {
        return Err(error("LIMIT", "範囲パッチは1〜64個です"));
    }
    let total = before.chars().count();
    let mut boundaries = BTreeSet::new();
    let mut ranges = Vec::new();
    let mut previous_end = 0;
    let mut previous_start = None;
    for patch in patches {
        let start = patch["start"].as_u64().ok_or("SCHEMA: patch start")?;
        let end = patch["end"].as_u64().ok_or("SCHEMA: patch end")?;
        if start > end
            || end > total as u64
            || start < previous_end
            || previous_start == Some(start)
        {
            return Err(error(
                "SCHEMA",
                "範囲パッチは原稿内の重ならない昇順の範囲です",
            ));
        }
        let replacement = text(patch, "text")?;
        boundaries.insert(start as usize);
        boundaries.insert(end as usize);
        ranges.push((start as usize, end as usize, replacement));
        previous_start = Some(start);
        previous_end = end;
    }
    let mut offsets = HashMap::new();
    for (position, (byte, _)) in before.char_indices().enumerate() {
        if boundaries.contains(&position) {
            offsets.insert(position, byte);
        }
    }
    offsets.insert(total, before.len());
    let mut size = before.len();
    for (start, end, replacement) in &ranges {
        size = size - (offsets[end] - offsets[start]) + replacement.len();
    }
    if size > 20_000_000 {
        return Err(error("LIMIT", "提案された原稿はUTF-8 20MBまでです"));
    }
    let mut output = String::with_capacity(size);
    let mut previous = 0;
    for (start, end, replacement) in ranges {
        output.push_str(&before[previous..offsets[&start]]);
        output.push_str(&replacement);
        previous = offsets[&end];
    }
    output.push_str(&before[previous..]);
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn patches_preserve_unicode_and_original_line_endings() {
        let before = "　𠮷é\r\n尾😀";
        assert_eq!(
            proposed_text(
                before,
                &json!({"patches":[
                    {"start":1,"end":2,"text":"吉"}, {"start":7,"end":8,"text":"✨"}
                ]})
            )
            .unwrap(),
            "　吉é\r\n尾✨"
        );
        assert_eq!(
            proposed_text(
                before,
                &json!({"patches":[{"start":8,"end":8,"text":"追記"}]})
            )
            .unwrap(),
            format!("{before}追記")
        );
    }
    #[test]
    fn invalid_and_overlapping_ranges_are_rejected() {
        for patches in [
            json!([]),
            json!([{"start":0,"end":4,"text":"x"}]),
            json!([{"start":2,"end":1,"text":"x"}]),
            json!([{"start":0,"end":2,"text":"x"},{"start":1,"end":3,"text":"y"}]),
            json!([{"start":0,"end":0,"text":"x"},{"start":0,"end":0,"text":"y"}]),
        ] {
            assert!(proposed_text("abc", &json!({"patches":patches})).is_err());
        }
        assert!(proposed_text("abc", &json!({"after":"other","patches":[]})).is_err());
    }
}
