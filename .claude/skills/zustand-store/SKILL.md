---
name: zustand-store
description: Scaffold new Zustand stores for AgentOS frontend state management. Use when adding new page state, feature state, or cross-cutting state. Covers interface-typed flat stores, persist middleware, subscribeWithSelector, and the document model pattern.
version: 1.0.0
status: working
---

# Zustand Store Scaffold — AgentOS

## 1. File Structure

**Simple (page or feature state):**

```
frontend/src/lib/stores/useFooStore.ts
```

**Cross-cutting (no page dependency, shared app-wide):**

```
frontend/src/lib/fooStore.ts
```

Rules:

- Always prefix the export with `use` (`useFooStore`), even for cross-cutting stores.
- Name the TypeScript interface `FooStore` (no `use` prefix on the type).
- One store per domain. Do not combine unrelated slices into a single file.
- Add `'use client';` at the top only when the store uses browser-only APIs (localStorage, `crypto.randomUUID`, etc.) or is imported by Server Components that need a client boundary marker.

---

## 2. Basic Store Pattern

Interface-typed with `create<FooStore>((set, get) => ({...}))`. State and actions live in the same object — no reducer separation, no slices.

```typescript
import { create } from 'zustand';

// Types for domain objects
export interface ColorCorrection {
  id: string;
  clipId: string;
  enabled: boolean;
  exposure: number; // -2 to +2 EV
  saturation: number; // 0 to 2 (1 = neutral)
}

// Store interface — state fields + action signatures together
export interface ColorCorrectionStore {
  // State
  corrections: Record<string, ColorCorrection>;
  activeClipId: string | null;
  colorPanelOpen: boolean;
  copiedCorrection: ColorCorrection | null;

  // Actions
  setCorrection: (clipId: string, correction: Partial<ColorCorrection>) => void;
  resetCorrection: (clipId: string) => void;
  copyCorrection: (clipId: string) => void;
  setActiveClip: (clipId: string | null) => void;
  toggleColorPanel: () => void;

  // Selectors-as-methods (use get() internally)
  getCorrection: (clipId: string) => ColorCorrection;
  hasCorrection: (clipId: string) => boolean;
}

// Helper outside the store — no closure over stale state
const createDefaultCorrection = (clipId: string): ColorCorrection => ({
  id: `cc-${clipId}`,
  clipId,
  enabled: true,
  exposure: 0,
  saturation: 1,
});

export const useColorCorrectionStore = create<ColorCorrectionStore>((set, get) => ({
  // Initial state
  corrections: {},
  activeClipId: null,
  colorPanelOpen: false,
  copiedCorrection: null,

  // Partial merge with spread — deep merge nested objects explicitly
  setCorrection: (clipId, correction) => {
    set(state => {
      const existing = state.corrections[clipId] || createDefaultCorrection(clipId);
      return {
        corrections: {
          ...state.corrections,
          [clipId]: { ...existing, ...correction },
        },
      };
    });
  },

  // Reset to defaults — spread a fresh object, never mutate
  resetCorrection: clipId => {
    set(state => ({
      corrections: {
        ...state.corrections,
        [clipId]: createDefaultCorrection(clipId),
      },
    }));
  },

  // Use get() to read current state inside an action
  copyCorrection: clipId => {
    const correction = get().corrections[clipId];
    if (correction) {
      set({ copiedCorrection: { ...correction } });
    }
  },

  setActiveClip: clipId => {
    set({ activeClipId: clipId });
    // Chain further reads/writes with get() after set()
    if (clipId && !get().corrections[clipId]) {
      get().setCorrection(clipId, {});
    }
  },

  // Toggle pattern — always use functional set for derived booleans
  toggleColorPanel: () => set(state => ({ colorPanelOpen: !state.colorPanelOpen })),

  // Selector-as-method — never use hooks, use get()
  getCorrection: clipId => get().corrections[clipId] || createDefaultCorrection(clipId),
  hasCorrection: clipId => !!get().corrections[clipId],
}));
```

---

## 3. Persist Middleware

Use `persist(...)` when state must survive a page refresh. Wrap the store factory and add a `name` key — this becomes the `localStorage` key.

