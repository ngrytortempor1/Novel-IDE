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
        let expected = patch
            .get("before")
            .map(|v| v.as_str().ok_or("SCHEMA: patch before"))
            .transpose()?;
        boundaries.insert(start as usize);
        boundaries.insert(end as usize);
        ranges.push((start as usize, end as usize, replacement, expected));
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
    for (start, end, replacement, expected) in &ranges {
        if expected.is_some_and(|text| text != &before[offsets[start]..offsets[end]]) {
            return Err(error("CONFLICT", "範囲パッチの変更前本文が一致しません。取得した現在版の本文とコードポイント位置を確認してください"));
        }
        size = size - (offsets[end] - offsets[start]) + replacement.len();
    }
    if size > 20_000_000 {
        return Err(error("LIMIT", "提案された原稿はUTF-8 20MBまでです"));
    }
    let mut output = String::with_capacity(size);
    let mut previous = 0;
    for (start, end, replacement, _) in ranges {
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
    fn matching_coordinates_alone_do_not_accept_the_wrong_original_text() {
        let original = "𠮷😀\r\n琥珀色の鍵。";
        assert!(proposed_text(
            original,
            &json!({"patches":[{"start":6,"end":7,"before":"は","text":""}]})
        )
        .unwrap_err()
        .contains("CONFLICT"));
        assert_eq!(
            proposed_text(
                original,
                &json!({"patches":[{"start":4,"end":7,"before":"琥珀色","text":"琥珀色"}]})
            )
            .unwrap(),
            original
        );
        assert_eq!(
            proposed_text(
                original,
                &json!({"patches":[{"start":2,"end":4,"before":"\r\n","text":"\n"}]})
            )
            .unwrap(),
            "𠮷😀\n琥珀色の鍵。"
        );
        assert!(proposed_text(
            original,
            &json!({"patches":[{"start":2,"end":2,"before":"文字","text":"追加"}]})
        )
        .is_err());
        assert!(proposed_text(
            original,
            &json!({"patches":[{"start":0,"end":1,"before":null,"text":"吉"}]})
        )
        .is_err());
    }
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
    #[test]
    fn generated_unicode_edits_roundtrip_and_reject_out_of_bounds() {
        // Reproducible property coverage, independent of UTF-8 byte offsets.
        let alphabet = [
            '　', '𠮷', '🐈', 'e', '\u{301}', '\r', '\n', '「', '」', 'a',
        ];
        let mut seed = 0x5a17_b49du32;
        let mut choose = |limit: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as usize % limit
        };
        for _ in 0..512 {
            let count = choose(65);
            let original: Vec<char> = (0..count)
                .map(|_| alphabet[choose(alphabet.len())])
                .collect();
            let before: String = original.iter().collect();
            let start = choose(count + 1);
            let end = start + choose(count - start + 1);
            let replacement_len = choose(17);
            let replacement: String = (0..replacement_len)
                .map(|_| alphabet[choose(alphabet.len())])
                .collect();
            let removed: String = original[start..end].iter().collect();
            let edited = proposed_text(
                &before,
                &json!({"patches":[{"start":start,"end":end,"before":removed,"text":replacement}]}),
            )
            .unwrap();
            let expected: String = original[..start]
                .iter()
                .copied()
                .chain(replacement.chars())
                .chain(original[end..].iter().copied())
                .collect();
            assert_eq!(edited, expected);
            let restored = proposed_text(
                &edited,
                &json!({"patches":[{"start":start,"end":start+replacement_len,"before":replacement,"text":removed}]}),
            )
            .unwrap();
            assert_eq!(restored, before);
            assert!(proposed_text(
                &before,
                &json!({"patches":[{"start":0,"end":count+1,"text":""}]}),
            )
            .is_err());
        }
    }
}
