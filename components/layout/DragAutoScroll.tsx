'use client';

import { useEffect } from 'react';

/**
 * Όταν σέρνετε μια κάρτα (pipeline, οικόπεδα, έργα, leads…) κοντά στην άκρη,
 * ο πίνακας κυλάει μόνος του δεξιά / αριστερά (και η σελίδα πάνω / κάτω),
 * ώστε να φτάνετε σε στήλες που δεν φαίνονται. Ισχύει για όλους τους πίνακες.
 */
export function DragAutoScroll() {
  useEffect(() => {
    const EDGE = 90; const MAX = 24;
    let raf = 0; let vx = 0; let vy = 0; let box: HTMLElement | null = null; let dragging = false;
    const scrollableX = (el: Element | null): HTMLElement | null => {
      for (let n = el as HTMLElement | null; n && n !== document.body; n = n.parentElement) {
        const ox = getComputedStyle(n).overflowX;
        if ((ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth + 1) return n;
      }
      return null;
    };
    const speed = (dist: number) => (dist < EDGE ? Math.ceil(((EDGE - dist) / EDGE) * MAX) : 0);
    const loop = () => {
      if (!dragging || (!vx && !vy)) { raf = 0; return; }
      if (box && vx) box.scrollLeft += vx;
      if (vy) window.scrollBy(0, vy);
      raf = requestAnimationFrame(loop);
    };
    const onOver = (e: DragEvent) => {
      dragging = true;
      box = scrollableX(document.elementFromPoint(e.clientX, e.clientY));
      vx = 0;
      if (box) {
        const r = box.getBoundingClientRect();
        const left = Math.max(r.left, 0); const right = Math.min(r.right, window.innerWidth);
        if (e.clientX > right - EDGE && box.scrollLeft + box.clientWidth < box.scrollWidth) vx = speed(right - e.clientX);
        else if (e.clientX < left + EDGE && box.scrollLeft > 0) vx = -speed(e.clientX - left);
      }
      vy = e.clientY > window.innerHeight - EDGE ? speed(window.innerHeight - e.clientY) : e.clientY < EDGE ? -speed(e.clientY) : 0;
      if ((vx || vy) && !raf) raf = requestAnimationFrame(loop);
    };
    const stop = () => { dragging = false; vx = 0; vy = 0; box = null; };
    document.addEventListener('dragover', onOver);
    document.addEventListener('dragend', stop);
    document.addEventListener('drop', stop);
    return () => {
      document.removeEventListener('dragover', onOver);
      document.removeEventListener('dragend', stop);
      document.removeEventListener('drop', stop);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
