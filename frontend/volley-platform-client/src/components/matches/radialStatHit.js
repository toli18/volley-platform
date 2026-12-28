function isInert(el) {
  if (!(el instanceof Element)) return true;
  return getComputedStyle(el).pointerEvents === "none";
}

export function hitRadialTarget(clientX, clientY) {
  const stack =
    typeof document.elementsFromPoint === "function"
      ? document.elementsFromPoint(clientX, clientY)
      : [document.elementFromPoint(clientX, clientY)];
  for (const el of stack) {
    if (!el || isInert(el)) continue;
    const btn = el.closest?.("[data-radial-action], [data-radial-group]");
    if (!btn) return null;
    if (btn.dataset.radialAction) {
      return { kind: "action", action: btn.dataset.radialAction, groupId: btn.dataset.radialGroup || null };
    }
    return { kind: "group", groupId: btn.dataset.radialGroup };
  }
  return null;
}
