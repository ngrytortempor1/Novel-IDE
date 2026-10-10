import path from "node:path";

/** Both Rust's extended Windows paths and Node's ordinary paths refer to the
 * same workspace. Compare them in a common namespace before checking scope. */
export function relativeWithin(
  root: string,
  file: string,
  flavor = path,
): string {
  const relative = flavor.relative(
    flavor.toNamespacedPath(root),
    flavor.toNamespacedPath(file),
  );
  if (
    !relative ||
    flavor.isAbsolute(relative) ||
    relative.split(flavor.sep).includes("..")
  ) {
    throw new Error("PATH: workspace外です");
  }
  return relative;
}
