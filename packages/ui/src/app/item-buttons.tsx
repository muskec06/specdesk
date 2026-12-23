// SPDX-License-Identifier: AGPL-3.0-or-later
import { Button } from '../components/button.js';
import { t, type Lang } from '../i18n.js';

/** Up, down and remove buttons named after their item. */
export function ItemButtons({
  name,
  lang,
  onMove,
  onRemove,
}: {
  name: string;
  lang: Lang;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  return (
    <span className="flex shrink-0">
      <Button
        variant="ghost"
        size="sm"
        aria-label={`${name} ${t('studio.up', lang)}`}
        onClick={() => onMove(-1)}
      >
        ↑
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`${name} ${t('studio.down', lang)}`}
        onClick={() => onMove(1)}
      >
        ↓
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`${name} ${t('studio.remove', lang)}`}
        onClick={onRemove}
      >
        ×
      </Button>
    </span>
  );
}
