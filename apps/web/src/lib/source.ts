// Quotes a function from a contract's source exactly as committed (bundled as text), with its line numbers, so a
// page can show the lines the explorer verified without a second copy that could drift from them.

export interface SourceExcerpt {
  /** 1-based line numbers, inclusive. */
  start: number;
  end: number;
  text: string;
}

/** The NatSpec/doc comment above `function <name>(` and the function body up to its closing brace; null when absent. */
export function functionExcerpt(source: string, name: string): SourceExcerpt | null {
  const lines = source.split('\n');
  const at = lines.findIndex((l) => new RegExp(`^\\s*function ${name}\\(`).test(l));
  if (at < 0) return null;
  let first = at;
  while (first > 0 && /^\s*\/\/\//.test(lines[first - 1]!)) first--;
  const indent = /^\s*/.exec(lines[at]!)![0];
  const last = lines.findIndex((l, i) => i > at && l === indent + '}');
  if (last < 0) return null;
  const body = lines.slice(first, last + 1).map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l));
  return { start: first + 1, end: last + 1, text: body.join('\n') };
}
