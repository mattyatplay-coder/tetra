---
name: backend-controller
description: Scaffold new Express controllers, routes, and Zod validation for AgentOS backend. Use when adding new API endpoints, CRUD operations, or backend features. Covers controller functions, route middleware chains, Zod schemas, Prisma queries, and error handling patterns.
version: 1.0.0
---

# backend-controller — AgentOS Backend Scaffold Guide

## 1. File Structure

```
backend/src/
├── controllers/   fooController.ts       # One file per resource
├── routes/        fooRoutes.ts           # One file per resource
├── middleware/    validation.ts          # Shared Zod schemas live here
└── index.ts                             # Register with app.use()
```

**Naming convention:** `<resource>Controller.ts` / `<resource>Routes.ts` (camelCase resource name).

---

## 2. Controller Pattern

```typescript
// backend/src/controllers/fooController.ts
import { Request, Response } from 'express';
import prisma from '../prisma';

// Helper: parse JSON fields stored as strings in SQLite
const parseFooJsonFields = (foo: any) => {
  if (!foo) return foo;
  return {
    ...foo,
    tags: foo.tags
      ? typeof foo.tags === 'string'
        ? foo.tags.startsWith('[')
          ? JSON.parse(foo.tags)
          : [foo.tags]
        : foo.tags
      : [],
    metadata: foo.metadata
      ? typeof foo.metadata === 'string'
        ? JSON.parse(foo.metadata)
        : foo.metadata
      : null,
  };
};

// CREATE
export const createFoo = async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;
    const { name, description, tags } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }

    const foo = await prisma.foo.create({
      data: {
        projectId,
        name,
        description,
        tags: tags ? JSON.stringify(tags) : null,
      },
    });

    res.status(201).json(parseFooJsonFields(foo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create foo' });
  }
};

// LIST
export const getFoos = async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;
    const { sessionId } = req.query;

    const where: any = { projectId };
    if (sessionId) where.sessionId = sessionId;

    const foos = await prisma.foo.findMany({
      where,
      include: {
        bars: { orderBy: { index: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.json(foos.map(parseFooJsonFields));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch foos' });
  }
};

// GET ONE
export const getFooById = async (req: Request, res: Response) => {
  try {
    const { fooId } = req.params;

    const foo = await prisma.foo.findUnique({ where: { id: fooId } });
    if (!foo) return res.status(404).json({ error: 'Foo not found' });

    res.json(parseFooJsonFields(foo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch foo' });
  }
};

// UPDATE
export const updateFoo = async (req: Request, res: Response) => {
  try {
    const { fooId } = req.params;
    const { name, description } = req.body;

    const foo = await prisma.foo.update({
      where: { id: fooId },
      data: { name, description },
    });

    res.json(parseFooJsonFields(foo));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update foo' });
  }
};

// DELETE
export const deleteFoo = async (req: Request, res: Response) => {
  try {
    const { fooId } = req.params;

    await prisma.foo.delete({ where: { id: fooId } });
    res.status(204).send();
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete foo' });
  }
};
```

Key rules:

- All handlers are `async` arrow functions exported individually (not class methods).
- Always `try/catch`; log with `console.error(error)` then return 500.
- JSON array/object fields written with `JSON.stringify()`, read with `JSON.parse()` guarded by a `typeof === 'string'` check.
- Inline guard for required params before hitting Prisma (return 400).

---

## 3. Route Pattern

```typescript
// backend/src/routes/fooRoutes.ts
import { Router } from 'express';
import { createFoo, getFoos, getFooById, updateFoo, deleteFoo } from '../controllers/fooController';
import { enforceLock } from '../middleware/enforceLock';
import { withAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validation';
import { createFooSchema, updateFooSchema } from '../middleware/validation';

// mergeParams: true is REQUIRED for nested routes so /:projectId reaches the controller
const router = Router({ mergeParams: true });

// Read-only — auth only
router.get('/', withAuth, getFoos);
router.get('/:fooId', withAuth, getFooById);

// Mutations — auth → validate body → controller
router.post('/', withAuth, validateBody(createFooSchema), createFoo);

// Mutations on existing entities — auth → lock check → validate → controller
router.patch(
  '/:fooId',
  withAuth,
  enforceLock('foo', 'fooId'),
  validateBody(updateFooSchema),
  updateFoo
);
router.delete('/:fooId', withAuth, enforceLock('foo', 'fooId'), deleteFoo);

export default router;
```

Middleware chain order (always):

1. `withAuth` — authentication
2. ownership middleware (if per-user scoping needed)
3. `enforceLock(entityType, paramName)` — mutation guard (PATCH/PUT/DELETE only)
4. `validateBody(schema)` — Zod validation
5. controller function

`mergeParams: true` is mandatory on any router mounted under a parameterized path (e.g., `/api/projects/:projectId/foos`). Without it, `req.params.projectId` is undefined in the controller.

---

## 4. Validation Pattern

Add schemas to `backend/src/middleware/validation.ts` in the relevant section:

```typescript
// In validation.ts — add to the appropriate section
import { z } from 'zod';

export const createFooSchema = z.object({
  name: z.string().min(1, 'Name is required').max(200, 'Name too long'),
  description: z.string().max(5000).optional(),
  tags: z.array(z.string()).max(20, 'Maximum 20 tags allowed').optional(),
  // P0 Security: always cap array sizes and string lengths
});

export const updateFooSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(5000).optional(),
  })
  .passthrough(); // .passthrough() for update schemas that may carry unknown fields
```

