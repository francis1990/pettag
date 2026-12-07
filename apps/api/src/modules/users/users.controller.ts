import { Body, Controller, HttpCode, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AllowedOriginGuard } from '../../common/guards/allowed-origin.guard';
import { AuthThrottle } from '../../common/throttling/auth-throttle.decorator';
import { ACCESS_TOKEN_TTL_SECONDS } from './auth.constants';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie';
import { SessionsService } from './sessions.service';
import { AuthResult, UsersService } from './users.service';

/**
 * QA N-09: las respuestas de /auth llevan access token y Set-Cookie del refresh; ninguna caché
 * (navegador ni proxy) debe guardarlas. Se fija al entrar al handler: también va en sus 401.
 */
const noStore = (res: Response) => res.setHeader('Cache-Control', 'no-store');

const invalidRefresh = () =>
  new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Invalid or expired session' });

/**
 * Todo el controlador exige `Origin` de CORS_ORIGINS (M1): login y registro también fijan la
 * cookie del refresh, así que un formulario de otro sitio podría iniciar la sesión de la víctima
 * en la cuenta del atacante (login CSRF).
 */
@ApiTags('users')
@UseGuards(AllowedOriginGuard)
@Controller('auth')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
  ) {}

  @AuthThrottle('register')
  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.respond(await this.users.register(dto, req.headers['user-agent']), res);
  }

  @AuthThrottle('login')
  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    return this.respond(await this.users.login(dto, req.headers['user-agent']), res);
  }

  /** Canjea el refresh de la cookie por un access token nuevo y un refresh nuevo (rotación). */
  @AuthThrottle('session')
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    const token = readRefreshCookie(req.cookies);
    if (!token) {
      clearRefreshCookie(res);
      throw invalidRefresh();
    }
    const result = await this.sessions.rotate(token);
    if (!result.ok) {
      if (result.clearCookie) clearRefreshCookie(res);
      throw invalidRefresh();
    }
    setRefreshCookie(res, result.session.refreshToken, result.session.refreshExpiresAt);
    return {
      user: result.user,
      accessToken: result.session.accessToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  /** Revoca la sesión (familia entera del refresh) y borra la cookie. Idempotente. */
  @AuthThrottle('session')
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    noStore(res);
    const token = readRefreshCookie(req.cookies);
    if (token) await this.sessions.revokeByRefreshToken(token);
    clearRefreshCookie(res);
  }

  private respond(result: AuthResult, res: Response) {
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    return result.body;
  }
}
