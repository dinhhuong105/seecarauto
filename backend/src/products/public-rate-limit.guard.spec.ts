import { Reflector } from "@nestjs/core";
import { AuthException } from "../auth/auth.errors";
import type { RateLimitService } from "../redis/rate-limit.service";
import {
  PublicRateLimitGuard,
  UseRateLimitKind,
} from "./public-rate-limit.guard";

// PublicRateLimitGuard unit tests (M03-03, D-03): the guard class stays
// exactly PublicRateLimitGuard (the guard-coverage tripwire only allows
// this class on public handlers), and the rate-limit KIND is selected
// per handler with @UseRateLimitKind — the lookup endpoint must use the
// fail-closed `identifierLookup` kind (100/min/IP), everything else the
// fail-open `publicGet` default. No HTTP/DB/Redis.

class TestController {
  @UseRateLimitKind("identifierLookup")
  lookup() {
    return "lookup";
  }

  plain() {
    return "plain";
  }
}

function makeContext(
  controller: object,
  handler: (...args: unknown[]) => unknown,
) {
  const response = { setHeader: jest.fn() };
  return {
    context: {
      switchToHttp: () => ({
        getRequest: () => ({ ip: "203.0.113.7" }),
        getResponse: () => response,
      }),
      getHandler: () => handler,
      getClass: () => controller,
    } as never,
    response,
  };
}

function makeGuard(check: jest.Mock) {
  const rateLimit = { check } as unknown as RateLimitService;
  return new PublicRateLimitGuard(rateLimit, new Reflector());
}

describe("PublicRateLimitGuard kind selection (M03-03, D-03)", () => {
  it("uses the identifierLookup kind on a handler decorated with @UseRateLimitKind", async () => {
    const check = jest.fn().mockResolvedValue({
      allowed: true,
      limit: 100,
      remaining: 99,
      resetAt: 1700000000,
    });
    const guard = makeGuard(check);
    const controller = new TestController();
    const { context, response } = makeContext(controller, controller.lookup);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).toHaveBeenCalledWith("identifierLookup", "203.0.113.7");
    expect(response.setHeader).toHaveBeenCalledWith("X-RateLimit-Limit", "100");
    expect(response.setHeader).toHaveBeenCalledWith(
      "X-RateLimit-Remaining",
      "99",
    );
  });

  it("defaults to publicGet on an undecorated handler", async () => {
    const check = jest.fn().mockResolvedValue({
      allowed: true,
      limit: 100,
      remaining: 99,
      resetAt: 1700000000,
    });
    const guard = makeGuard(check);
    const controller = new TestController();
    const { context } = makeContext(controller, controller.plain);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).toHaveBeenCalledWith("publicGet", "203.0.113.7");
  });

  it("answers 429 RATE_LIMITED when the limit is exceeded", async () => {
    const check = jest.fn().mockResolvedValue({
      allowed: false,
      limit: 100,
      remaining: 0,
      resetAt: Math.floor(Date.now() / 1000) + 30,
    });
    const guard = makeGuard(check);
    const controller = new TestController();
    const { context } = makeContext(controller, controller.lookup);
    const error = await guard.canActivate(context).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthException);
    expect(error as AuthException).toMatchObject({
      status: 429,
      response: { error: "RATE_LIMITED" },
    });
  });
});
