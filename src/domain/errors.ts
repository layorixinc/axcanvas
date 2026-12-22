export class GraphError extends Error {
  code: string;
  info: Record<string, unknown>;
  constructor(code: string, message: string, info: Record<string, unknown> = {}) { super(message); this.code = code; this.info = info; }
}
