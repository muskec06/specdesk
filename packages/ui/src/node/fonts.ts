// SPDX-License-Identifier: AGPL-3.0-or-later
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** Folder of the DejaVu fonts (Unicode, so Turkish prints). */
export const FONTS = join(
  dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')),
  'ttf',
);
