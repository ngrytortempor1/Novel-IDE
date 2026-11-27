declare module "js-yaml" {
  export function load(
    str: string,
    options?: {
      filename?: string;
      json?: boolean;
      schema?: unknown;
    },
  ): unknown;
}