```typescript
'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface ModelSelectionStore {
  selectedModel: string | null;
  hasSeenPrompt: boolean;
  setSelectedModel: (modelId: string | null) => void;
  markPromptAsSeen: () => void;
}

// Note the extra () after create<...>() — required when using middleware
export const useModelSelectionStore = create<ModelSelectionStore>()(
  persist(
    set => ({
      selectedModel: null,
      hasSeenPrompt: false,
      setSelectedModel: modelId => set({ selectedModel: modelId }),
      markPromptAsSeen: () => set({ hasSeenPrompt: true }),
    }),
    {
      name: 'agentos-model-selection', // localStorage key
    }
  )
);
```

For per-project mode preferences with richer state:

```typescript
export const useModeStore = create<ModeState>()(
  persist(
    (set, get) => ({
      mode: null,
      modeEnabled: false,
      projectModes: {},

      setMode: mode => set({ mode }),

      setProjectMode: (projectId, mode) =>
        set(state => ({
          projectModes: { ...state.projectModes, [projectId]: mode },
        })),

      getProjectMode: projectId => {
        const state = get();
        return state.projectModes[projectId] || state.mode;
      },
    }),
    {
      name: 'agentos-mode',
      // Optionally restrict which keys are persisted:
      // partialize: (state) => ({ mode: state.mode, projectModes: state.projectModes }),
    }
  )
);
```

Rules:

- Always namespace the `name` with `agentos-` to avoid collisions.
- Use `partialize` to exclude ephemeral state (loading flags, open panels) from storage.
- Do not persist callbacks, refs, or objects that cannot round-trip through JSON.

---

## 4. subscribeWithSelector

Import from `zustand/middleware`. Use when a component or effect needs to react to a specific slice of state changing without re-rendering on every store update, or when you need to subscribe outside React (e.g., in a service or effect).

```typescript
import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

// useShotStore uses this pattern — types imported from a separate types file
// for stores with 50+ fields to keep the store file readable
export const useShotStore = create<ShotStudioState>()(
  subscribeWithSelector((set, get) => ({
    // ...state and actions
  }))
);

// Subscribe outside React — e.g., in a service or layout effect
const unsub = useShotStore.subscribe(
  state => state.activeDocument?.engine.model,
  (model, prevModel) => {
    if (model !== prevModel) console.log('Model changed:', model);
  }
);
// Call unsub() to clean up
```

When to use `subscribeWithSelector`:

- The store drives derived/computed state in non-React contexts (canvas renderers, WebSocket listeners).
- You need equality-checked subscriptions to prevent unnecessary work (e.g., only re-run when `activeClipId` changes, not on every action).
- A store manages a complex document with many orthogonal sub-states (see Document Model below).

When plain `create` is sufficient:

- Simple UI state (panel open/close, selected item).
- Stores consumed only via `useStore(s => s.field)` selectors in components.

---

## 5. Document Model Pattern

For stores that manage a versioned, undoable document (used in `useShotStore` and `useTimelineHistory`):

- Each **version** is a named tab backed by a full document snapshot.
- `activeDocument` points to the current version's document.
- A **command stack** (`past: ShotAction[]`, `future: ShotAction[]`) drives undo/redo — same idea as `useTimelineHistory`.
- Generation results go into a `history: HistoryEntry[]` array; promoting a result calls `createVersion()` which pushes a new snapshot onto the version stack.
- Ephemeral UI state (panel open flags, loading states, inspector section) lives alongside the document but is never pushed onto the undo stack.

Structure sketch:

```typescript
interface ShotStudioState {
  // Versioned document
  versions: ShotVersion[]; // All open tabs
  activeVersionId: string | null;
  activeDocument: ShotDocument | null; // Derived — versions.find(v => v.id === activeVersionId)?.document

  // Undo/redo
  past: ShotAction[];
  future: ShotAction[];

  // Generation history (separate from undo — append-only)
  history: HistoryEntry[];

  // Ephemeral UI (not pushed to undo stack)
  ui: WorkspaceUI;

  // Actions
  setPromptText: (text: string) => void;
  createVersion: (from: HistoryEntry) => void;
  undo: () => void;
  redo: () => void;
}
```

Use this pattern only when:

1. Users need multi-step undo within a single page session.
2. Multiple named "versions" of the same asset need to coexist as tabs.
3. Generation history needs to be promoted to new editable states.

Do not use it for simple flag/selection state — the overhead of maintaining `past`/`future` stacks is significant.

