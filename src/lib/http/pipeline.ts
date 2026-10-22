import { randomUUID } from "node:crypto";
import type { ZodType } from "zod";
import type { Tx } from "../db/client";
import { AppError, isAppError, toErrorResponse, type ErrorBody } from "../errors";
import { serverEnv } from "../env";
import { logger, type Logger } from "../observability/logger";
import { reportError } from "../observability/reporter";
import { assertSameOrigin } from "./request";

/**
 * The request pipeline (Tech_0.7.1, Tech_0.7.2). Every Server Action and Route Handler is
 * treated like a public endpoint and runs the same steps:
 *
 *   authenticate -> validate input (Zod) -> resolve scope and authorise -> run in a transaction
 *   -> (the handler writes audit and outbox rows in that same transaction) -> respond
 *
 * Failures never leak internals: an AppError becomes a stable code and a safe message, anything
 * else becomes a generic 500 and is reported. Every operation registers itself so the
 * tenant-isolation suite can verify that each one has a cross-tenant negative test (Tech_1.3.5).
 */

export type OperationMeta = {
  name: string;
  kind: "action" | "route" | "service";
  /** False only for deliberately public operations (landing, health, public reader). */
  tenantScoped: boolean;
};

export const operationRegistry = new Map<string, OperationMeta>();

export function registerOperation(meta: OperationMeta): void {
  operationRegistry.set(meta.name, meta);
}

export type PipelineSteps<Actor, Scope> = {
  /** Resolves who is calling from the request context (cookies, tokens). Throws `unauthenticated`. */
  authenticate: (ctx: StepContext) => Promise<Actor>;
  /** Resolves the tenant scope and checks permissions with the validated input. Throws `forbidden` or `not_found`. */
  authorize: (actor: Actor, input: unknown, ctx: StepContext) => Promise<Scope>;
  /** Runs `fn` inside a transaction scoped to the resolved tenant. */
  transact: <R>(scope: Scope, fn: (tx: Tx) => Promise<R>) => Promise<R>;
};

export type StepContext = {
  requestId: string;
  request?: Request;
  log: Logger;
};

export type HandlerArgs<I, Actor, Scope> = {
  input: I;
  actor: Actor;
  scope: Scope;
  tx: Tx;
  requestId: string;
  log: Logger;
};

export type OperationDef<I, O, Actor, Scope> = {
  name: string;
  input: ZodType<I>;
  tenantScoped?: boolean;
  handler: (args: HandlerArgs<I, Actor, Scope>) => Promise<O>;
};

export type ActionResult<O> = { ok: true; data: O } | { ok: false; error: ErrorBody["error"] };

function newRequestId(request?: Request): string {
  return request?.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
}

function describe(error: unknown, name: string, requestId: string, log: Logger) {
  if (isAppError(error)) {
    log.info("operation rejected", { operation: name, code: error.code });
  } else {
    log.error("operation failed", {
      operation: name,
      error: error instanceof Error ? error.message : String(error),
    });
    reportError(error, { operation: name, requestId });
  }
  return toErrorResponse(error);
}

export function createPipeline<Actor, Scope>(steps: PipelineSteps<Actor, Scope>) {
  async function execute<I, O>(
    def: OperationDef<I, O, Actor, Scope>,
    rawInput: unknown,
    ctx: StepContext,
  ): Promise<O> {
    const actor = await steps.authenticate(ctx);
    const parsed = def.input.safeParse(rawInput);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join(".") || "_";
        (fields[path] ??= []).push(issue.message);
      }
      throw AppError.validation("Check the highlighted fields and try again.", fields);
    }
    const scope = await steps.authorize(actor, parsed.data, ctx);
    return steps.transact(scope, (tx) =>
      def.handler({ input: parsed.data, actor, scope, tx, requestId: ctx.requestId, log: ctx.log }),
    );
  }

  /** A Server Action: takes plain input, returns a result object instead of throwing. */
  function action<I, O>(def: OperationDef<I, O, Actor, Scope>) {
    registerOperation({ name: def.name, kind: "action", tenantScoped: def.tenantScoped ?? true });
    const run = async (rawInput: unknown): Promise<ActionResult<O>> => {
      const requestId = randomUUID();
      const log = logger.child({ requestId });
      try {
        return { ok: true, data: await execute(def, rawInput, { requestId, log }) };
      } catch (error) {
        return { ok: false, error: describe(error, def.name, requestId, log).body.error };
      }
    };
    return Object.assign(run, { operationName: def.name });
  }

  /** A Route Handler: reads JSON (or query for GET), returns a JSON Response. */
  function route<I, O>(
    def: OperationDef<I, O, Actor, Scope>,
    options: { successStatus?: number } = {},
  ) {
    registerOperation({ name: def.name, kind: "route", tenantScoped: def.tenantScoped ?? true });
    const handle = async (request: Request): Promise<Response> => {
      const requestId = newRequestId(request);
      const log = logger.child({ requestId });
      try {
        // CSRF: with sameSite=lax cookies, mutating Route Handlers also check the Origin (Tech_1.1.4).
        assertSameOrigin(request, serverEnv().APP_URL);
        let raw: unknown = {};
        if (request.method === "GET" || request.method === "HEAD") {
          raw = Object.fromEntries(new URL(request.url).searchParams);
        } else {
          const text = await request.text();
          if (text.length > 1_000_000) throw AppError.validation("That request is too large.");
          try {
            raw = text ? JSON.parse(text) : {};
          } catch {
            throw AppError.validation("The request body is not valid JSON.");
          }
        }
        const data = await execute(def, raw, { requestId, request, log });
        return Response.json(data, {
          status: options.successStatus ?? 200,
          headers: { "x-request-id": requestId, "cache-control": "no-store" },
        });
      } catch (error) {
        const { status, body } = describe(error, def.name, requestId, log);
        return Response.json(body, {
          status,
          headers: { "x-request-id": requestId, "cache-control": "no-store" },
        });
      }
    };
    return Object.assign(handle, { operationName: def.name });
  }

  return { action, route };
}

/**
 * Registers a service function in the tenant-isolation registry and returns it unchanged
 * (Tech_1.3.5). Every service that takes an organisation-scoped context must be wrapped, so a
 * missing cross-tenant test fails the suite.
 */
export function defineService<F extends (...args: never[]) => Promise<unknown>>(
  name: string,
  fn: F,
  options: { tenantScoped?: boolean } = {},
): F {
  registerOperation({ name, kind: "service", tenantScoped: options.tenantScoped ?? true });
  return fn;
}
