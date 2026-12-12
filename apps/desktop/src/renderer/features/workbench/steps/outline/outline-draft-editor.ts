import type {
  OutlineDraft,
  SaveOutlineDraftRequest,
  SaveOutlineDraftResult,
} from "@chengtou/contracts";
import { create } from "zustand";
import { refreshOutlineSelection } from "../../../../queries/outlineSelection";
import { queryClient } from "../../../../queries/projects";
import { useNavigation } from "../../../../stores/navigation";

const saveDelayMs = 350;

type DraftKey = ReturnType<typeof outlineDraftKey>;
type DraftEdit = {
  key: DraftKey;
  request: SaveOutlineDraftRequest;
} & (
  | { status: "scheduled" | "saving" | "failed" | "review" }
  | { status: "conflict"; latest: OutlineDraft }
);

export function outlineDraftKey(
  projectId: string,
  scopeVersion?: number,
  analysisRevision?: string,
) {
  return ["outlineDraft", projectId, scopeVersion, analysisRevision] as const;
}

const edits = create<Partial<Record<string, DraftEdit>>>(() => ({}));
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function useOutlineDraftEdit(key: DraftKey) {
  return edits((state) => state[JSON.stringify(key)]);
}

function setEdit(id: string, edit?: DraftEdit) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  edits.setState((state) => {
    const next = { ...state };
    if (edit) next[id] = edit;
    else delete next[id];
    return next;
  }, true);
}

export function cacheDraft(key: DraftKey, draft: OutlineDraft) {
  const [, projectId] = key;
  void queryClient.cancelQueries({ queryKey: key, exact: true });
  queryClient.setQueryData(key, draft);
  void refreshOutlineSelection(queryClient, projectId);
  void queryClient.invalidateQueries({
    queryKey: ["outlineScoreMappings", projectId],
  });
}

function applyResult(
  id: string,
  operation: DraftEdit,
  result: SaveOutlineDraftResult,
) {
  if (edits.getState()[id] !== operation) return;
  if (result.status === "saved") {
    cacheDraft(operation.key, result.draft);
    setEdit(id);
  } else if (result.status === "conflict") {
    setEdit(id, { ...operation, status: "conflict", latest: result.draft });
  } else {
    setEdit(id, { ...operation, status: "failed" });
  }
}

export function saveOutlineEdit(key: DraftKey, expectedVersion?: number) {
  const id = JSON.stringify(key);
  const edit = edits.getState()[id];
  if (!edit || edit.status === "saving") return;
  const operation: DraftEdit = {
    key,
    status: "saving",
    request: {
      ...edit.request,
      expectedVersion: expectedVersion ?? edit.request.expectedVersion,
    },
  };
  setEdit(id, operation);
  void window.projects.saveOutlineDraft(key[1], operation.request).then(
    (result) => applyResult(id, operation, result),
    () => applyResult(id, operation, { status: "failed" }),
  );
}

export function changeOutlineDraft(
  key: DraftKey,
  request: SaveOutlineDraftRequest,
  changed: boolean,
  needsReview: boolean,
) {
  const id = JSON.stringify(key);
  const edit = edits.getState()[id];
  if (edit?.status === "saving") return;
  if (edit?.status === "conflict") {
    setEdit(id, { ...edit, request });
    return;
  }
  if (!changed) {
    setEdit(id);
    return;
  }
  setEdit(id, { key, request, status: needsReview ? "review" : "scheduled" });
  if (!needsReview)
    timers.set(
      id,
      setTimeout(() => saveOutlineEdit(key), saveDelayMs),
    );
}

export function discardOutlineEdit(key: DraftKey) {
  const id = JSON.stringify(key);
  const edit = edits.getState()[id];
  if (edit?.status === "conflict") cacheDraft(key, edit.latest);
  setEdit(id);
}

useNavigation.subscribe((state, previous) => {
  if (state.route === previous.route) return;
  for (const edit of Object.values(edits.getState())) {
    if (edit?.status === "scheduled") saveOutlineEdit(edit.key);
  }
});

window.addEventListener("beforeunload", (event) => {
  // Electron can destroy the renderer as soon as this handler returns.
  for (const [id, edit] of Object.entries(edits.getState())) {
    if (edit && edit.status !== "review" && edit.status !== "conflict") {
      const result = window.projects.flushOutlineDraft(
        edit.key[1],
        edit.request,
      );
      applyResult(id, edit, result);
    }
  }
  const remaining = Object.values(edits.getState())[0];
  if (remaining && !window.projects.discardUnsavedOutlineOnClose()) {
    event.preventDefault();
    event.returnValue = false;
    const projectId = remaining.key[1];
    window.setTimeout(() => {
      useNavigation
        .getState()
        .navigate({ name: "workbench", projectId, step: "outline" });
    }, 0);
  }
});
