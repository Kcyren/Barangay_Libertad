export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string) => new HttpError(400, msg);
export const unauthorized = (msg = 'Please log in.') => new HttpError(401, msg);
export const forbidden = (msg = 'You are not allowed to do this.') => new HttpError(403, msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, msg);
export const conflict = (msg: string) => new HttpError(409, msg);

/** Throws if a Supabase query returned an error. */
export function check<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
  if (result.error) {
    const err = new HttpError(500, 'Database error.');
    (err as HttpError & { cause?: unknown }).cause = result.error;
    throw err;
  }
  return result.data;
}
