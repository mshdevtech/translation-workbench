// A drag handle on the right edge of a side panel (M8 item 11). Drag to resize, double-click to
// reset, or focus it and use the arrow keys. The width is kept within the panel's limits and
// remembered per project when the drag ends.
import { useRef } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { clampWidth, keyStep, type Panel, PANELS } from '../logic/layout.ts';
import { useUi } from '../ui.ts';

export function ResizeHandle({ panel, label }: { panel: Panel; label: string }) {
  const { t } = useI18n();
  const width = useUi((s) => s.widths[panel]);
  const setWidth = useUi((s) => s.setWidth);
  const drag = useRef<{ x: number; w: number } | undefined>(undefined);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag.current = { x: e.clientX, w: width };
    e.currentTarget.setPointerCapture(e.pointerId);
    document.body.style.cursor = 'col-resize';
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setWidth(panel, drag.current.w + e.clientX - drag.current.x, false);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setWidth(panel, drag.current.w + e.clientX - drag.current.x, true);
    drag.current = undefined;
    document.body.style.cursor = '';
  };

  return (
    <Tip text={t('help.panel.resize')} quiet>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={PANELS[panel].min}
        aria-valuemax={PANELS[panel].max}
        aria-valuenow={width}
        tabIndex={0}
        className="relative z-10 -mx-[3px] w-[6px] shrink-0 cursor-col-resize outline-none hover:bg-blue-300/60 focus-visible:bg-blue-400/70"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => setWidth(panel, PANELS[panel].initial, true)}
        onKeyDown={(e) => {
          const step = keyStep(e.key, e.shiftKey);
          if (step !== 0) {
            e.preventDefault();
            setWidth(panel, clampWidth(panel, width + step), true);
          } else if (e.key === 'Home' || e.key === 'Enter') {
            e.preventDefault();
            setWidth(panel, PANELS[panel].initial, true);
          }
        }}
      />
    </Tip>
  );
}
