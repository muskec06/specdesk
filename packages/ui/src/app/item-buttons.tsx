// SPDX-License-Identifier: AGPL-3.0-or-later
import { RowButton } from './studio-parts.js';
import { type Lang } from '../i18n.js';
import { t } from '../i18n-studio.js';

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
      <RowButton does="up" label={`${name} ${t('studio.up', lang)}`} onClick={() => onMove(-1)} />
      <RowButton
        does="down"
        label={`${name} ${t('studio.down', lang)}`}
        onClick={() => onMove(1)}
      />
      <RowButton does="remove" label={`${name} ${t('studio.remove', lang)}`} onClick={onRemove} />
    </span>
  );
}
