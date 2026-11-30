/**
 * Newline-delimited JSON, read as it arrives. A line can be split across any
 * number of network chunks, and one chunk can carry many lines.
 */

/** Splits text arriving in pieces into whole lines. */
export class LineSplitter {
  private rest = '';

  /** Adds a chunk and returns the lines it completed, without their newlines. */
  push(chunk: string): string[] {
    const text = this.rest + chunk;
    const parts = text.split('\n');
    this.rest = parts.pop() ?? '';
    return parts.map(trimCr).filter((line) => line.trim() !== '');
  }

  /** The last line, when the stream ended without a newline. */
  flush(): string[] {
    const last = trimCr(this.rest);
    this.rest = '';
    return last.trim() === '' ? [] : [last];
  }
}

function trimCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/** Reads a byte stream of NDJSON and calls `onValue` once per line, in order. */
export async function readNdjson<T>(
  body: ReadableStream<Uint8Array>,
  onValue: (value: T) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const splitter = new LineSplitter();
  const emit = (lines: string[]) => {
    for (const line of lines) {
      let value: T;
      try {
        value = JSON.parse(line) as T;
      } catch {
        continue; // A broken line costs one widget one refresh, not the stream.
      }
      onValue(value);
    }
  };
  const onAbort = () => void reader.cancel().catch(() => {});
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (done) break;
      emit(splitter.push(decoder.decode(value, { stream: true })));
    }
    emit(splitter.push(decoder.decode()));
    emit(splitter.flush());
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      reader.releaseLock();
    } catch {
      // Already released by the cancel.
    }
  }
}
