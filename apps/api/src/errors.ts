export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message?: string, statusCode = 400) {
    super(message ?? code);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function errorCodeOf(error: unknown): string {
  if (isAppError(error)) {
    return error.code;
  }
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return 'ERR_INTERNAL';
}
