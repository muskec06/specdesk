#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
import { run } from '../dist/index.js';

const { code, out } = run(process.argv.slice(2));
(code === 0 ? process.stdout : process.stderr).write(out + '\n');
process.exitCode = code;
