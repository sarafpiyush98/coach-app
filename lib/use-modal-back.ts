"use client";

import { useEffect, useRef } from "react";
import { setNativeOpenModalCount } from "@/lib/native-bridge";

interface ModalStackEntry {
  id: number;
  close: () => void;
}

const modalCloseStack: ModalStackEntry[] = [];
let nextModalId = 1;
let listenersAttached = false;

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  const node = target as { tagName?: unknown; isContentEditable?: unknown };
  if (node.isContentEditable === true) {
    return true;
  }
  const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function closeTopModal(): void {
  const top = modalCloseStack.pop();
  if (!top) {
    return;
  }
  setNativeOpenModalCount(modalCloseStack.length);
  top.close();
}

function handleMonarchBack(): void {
  closeTopModal();
}

function handleKeyDown(e: KeyboardEvent): void {
  if (e.key !== "Escape") {
    return;
  }
  if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
    return;
  }
  if (modalCloseStack.length === 0) {
    return;
  }
  e.preventDefault();
  closeTopModal();
}

function ensureListeners(): void {
  if (listenersAttached || typeof window === "undefined") {
    return;
  }
  window.addEventListener("monarch:back", handleMonarchBack);
  window.addEventListener("keydown", handleKeyDown);
  listenersAttached = true;
}

function cleanupListenersIfEmpty(): void {
  if (!listenersAttached || modalCloseStack.length > 0 || typeof window === "undefined") {
    return;
  }
  window.removeEventListener("monarch:back", handleMonarchBack);
  window.removeEventListener("keydown", handleKeyDown);
  listenersAttached = false;
}

export function useModalBackDismiss(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      return;
    }

    ensureListeners();
    const id = nextModalId++;
    modalCloseStack.push({
      id,
      close: () => onCloseRef.current(),
    });
    setNativeOpenModalCount(modalCloseStack.length);

    return () => {
      const idx = modalCloseStack.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        modalCloseStack.splice(idx, 1);
        setNativeOpenModalCount(modalCloseStack.length);
      }
      cleanupListenersIfEmpty();
    };
  }, [open]);
}