Validators available in `validation.ts`:

| Function                    | Validates                                                      |
| --------------------------- | -------------------------------------------------------------- |
| `validateBody<T>(schema)`   | `req.body` — replaced with parsed/coerced data                 |
| `validateQuery<T>(schema)`  | `req.query` — use `z.coerce.number()` for numeric query params |
| `validateParams<T>(schema)` | `req.params` — for UUID format enforcement                     |

Shared primitives already in `validation.ts`:

- `uuidSchema` — `z.string().uuid('Invalid UUID format')`
- `paginationSchema` — `page` + `limit` with coercion and defaults

---

## 5. Error Handling

| Status | When to use                           | Response shape                                                   |
| ------ | ------------------------------------- | ---------------------------------------------------------------- |
| 400    | Missing/invalid input (manual checks) | `{ error: 'Name is required' }`                                  |
| 400    | Zod validation failure (automatic)    | `{ error: 'Validation failed', details: [{path, message}] }`     |
| 404    | Record not found                      | `{ error: 'Foo not found' }`                                     |
| 409    | Conflict (duplicate unique field)     | `{ error: 'Foo with that name already exists' }`                 |
| 423    | Entity is locked (from `enforceLock`) | `{ error: '...is locked...', lockStatus, entityType, entityId }` |
| 500    | Unexpected error                      | `{ error: 'Failed to create foo' }`                              |

Pattern for 404 + update in one shot:

```typescript
const existing = await prisma.foo.findUnique({ where: { id: fooId } });
if (!existing) return res.status(404).json({ error: 'Foo not found' });
```

---

## 6. Prisma Access

Import the singleton (never instantiate `new PrismaClient()` directly in controllers):

```typescript
// Correct — uses the shared singleton that prevents hot-reload duplication
import prisma from '../prisma';

// Wrong — creates a second client
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
```

`backend/src/prisma.ts` pattern:

```typescript
import { PrismaClient } from '@prisma/client';

declare global {
  var prisma: PrismaClient | undefined;
}

export const prisma = global.prisma || new PrismaClient();
if (process.env.NODE_ENV !== 'production') global.prisma = prisma;
export default prisma;
```

Common query patterns:

```typescript
// findMany with conditional where + relations
const foos = await prisma.foo.findMany({
  where: { projectId, ...(sessionId ? { sessionId } : {}) },
  include: { bars: { orderBy: { index: 'asc' } } },
  orderBy: { createdAt: 'asc' },
});

// findUnique with select (lean query for lock checks)
const foo = await prisma.foo.findUnique({
  where: { id: fooId },
  select: { lockStatus: true },
});

// create with JSON serialization
const foo = await prisma.foo.create({
  data: { projectId, name, tags: JSON.stringify(tags) },
});

// update
const foo = await prisma.foo.update({
  where: { id: fooId },
  data: { name, updatedAt: new Date() },
});

// updateMany (bulk shift pattern used in scene shots)
await prisma.sceneShot.updateMany({
  where: { sceneId, index: { gte: index } },
  data: { index: { increment: 1 } },
});
```

---

## 7. Registering the Route in index.ts

Routes are registered directly in `backend/src/index.ts` — there is no separate route index barrel.

Add two lines in the imports block and route registration block:

```typescript
// 1. Import (add near similar resources, ~line 109-200)
import fooRoutes from './routes/fooRoutes';

// 2. Register (add in the PROTECTED ROUTES section, ~line 297-320)
// Nested under project:
app.use('/api/projects/:projectId/foos', fooRoutes);

// Top-level (non-project-scoped):
app.use('/api/foos', fooRoutes);
```

For nested project resources, the URL pattern is always:
`/api/projects/:projectId/<resource>` → mounted router with `mergeParams: true`.

---

## 8. Common Gotchas

**JSON fields stored as strings** — SQLite stores arrays/objects as JSON strings. Always guard before parsing:

```typescript
// Safe parse helper pattern (copy from sceneController.ts)
tags: typeof tags === 'string' ? JSON.parse(tags) : (tags ?? []);
```

**`mergeParams: true` is not optional** — any router mounted under a path with parameters (`:projectId`, `:sceneId`) must use `Router({ mergeParams: true })` or parent params are invisible to controllers.

**`enforceLock` on every mutation route** — any PATCH/PUT/DELETE on a lockable entity (`element`, `generation`, `scene`, `character`) must have `enforceLock(entityType, paramName)` in the chain. Returns 423 with override header support.

**Always add to `index.ts`** — routes are not auto-discovered. Forgetting the `app.use()` registration means the endpoint simply 404s with no error.

**Schema placement** — all Zod schemas go in `backend/src/middleware/validation.ts`, grouped by section comment. Do not create per-controller schema files.

**No route barrel** — `backend/src/routes/` has no `index.ts` barrel file. Each route file is imported directly into `backend/src/index.ts`.

**`withAuth` skipped in dev** — `withAuth` is a no-op when `NODE_ENV !== 'production'` but must still be included so the route is protected in production.

## Model routing (MVM 2026-07-22)

Dispatch this skill's work with `model: sonnet-5` (claude-sonnet-5) — CEO-approved MVM audit
(.gsd/mvm-audit-2026-07-22.md); override registry:
`configs/routes/stage-routing.json` `skill_overrides`. Escalate to the
session model on ambiguity or repeated failure.
