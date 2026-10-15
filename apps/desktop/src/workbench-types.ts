export type WorkbenchNode = {
  id: string;
  parent: string;
  kind: string;
  title: string;
  path: string;
  status: string;
  memo: string;
  order: number;
};
export type WorkbenchDoc = {
  id: string;
  pid: string;
  node: WorkbenchNode;
  content: string;
  revision: string;
  eol: string;
  dirty: boolean;
  saving: boolean;
  conflict?: string;
  saveError?: string;
};
export type WorkbenchPanel =
  | "explorer"
  | "search"
  | "snippets"
  | "export"
  | "plugins"
  | "settings"
  | "research";
