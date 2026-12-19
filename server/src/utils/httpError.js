// An error whose message is safe to send to the client. The code is for the
// client program: it can react to a code without reading the message.
export class HttpError extends Error {
  constructor(status, message, { details, code, retryAfterSeconds } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// One message for every limit, so it does not reveal which one was reached.
export function tooManyRequests(retryAfterSeconds) {
  return new HttpError(429, 'Too many requests, try again later', { retryAfterSeconds });
}
