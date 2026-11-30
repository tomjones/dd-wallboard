import type { IncomingMessage } from 'node:http';
import { HttpError } from './respond';

/** Largest JSON body any route accepts. A data request for 500 widgets is about 20 KB. */
export const MAX_BODY_BYTES = 256 * 1024;

/** Reads and parses a JSON body. An empty body reads as undefined. */
export function readJsonBody(
  req: IncomingMessage,
  limit: number = MAX_BODY_BYTES,
): Promise<unknown> {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    // Let the rest drain so the 413 reaches the client.
    req.resume();
    return Promise.reject(tooLarge(limit));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        req.off('data', onData);
        req.resume();
        reject(tooLarge(limit));
        return;
      }
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.once('error', (error) => {
      if (!failed) reject(error);
    });
    req.once('end', () => {
      if (failed) return;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'invalid_json', 'The request body is not valid JSON.'));
      }
    });
  });
}

function tooLarge(limit: number): HttpError {
  return new HttpError(
    413,
    'body_too_large',
    `The request body is larger than ${Math.round(limit / 1024)} KB.`,
    { Connection: 'close' },
  );
}
