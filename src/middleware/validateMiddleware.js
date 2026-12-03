import { AppError } from '../utils/apiResponse.js';

export const validateBody = (schema) => {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.errors.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        new AppError(400, details[0]?.message || 'Invalid request payload.', 'VALIDATION_ERROR', details)
      );
    }
    req.validatedBody = result.data;
    return next();
  };
};
