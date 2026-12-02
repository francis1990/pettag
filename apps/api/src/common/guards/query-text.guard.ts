import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { findTextProblem, TEXT_PROBLEM_MESSAGES } from '../validation/text-safety';

/**
 * Aplica las mismas reglas de texto a la query string. Los pipes solo ven la query cuando un
 * handler declara @Query(), así que `GET /pets?x=%00` pasaba (QA N-03); este guard global la
 * cubre aunque ningún handler la use.
 */
@Injectable()
export class QueryTextGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const query = context.switchToHttp().getRequest<{ query?: unknown }>().query;
    const problem = findTextProblem(query);
    if (problem) throw new BadRequestException(TEXT_PROBLEM_MESSAGES[problem]);
    return true;
  }
}
