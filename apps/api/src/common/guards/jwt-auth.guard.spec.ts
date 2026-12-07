import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import {
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from '../../modules/users/auth.constants';

const SECRET = 'unit-test-secret-'.padEnd(48, 'x');
const UUID = '3f2b8c1e-9a4d-4e6b-8c1f-2d7a5b9e0c11';
const SID = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

function makeJwt() {
  return new JwtService({
    secret: SECRET,
    signOptions: {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: '15m',
    },
    verifyOptions: { algorithms: [JWT_ALGORITHM], issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
  });
}

function ctx(authorization?: string) {
  const request: { headers: Record<string, string | undefined>; user?: unknown } = {
    headers: { authorization },
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  const jwt = makeJwt();
  const findFirst = jest.fn();
  const prisma = { userSession: { findFirst } } as unknown as PrismaService;
  const dbUser = { id: UUID, email: 'ana@example.com', status: 'ACTIVE', createdAt: new Date() };
  const guard = new JwtAuthGuard(jwt, prisma);
  beforeEach(() => findFirst.mockReset().mockResolvedValue({ user: dbUser }));
  const raw = new JwtService({ secret: SECRET }); // sin opciones: para forjar tokens

  it('acepta un token válido y expone un AuthUser cargado de la BD', async () => {
    const token = await jwt.signAsync({ sub: UUID, sid: SID });
    const { context, request } = ctx(`Bearer ${token}`);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(dbUser);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: SID,
          userId: UUID,
          revokedAt: null,
          user: { status: 'ACTIVE', deletedAt: null },
        }),
      }),
    );
  });

  it('rechaza (401) si la sesión no existe/está revocada, o el usuario no está activo', async () => {
    const token = await jwt.signAsync({ sub: UUID, sid: SID });
    findFirst.mockResolvedValueOnce(null);
    await expect(guard.canActivate(ctx(`Bearer ${token}`).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    findFirst.mockResolvedValueOnce({ user: { ...dbUser, status: 'DISABLED' } });
    await expect(guard.canActivate(ctx(`Bearer ${token}`).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('no consulta la BD si el token es inválido', async () => {
    await expect(guard.canActivate(ctx('Bearer basura').context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('el token emitido usa HS256, iss/aud/15m y no lleva email', async () => {
    const token = await jwt.signAsync({ sub: UUID, sid: SID });
    const [h, p] = token.split('.').slice(0, 2).map((x) => JSON.parse(Buffer.from(x, 'base64url').toString()));
    expect(h.alg).toBe('HS256');
    expect(p).toMatchObject({ sub: UUID, sid: SID, iss: JWT_ISSUER, aud: JWT_AUDIENCE });
    expect(p.exp - p.iat).toBe(900);
    expect(p).not.toHaveProperty('email');
  });

  const rejects = async (authorization?: string) => {
    const { context } = ctx(authorization);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  };

  it('rechaza sin cabecera, sin Bearer o con token vacío/basura', async () => {
    await rejects(undefined);
    await rejects('Basic abc');
    await rejects('Bearer ');
    await rejects('Bearer basura');
  });

  it('rechaza un token firmado con el literal público antiguo (10 años)', async () => {
    const old = new JwtService({ secret: 'development-only-secret-change-me' });
    const token = await old.signAsync(
      { sub: UUID, sid: SID },
      { expiresIn: '10y', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
    );
    await rejects(`Bearer ${token}`);
  });

  it('rechaza HS512 y HS384 aunque tengan el secreto correcto', async () => {
    for (const algorithm of ['HS512', 'HS384'] as const) {
      const token = await raw.signAsync(
        { sub: UUID, sid: SID },
        { algorithm, expiresIn: '15m', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
      );
      await rejects(`Bearer ${token}`);
    }
  });

  it('rechaza alg none', async () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const token = `${enc({ alg: 'none', typ: 'JWT' })}.${enc({
      sub: UUID,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      exp: now + 900,
    })}.`;
    await rejects(`Bearer ${token}`);
  });

  it('rechaza un token sin iss o sin aud, o con otros', async () => {
    await rejects(`Bearer ${await raw.signAsync({ sub: UUID, sid: SID }, { expiresIn: '15m' })}`);
    await rejects(
      `Bearer ${await raw.signAsync({ sub: UUID, sid: SID }, { expiresIn: '15m', issuer: JWT_ISSUER })}`,
    );
    await rejects(
      `Bearer ${await raw.signAsync(
        { sub: UUID, sid: SID },
        { expiresIn: '15m', issuer: 'otro', audience: JWT_AUDIENCE },
      )}`,
    );
  });

  it('rechaza un token caducado y uno sin exp', async () => {
    const opts = { issuer: JWT_ISSUER, audience: JWT_AUDIENCE };
    await rejects(`Bearer ${await raw.signAsync({ sub: UUID, sid: SID }, { ...opts, expiresIn: '-10s' })}`);
    await rejects(`Bearer ${await raw.signAsync({ sub: UUID, sid: SID }, opts)}`);
  });

  it.each([
    ['sin sub', {}],
    ['sub objeto', { sub: { not: '' } }],
    ['sub número', { sub: 1 }],
    ['sub array', { sub: [UUID] }],
    ['sub no UUID', { sub: 'no-es-uuid' }],
    ['sub vacío', { sub: '' }],
    ['sin sid (token anterior a Auth v2)', { sub: UUID }],
    ['sid no UUID', { sub: UUID, sid: 'x' }],
    ['sid objeto', { sub: UUID, sid: { not: '' } }],
  ])('rechaza un token firmado válido %s', async (_n, payload) => {
    const token = await raw.signAsync(payload, {
      expiresIn: '15m',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    await rejects(`Bearer ${token}`);
  });
});
