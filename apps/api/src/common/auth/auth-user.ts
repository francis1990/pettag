import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** Usuario autenticado, cargado de la BD por el guard (activo y no borrado). */
export interface AuthUser {
  id: string;
  email: string;
  status: 'ACTIVE';
  createdAt: Date;
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
