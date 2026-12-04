/**
 * One call of the treg API of the hub (`treg serve`): POST <TREG_API_URL>/call with the key as a bearer token, a timeout,
 * a byte cap and a strict parse. The key never goes into an error text or a log line.
 */
import type { TregConfig } from '../env.js';
import { readCapped } from './xsource.js';

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 2 * 1024 * 1024;

export interface TregRequest {
  tool: string;
  params: Record<string, unknown>;
  case: string;
  max_usd: number;
}

/** A failed call. `status` is the HTTP status of treg, or null when no answer came. */
export class TregError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
  ) {
    super(message);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The `output` of a good answer. Throws TregError on a transport error, a non-2xx answer, an `error` or a `status` that is not 2xx. */
export async function tregCall(treg: TregConfig, req: TregRequest, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(`${treg.url}/call`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: `Bearer ${treg.key}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(req),
    });
  } catch (err) {
    throw new TregError(null, `treg ${req.tool}: no answer (${err instanceof Error ? err.name : 'error'})`);
  }
  const body = await readCapped(res, MAX_BYTES).catch(() => null);
  if (res.status < 200 || res.status > 299) throw new TregError(res.status, `treg ${req.tool}: HTTP ${res.status}`);
  if (!body) throw new TregError(res.status, `treg ${req.tool}: the answer is empty or larger than ${MAX_BYTES} bytes`);
  let data: unknown;
  try {
    data = JSON.parse(body.toString('utf8'));
  } catch {
    throw new TregError(res.status, `treg ${req.tool}: the answer is not JSON`);
  }
  if (!isRecord(data)) throw new TregError(res.status, `treg ${req.tool}: the answer is not an object`);
  if (data.error !== undefined && data.error !== null) throw new TregError(res.status, `treg ${req.tool}: the call failed`);
  const status = data.status;
  if (typeof status !== 'number' || status < 200 || status > 299) throw new TregError(res.status, `treg ${req.tool}: upstream status ${typeof status === 'number' ? status : 'missing'}`);
  if (data.output === undefined || data.output === null) throw new TregError(res.status, `treg ${req.tool}: the answer has no output`);
  return data.output;
}
