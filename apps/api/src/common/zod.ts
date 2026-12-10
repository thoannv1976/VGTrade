import { applyDecorators } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import { z } from 'zod';

/** Document a Zod schema as the OpenAPI request body. */
export function ZodApiBody(schema: z.ZodType) {
  return applyDecorators(
    ApiBody({ schema: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as never }),
  );
}

/** Parse untrusted input; ZodError is mapped to 422 VALIDATION_FAILED by the exception filter. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  return schema.parse(input);
}
