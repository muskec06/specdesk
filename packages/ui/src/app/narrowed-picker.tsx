// SPDX-License-Identifier: AGPL-3.0-or-later
import { fillFilter, filterRefs } from '@specdesk/spec/browser';
import { useQueries } from '@tanstack/react-query';
import { isFetched, linkedValue, type Fetched } from '../model/fetched.js';
import { useApp } from './context.js';
import { LinkPicker, type LinkPickerProps } from './link-picker.js';

/** A picker whose filter goes by values of the record, also those another record gives (D-412). */
export function NarrowedPicker({
  filter,
  valueOf,
  ...rest
}: LinkPickerProps & { filter: string; valueOf: (name: string) => unknown }) {
  const { source, model } = useApp();
  const refs = new Map(filterRefs(filter).map((n) => [n, valueOf(n)]));
  const far = [...refs].filter((x): x is [string, Fetched] => isFetched(x[1]));
  const read = useQueries({
    queries: far.map(([, v]) => ({
      queryKey: ['fetched', v.to, v.id, v.path.join('.')],
      // What cannot be read here the server looks up when it saves.
      queryFn: async () => ({
        value: await linkedValue(source, model, v.to, v.id, v.path).catch(() => v.known),
      }),
    })),
  });
  far.forEach(([n], i) => refs.set(n, read[i]?.data?.value));
  return (
    <LinkPicker
      {...rest}
      waiting={read.some((r) => r.isPending)}
      filter={fillFilter(filter, (n) => refs.get(n))}
    />
  );
}
