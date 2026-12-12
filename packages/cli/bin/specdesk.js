#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
import { run } from '../dist/index.js';

const { code, stdout, stderr } = await run(process.argv.slice(2));
if (stdout) process.stdout.write(stdout + '\n');
if (stderr) process.stderr.write(stderr + '\n');
process.exitCode = code;
