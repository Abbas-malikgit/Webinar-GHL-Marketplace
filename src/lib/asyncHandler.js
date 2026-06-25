// Express 4 doesn't catch rejected promises from async handlers, so an
// unhandled DB error would crash the process. Wrap async handlers with this
// to forward rejections to the error middleware.
export const ah = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
