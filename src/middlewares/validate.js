/**
 * Validates and coerces request input with zod schemas.
 *   validate({ body, query, params })
 * Parsed values: req.body (replaced), req.validatedQuery, req.validatedParams.
 * (Express 5 makes req.query read-only, hence the separate properties.)
 * A ZodError is thrown on failure and turned into a 400 by the error handler.
 */
export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    if (params) req.validatedParams = params.parse(req.params);
    if (query) req.validatedQuery = query.parse(req.query);
    if (body) req.body = body.parse(req.body ?? {});
    next();
  };
}