---

## 6. Naming Conventions

| Thing                     | Convention                    | Example                                       |
| ------------------------- | ----------------------------- | --------------------------------------------- |
| Store hook export         | `useFooStore`                 | `useColorCorrectionStore`                     |
| Store interface           | `FooStore`                    | `ColorCorrectionStore`                        |
| State setter              | `setFoo`                      | `setActiveClip`, `setSelectedModel`           |
| Toggle                    | `toggleFoo`                   | `toggleColorPanel`, `toggleScopesPanel`       |
| Boolean opener            | `setFooOpen`                  | `setColorPanelOpen`, `setLutBrowserOpen`      |
| Loader                    | `loadFoo`                     | `loadSessionHistory`                          |
| Resetter                  | `resetFoo`                    | `resetCorrection`                             |
| Selector-as-method        | `getFoo` / `isFoo` / `hasFoo` | `getCorrection`, `isNeutral`, `hasCorrection` |
| localStorage key          | `agentos-foo`               | `agentos-model-selection`, `agentos-mode` |
| Types file (large stores) | `fooStore.types.ts`           | `shotDocument.types.ts`                       |

---

## 7. Common Gotchas

**Never mutate state directly.** Zustand is immutable — always return a new object from `set()`.

```typescript
// WRONG
setCorrection: (clipId, patch) => {
  get().corrections[clipId] = { ...get().corrections[clipId], ...patch }; // mutates
},

// RIGHT
setCorrection: (clipId, patch) => {
  set(state => ({
    corrections: { ...state.corrections, [clipId]: { ...state.corrections[clipId], ...patch } },
  }));
},
```

**Use `get()` inside actions, not closure variables.** Closures over the initial state go stale.

```typescript
// WRONG — `corrections` is stale after first render
const corrections = get().corrections;
setActiveClip: (clipId) => {
  if (!corrections[clipId]) { ... } // stale!
},

// RIGHT
setActiveClip: (clipId) => {
  if (!get().corrections[clipId]) { ... } // always fresh
},
```

**Avoid stale closures in React callbacks.** When passing a store action into a `useEffect`, `useCallback`, or event handler, read the action at call time via a ref, not a closure:

```typescript
const actionRef = useRef(useFooStore.getState().setFoo);
useEffect(() => {
  useFooStore.subscribe(
    s => s.setFoo,
    fn => {
      actionRef.current = fn;
    }
  );
}, []);
// Use actionRef.current(...) in event handlers
```

**Reset functions must spread the full initial state.** Partial resets leave stale fields.

```typescript
// WRONG — leaves copiedCorrection, clippingAnalysis, etc. as-is
reset: () => set({ corrections: {}, activeClipId: null }),

// RIGHT — return full initial state object
reset: () => set({
  corrections: {},
  activeClipId: null,
  colorPanelOpen: false,
  copiedCorrection: null,
  clippingAnalysis: {},
  lutBrowserOpen: false,
}),
```

**Deep-merge nested objects explicitly.** Zustand's `set()` shallow-merges at the top level only.

```typescript
// Updating a nested wheel inside a correction:
setCorrection: (clipId, patch) => {
  set(state => {
    const existing = state.corrections[clipId] || createDefaultCorrection(clipId);
    return {
      corrections: {
        ...state.corrections,
        [clipId]: {
          ...existing,
          ...patch,
          // Explicit deep merge for nested objects
          lift: patch.lift ? { ...existing.lift, ...patch.lift } : existing.lift,
          gamma: patch.gamma ? { ...existing.gamma, ...patch.gamma } : existing.gamma,
          gain: patch.gain ? { ...existing.gain, ...patch.gain } : existing.gain,
        },
      },
    };
  });
},
```

**Add `partialize` to `persist` when you have unserializable or ephemeral state.** Without it, every field — including loading flags and panel-open booleans — lands in localStorage and can cause hydration drift.

---

<!-- skill-master: zustand-store v1.0.0 -->

## Model routing (MVM 2026-07-22)

Dispatch this skill's work with `model: sonnet-5` (claude-sonnet-5) — CEO-approved MVM audit
(.gsd/mvm-audit-2026-07-22.md); override registry:
`configs/routes/stage-routing.json` `skill_overrides`. Escalate to the
session model on ambiguity or repeated failure.
