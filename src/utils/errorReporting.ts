// Process memory only. Do not retain thrown objects, messages, stacks or identifiers.
const counts = { RENDER_TYPE: 0, RENDER_RANGE: 0, RENDER: 0 };
export type RenderCode = keyof typeof counts;

export function renderCode(error: unknown): RenderCode {
  try {
    if (error instanceof TypeError) return "RENDER_TYPE";
    if (error instanceof RangeError) return "RENDER_RANGE";
  } catch {
    // Even inspecting a thrown proxy can fail.
  }
  return "RENDER";
}

export function reportAppError(error: unknown) {
  const code = renderCode(error);
  counts[code] = Math.min(99, counts[code] + 1);
}

export function sessionReport() {
  return { ...counts };
}
