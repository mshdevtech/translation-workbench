// A drag handle on the right edge of a side panel (M8 item 11), or on the upper edge of a panel at
// the bottom. Drag to resize, double-click to
// reset, or focus it and use the arrow keys. The width is kept within the panel's limits and
// remembered per project when the drag ends.
import { useRef } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { clampWidth, keyStep, keyStepUp, type Panel, PANELS } from '../logic/layout.ts';
import { useUi } from '../ui.ts';

export function ResizeHandle({ panel, label, axis = 'x' }: { panel: Panel; label: string; axis?: 'x' | 'y' }) {
  const { t } = useI18n();
  const width = useUi((s) => s.widths[panel]);
  const setWidth = useUi((s) => s.setWidth);
  const drag = useRef<{ at: number; w: number } | undefined>(undefined);
  const side = axis === 'x';
  const moved = (e: React.PointerEvent) => (side ? e.clientX - drag.current!.at : drag.current!.at - e.clientY);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    // The panel may be shown smaller than remembered, in a small window: start from what is seen.
    const shown = side ? width : (e.currentTarget.parentElement?.nextElementSibling?.getBoundingClientRect().height ?? width);
    drag.current = { at: side ? e.clientX : e.clientY, w: shown };
    e.currentTarget.setPointerCapture(e.pointerId);
    document.body.style.cursor = side ? 'col-resize' : 'row-resize';
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setWidth(panel, drag.current.w + moved(e), false);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setWidth(panel, drag.current.w + moved(e), true);
    drag.current = undefined;
    document.body.style.cursor = '';
  };

  return (
    <Tip text={t('help.panel.resize')} quiet block={!side}>
      <div
        role="separator"
        aria-orientation={side ? 'vertical' : 'horizontal'}
        aria-label={label}
        aria-valuemin={PANELS[panel].min}
        aria-valuemax={PANELS[panel].max}
        aria-valuenow={width}
        tabIndex={0}
        className={`relative z-10 shrink-0 outline-none hover:bg-blue-300/60 focus-visible:bg-blue-400/70 ${side ? '-mx-[3px] w-[6px] cursor-col-resize' : '-my-[3px] h-[7px] w-full cursor-row-resize'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => setWidth(panel, PANELS[panel].initial, true)}
        onKeyDown={(e) => {
          const step = (side ? keyStep : keyStepUp)(e.key, e.shiftKey);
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
