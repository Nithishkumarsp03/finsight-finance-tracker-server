function validate(schema, source = 'body') {
  return (req, res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: issues[0]?.message || 'Invalid request payload',
          details: issues,
        },
      });
    }
    req[source] = parsed.data;
    return next();
  };
}

module.exports = { validate };
