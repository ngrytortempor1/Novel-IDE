export function needsWrappedImeFallback(
  taHeight: number,
  taTop: number,
  cursorTop: number,
  lineHeight: number,
): boolean {
  if (!Number.isFinite(lineHeight) || lineHeight <= 0) return false;
  if (!Number.isFinite(taHeight) || taHeight < lineHeight * 0.5) return true;
  if (
    Number.isFinite(taTop) &&
    Number.isFinite(cursorTop) &&
    Math.abs(taTop - cursorTop) > lineHeight * 0.5
  ) {
    return true;
  }
  return false;
}
