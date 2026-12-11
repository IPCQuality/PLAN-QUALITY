export function syncModalScrollLockFromDom(): void {
  const hasOverlay = Boolean(document.querySelector('.app-sheet-overlay'));
  document.documentElement.classList.toggle('modal-scroll-locked', hasOverlay);
  document.body.classList.toggle('modal-scroll-locked', hasOverlay);
}
