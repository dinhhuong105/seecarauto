import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import { AuthException } from "../auth/auth.errors";
import {
  RateLimitService,
  type RateLimitKind,
} from "../redis/rate-limit.service";

// Public rate-limit guard (API_SPEC §16): 100 requests/min/IP for
// public GET endpoints (kind `publicGet`, fail-open per the existing
// rule — Redis down means the limit is temporarily off, never a 503).
// Client IP uses the same extraction as the login endpoint
// (`req.ip ?? "unknown"`). Every response carries
// X-RateLimit-Limit/Remaining/Reset; exceeding the limit answers 429
// RATE_LIMITED with `retryAfter` (AuthExceptionFilter copies it onto
// the Retry-After header).
//
// M03-03 (D-03): the identifier lookup must use the SAME 100/min/IP
// numbers but FAIL-CLOSED when Redis is down (in-memory fallback), so
// a Redis outage cannot open the door to code brute force. The kind is
// selected per handler with @UseRateLimitKind("identifierLookup") — the
// guard class stays PublicRateLimitGuard (the guard-coverage tripwire
// only allows exactly this guard class on public handlers), and the
// default stays `publicGet` for every other public endpoint.
export const RATE_LIMIT_KIND_KEY = "ratelimit:kind";

/** Overrides the rate-limit kind for one handler (default `publicGet`). */
export const UseRateLimitKind = (kind: RateLimitKind) =>
  SetMetadata(RATE_LIMIT_KIND_KEY, kind);

@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimit: RateLimitService,
    // Reflector is @Optional with a local default — same reason as
    // PermissionsGuard: a context that re-requires the module graph
    // (jest.resetModules) loads a second copy of the Reflector class
    // token, which the framework's provider cannot satisfy.
    @Optional() private readonly reflector: Reflector = new Reflector(),
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const ip = request.ip ?? "unknown";
    const kind =
      this.reflector.getAllAndOverride<RateLimitKind>(RATE_LIMIT_KIND_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? "publicGet";
    const result = await this.rateLimit.check(kind, ip);
    response.setHeader("X-RateLimit-Limit", String(result.limit));
    response.setHeader("X-RateLimit-Remaining", String(result.remaining));
    response.setHeader("X-RateLimit-Reset", String(result.resetAt));
    if (!result.allowed) {
      throw AuthException.rateLimited(
        Math.max(1, result.resetAt - Math.floor(Date.now() / 1000)),
      );
    }
    return true;
  }
}
