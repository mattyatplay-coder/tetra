---
name: frontend-page
description: Scaffold new Next.js App Router pages for AgentOS studio. Use when adding a new page under /projects/[id]/, creating page-level components, or wiring up data loading. Covers 'use client' pages, projectId extraction, dynamic imports, data fetching, modal state, toast feedback, and StudioShell integration.
version: 1.0.0
---

# Skill: Scaffold AgentOS Studio Page

## 1. File Structure

Pages live at:

```
frontend/src/app/projects/[id]/{page-name}/page.tsx
```

Heavy components (editors, canvases, panels with WebGL/canvas/large deps) are imported via `dynamic()` with `{ ssr: false }`. Light UI components (cards, modals with no heavy deps) are imported statically.

## 2. Page Template

`'use client'` is always line 1 — no exceptions for studio pages.

Extract `projectId` from `useParams()`, not from a `params` prop:

```tsx
'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { fetchAPI } from '@/lib/api';
import { toast } from 'sonner';
import { PageLayout } from '@/components/layout/PageLayout';
import { Skeleton } from '@/components/ui/Skeleton';

interface Item {
  id: string;
  name: string;
}

export default function MyNewPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  const loadItems = useCallback(async () => {
    try {
      const data = await fetchAPI(`/projects/${projectId}/items`);
      setItems(data);
    } catch {
      toast.error('Failed to load items');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  if (loading) return <Skeleton className="h-96 w-full" />;

  return (
    <PageLayout title="My New Page">
      {items.map(item => (
        <div key={item.id}>{item.name}</div>
      ))}
    </PageLayout>
  );
}
```

## 3. Layout Integration

`app/projects/[id]/layout.tsx` wraps every studio page automatically:

```tsx
'use client';

import { StudioShell } from '@/components/layout/StudioShell';
import { SessionProvider } from '@/context/SessionContext';

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <StudioShell>{children}</StudioShell>
    </SessionProvider>
  );
}
```

Individual pages render only their own content — no `StudioShell`, no `SessionProvider` wrapper in the page file. `useSession()` is available in any child because the layout already provides it.

## 4. Data Loading Pattern

Always wrap fetch in `useCallback` so the `useEffect` dependency is stable. Always use the `finally` block to clear loading state.

```tsx
const loadItems = useCallback(async () => {
  try {
    const data = await fetchAPI(`/projects/${projectId}/items`);
    setItems(data);
  } catch {
    toast.error('Failed to load items');
  } finally {
    setLoading(false);
  }
}, [projectId]);

useEffect(() => {
  loadItems();
}, [loadItems]);
```

Use `fetchAPI` from `@/lib/api` (handles auth headers, base URL, JSON parsing). Never use raw `fetch()` in studio pages.

## 5. Modal State Pattern

Pair a boolean open-state with a nullable selected-item state:

```tsx
const [isCreateOpen, setIsCreateOpen] = useState(false);
const [selectedItem, setSelectedItem] = useState<Item | null>(null);

// To open edit modal:
// setSelectedItem(item); setIsCreateOpen(true);

// In JSX:
<CreateModal
  open={isCreateOpen}
  item={selectedItem}
  onClose={() => {
    setIsCreateOpen(false);
    setSelectedItem(null);
  }}
  onSuccess={() => {
    setIsCreateOpen(false);
    setSelectedItem(null);
    loadItems();
  }}
/>;
```

For delete confirmation, use a typed target object so the modal knows what it's deleting:

```tsx
const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
```

Real example from elements/page.tsx:

```tsx
const [deleteTarget, setDeleteTarget] = useState<{
  id?: string;
  name: string;
  isBatch: boolean;
  ids?: string[];
} | null>(null);
```

## 6. Dynamic Imports

Use `dynamic()` for any component that imports canvas, WebGL, three.js, heavy editors, or large modal suites. Always use the named-export form with `.then(m => m.ComponentName)`:

```tsx
import dynamic from 'next/dynamic';

const CharacterProfileEditor = dynamic(
  () =>
    import('@/components/foundry/CharacterProfileEditor').then(mod => mod.CharacterProfileEditor),
  { ssr: false }
);

const MeshViewer3D = dynamic(
  () => import('@/components/foundry/MeshViewer3D').then(mod => mod.MeshViewer3D),
  { ssr: false }
);
```

Statically-imported components that are fine without `dynamic()`:

```tsx
// Light UI — import directly
import { CharacterPickerGrid } from '@/components/foundry/CharacterPickerGrid';
import { PageLayout } from '@/components/layout/PageLayout';
import { DeleteConfirmationModal } from '@/components/ui/DeleteConfirmationModal';
```

Dynamic imports are used in 14 of the studio pages. When in doubt, use `dynamic()`.

## 7. Common Gotchas

- Always `'use client'` at line 1. Studio pages are never server components.
- Extract `projectId` as `params.id as string` from `useParams()`. Never destructure from a `params` prop.
- Import `fetchAPI` (and `uploadFile`, `patchFormData`, `BACKEND_URL` if needed) from `@/lib/api`, not raw `fetch`.
- Use `toast` from `sonner` for all user-facing feedback. Import: `import { toast } from 'sonner'`.
- Do not add `StudioShell` or `SessionProvider` inside the page — the shared layout already provides them.
- If you need the active session, pull it from `useSession()`: `const { selectedSessionId, sessions } = useSession()`.
- If you need sidebar collapse state: `const { isCollapsed: isSidebarCollapsed } = useSidebarStore()` from `@/lib/sidebarStore`.
- After any mutation (create/delete/update), call the `load*` callback to refresh data rather than mutating state directly.

---

<!-- skill-master: frontend-page v1.0.0 -->

## Model routing (MVM 2026-07-22)

Dispatch this skill's work with `model: sonnet-5` (claude-sonnet-5) — CEO-approved MVM audit
(.gsd/mvm-audit-2026-07-22.md); override registry:
`configs/routes/stage-routing.json` `skill_overrides`. Escalate to the
session model on ambiguity or repeated failure.
