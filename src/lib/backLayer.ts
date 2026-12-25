import { useEffect, useRef } from 'react';

// 하단(시스템) 뒤로가기 1회 = 앱 안에서 열린 것 한 단계 닫기.
// 열린 모달/라이트박스/드로어마다 히스토리 엔트리를 하나씩 쌓고,
// 뒤로가기(popstate)가 오면 맨 위 레이어부터 하나씩 닫는다.
// 자체 닫기 버튼으로 닫으면 그때 쌓아 둔 엔트리를 history.back()으로 소비한다.

type Layer = { id: number; close: () => void };
let seq = 0;
const layers: Layer[] = [];
let installed = false;

function ensureInstalled() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', (ev) => {
    const st = (ev.state || null) as { __tlLayer?: number } | null;
    const target = st && typeof st.__tlLayer === 'number' ? st.__tlLayer : 0;
    while (layers.length && layers[layers.length - 1].id !== target) {
      const l = layers.pop() as Layer;
      try {
        l.close();
      } catch {
        /* ignore */
      }
    }
  });
}

export function useBackLayer(active: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    ensureInstalled();
    const id = ++seq;
    layers.push({ id, close: () => closeRef.current() });
    try {
      window.history.pushState({ ...(window.history.state || {}), __tlLayer: id }, '');
    } catch {
      /* ignore */
    }
    return () => {
      const idx = layers.findIndex((l) => l.id === id);
      const wasOpen = idx >= 0;
      if (wasOpen) layers.splice(idx, 1);
      try {
        const st = window.history.state as { __tlLayer?: number } | null;
        if (wasOpen && st && st.__tlLayer === id) window.history.back();
      } catch {
        /* ignore */
      }
    };
  }, [active]);
}
