import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthException } from "../auth/auth.errors";
import { RateLimitService } from "../redis/rate-limit.service";

// Public rate-limit guard (API_SPEC §16): 100 requests/min/IP for
// public GET endpoints (kind `publicGet`, fail-open per the existing
// rule — Redis down means the limit is temporarily off, never a 503).
// Client IP uses the same extraction as the login endpoint
// (`req.ip ?? "unknown"`). Every response carries
// X-RateLimit-Limit/Remaining/Reset; exceeding the limit answers 429
// RATE_LIMITED with `retryAfter` (AuthExceptionFilter copies it onto
// the Retry-After header).
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimit: RateLimitService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const ip = request.ip ?? "unknown";
    const result = await this.rateLimit.check("publicGet", ip);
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
