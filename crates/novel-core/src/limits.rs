use std::io::{self, BufRead, Read};
use std::sync::atomic::{AtomicBool, Ordering};

pub const RPC_LIMIT: usize = 100_000_000;
pub enum Frame {
    Data(Vec<u8>),
    TooLarge,
}
/// Drain an oversized frame through its newline without retaining its payload.
pub fn read_frame(reader: &mut impl BufRead, limit: usize) -> io::Result<Option<Frame>> {
    let mut bytes = Vec::new();
    let mut oversized = false;
    let mut seen = false;
    loop {
        let chunk = reader.fill_buf()?;
        if chunk.is_empty() {
            break;
        }
        seen = true;
        let newline = chunk.iter().position(|b| *b == b'\n');
        let count = newline.map_or(chunk.len(), |n| n + 1);
        let content = if newline.is_some() { count - 1 } else { count };
        if !oversized {
            if content > limit.saturating_add(1).saturating_sub(bytes.len()) {
                oversized = true;
                bytes.clear();
            } else {
                bytes.extend_from_slice(&chunk[..content]);
            }
        }
        reader.consume(count);
        if newline.is_some() {
            break;
        }
    }
    if !seen {
        return Ok(None);
    }
    if oversized {
        return Ok(Some(Frame::TooLarge));
    }
    if bytes.last() == Some(&b'\r') {
        bytes.pop();
    }
    if bytes.len() > limit {
        return Ok(Some(Frame::TooLarge));
    }
    Ok(Some(Frame::Data(bytes)))
}
/// Read all pipe bytes to avoid blocking the engine, retaining at most `limit`.
pub fn read_capped(
    mut reader: impl Read,
    limit: usize,
    overflow: &AtomicBool,
) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut chunk = [0; 16384];
    loop {
        let count = reader.read(&mut chunk)?;
        if count == 0 {
            break;
        }
        let keep = count.min(limit.saturating_sub(bytes.len()));
        bytes.extend_from_slice(&chunk[..keep]);
        if keep < count {
            overflow.store(true, Ordering::SeqCst);
        }
    }
    Ok(bytes)
}
pub fn error_code(message: &str) -> &str {
    if let Some((code, _)) = message.split_once(':') {
        if code.len() >= 2
            && code.len() <= 40
            && code.bytes().all(|b| b.is_ascii_uppercase() || b == b'_')
        {
            return code;
        }
    }
    "IO"
}
pub fn value_bytes(value: &serde_json::Value) -> usize {
    match value {
        serde_json::Value::String(v) => v.len(),
        serde_json::Value::Array(v) => v.iter().map(value_bytes).sum(),
        serde_json::Value::Object(v) => v.iter().map(|(k, v)| k.len() + 32 + value_bytes(v)).sum(),
        _ => 32,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufReader, Cursor};
    #[test]
    fn oversized_frame_does_not_poison_next_request() {
        let mut reader = BufReader::with_capacity(3, Cursor::new(b"123456789\n{}\r\n"));
        assert!(matches!(
            read_frame(&mut reader, 5).unwrap(),
            Some(Frame::TooLarge)
        ));
        assert!(matches!(read_frame(&mut reader, 5).unwrap(), Some(Frame::Data(v)) if v == b"{}"));
        assert!(read_frame(&mut reader, 5).unwrap().is_none());
    }
    #[test]
    fn accepts_exact_limit_and_unterminated_last_frame() {
        let mut reader = Cursor::new(b"12345\r\nabc");
        assert!(
            matches!(read_frame(&mut reader, 5).unwrap(), Some(Frame::Data(v)) if v == b"12345")
        );
        assert!(matches!(read_frame(&mut reader, 5).unwrap(), Some(Frame::Data(v)) if v == b"abc"));
    }
    #[test]
    fn rejects_oversized_unterminated_frame() {
        assert!(matches!(
            read_frame(&mut Cursor::new(b"123456"), 5).unwrap(),
            Some(Frame::TooLarge)
        ));
    }
    #[test]
    fn capped_pipe_is_drained_and_overflow_signalled() {
        let source = vec![b'x'; 200_000];
        let mut reader = Cursor::new(&source);
        let overflow = AtomicBool::new(false);
        let kept = read_capped(&mut reader, 100, &overflow).unwrap();
        assert_eq!(kept.len(), 100);
        assert_eq!(reader.position(), source.len() as u64);
        assert!(overflow.load(Ordering::SeqCst));
    }
    #[test]
    fn exact_pipe_limit_is_not_overflow() {
        let overflow = AtomicBool::new(false);
        assert_eq!(
            read_capped(Cursor::new(b"12345"), 5, &overflow).unwrap(),
            b"12345"
        );
        assert!(!overflow.load(Ordering::SeqCst));
    }
    #[test]
    fn filesystem_details_are_not_error_codes() {
        assert_eq!(error_code("Permission denied (os error 13)"), "IO");
        assert_eq!(error_code("C:\\user\\private"), "IO");
        assert_eq!(error_code("CONFLICT: changed"), "CONFLICT");
        assert_eq!(error_code("wrong input: secret"), "IO");
    }
}
