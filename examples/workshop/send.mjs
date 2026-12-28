// SPDX-License-Identifier: AGPL-3.0-or-later
// Sends a temperature for every machine, every 5 seconds.
// Usage: SPECDESK_URL=http://localhost:3000 SPECDESK_TOKEN=sdk_... node send.mjs
const api = `${process.env.SPECDESK_URL}/api/v1`;
const headers = {
  authorization: `Bearer ${process.env.SPECDESK_TOKEN}`,
  'content-type': 'application/json',
};
const ask = async (path, init) => {
  const res = await fetch(api + path, { headers, ...init });
  const body = await res.json();
  if (body.errors) console.error(res.status, JSON.stringify(body.errors));
  return body.data;
};
const machines = (await ask('/machine?limit=100')) ?? [];

setInterval(async () => {
  // Read the device here.
  const values = machines.map((m) => ({
    signal: 'temperature',
    key: m.id,
    value: Math.round(600 + Math.random() * 100) / 10,
  }));
  const body = JSON.stringify({ values });
  // One that did not arrive is not sent again: the next one is newer.
  await ask('/_signals', { method: 'POST', body }).catch((e) => console.error(e.message));
}, 5000);
