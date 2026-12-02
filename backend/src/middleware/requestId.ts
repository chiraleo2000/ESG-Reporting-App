import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

// Accept caller-supplied correlation ids only when they are short and header-safe.
const SAFE_REQUEST_ID = /^[\w.-]{8,64}$/;

/**
 * Attach a correlation id to every request/response so that log lines and
 * error envelopes can be matched with what a client saw.
 */
export const requestId = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.get(REQUEST_ID_HEADER);
  const id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.locals.requestId = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
};
