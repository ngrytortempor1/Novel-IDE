import path from "node:path";
import fs from "node:fs";

type PathInspection = {
  realpathSync: (file: string) => string;
  lstatSync: (file: string) => { isSymbolicLink(): boolean };
};

/** Resolve Windows short-name aliases while rejecting every linked component
 * beneath the physical workspace. A canonical target alone cannot prove that
 * the original path did not traverse a symbolic link. */
export function trustedPathWithin(
  rootPath: string,
  file: string,
  io: PathInspection = fs,
  flavor = path,
): string {
  const root = io.realpathSync(rootPath);
  const canonical = io.realpathSync(file);
  relativeWithin(root, canonical, flavor);
  let check = flavor.resolve(file);
  for (;;) {
    if (io.lstatSync(check).isSymbolicLink()) throw new Error("PATH: symlink");
    if (
      !flavor.relative(
        flavor.toNamespacedPath(root),
        flavor.toNamespacedPath(io.realpathSync(check)),
      )
    )
      return canonical;
    const parent = flavor.dirname(check);
    if (parent === check) throw new Error("PATH: workspace外です");
    check = parent;
  }
}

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
