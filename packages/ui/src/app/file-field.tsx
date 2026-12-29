// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  acceptsFile,
  DEFAULT_MAX_FILE_SIZE,
  formatSize,
  isFileRef,
  type Field,
  type FileRef,
} from '@specdesk/spec/browser';
import { useRef, useState, type DragEvent } from 'react';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { t, type Lang } from '../i18n.js';
import { type DocLike } from '../model/source.js';
import { useApp } from './context.js';
import { offerSmall, SmallPicture } from './small-picture.js';
import { sayProblem } from '../model/say-error.js';

/** The files an attachment value holds. */
export function filesOf(value: unknown): FileRef[] {
  if (Array.isArray(value)) return value.filter(isFileRef);
  return isFileRef(value) ? [value] : [];
}

const isImage = (r: FileRef) => r.type.startsWith('image/');

/** Why the server would refuse a file; undefined when it takes it. */
export function fileProblem(field: Field, file: File, lang: Lang): string | undefined {
  const accept = field.accept ?? [];
  const max = field.max_size ?? DEFAULT_MAX_FILE_SIZE;
  const { name } = file;
  if (file.size > max)
    return t('file.tooBig', lang, { name, size: formatSize(file.size), max: formatSize(max) });
  if (!acceptsFile(accept, name, file.type))
    return t('file.notAccepted', lang, { name, accept: accept.join(', ') });
  return undefined;
}

/** Choose files or drop them: hands them over, checks nothing. */
export function FilePicker({
  id,
  field,
  has,
  disabled,
  onFiles,
  lang,
}: {
  id?: string;
  field: Field;
  /** There is a file already. */
  has: boolean;
  disabled: boolean;
  onFiles: (files: File[]) => void;
  lang: Lang;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const accept = field.accept ?? [];
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    onFiles([...e.dataTransfer.files]);
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border px-3 py-2',
        over && 'border-accent bg-accent/5',
      )}
    >
      <Button
        type="button"
        size="sm"
        variant="secondary"
        id={id}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {t(field.multiple ? 'file.chooseMore' : has ? 'file.replace' : 'file.choose', lang)}
      </Button>
      <span className="text-muted">{t('file.drop', lang)}</span>
      <input
        ref={input}
        type="file"
        hidden
        data-testid={`file-${field.name}`}
        multiple={field.multiple ?? false}
        {...(accept.length ? { accept: accept.join(',') } : {})}
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = '';
          onFiles(list);
        }}
      />
    </div>
  );
}

/**
 * Files of an attachment field on a saved record (D-103): a link per file, an image
 * preview, and, when the user may change the record, upload (button or drop), replace
 * and remove. Each action is saved at once; `onSaved` gets the record it returns.
 */
export function FileField({
  object,
  id,
  field,
  value,
  readonly,
  labelId,
  onSaved,
  lang,
}: {
  object: string;
  /** Undefined while the record is new: files need a saved record. */
  id: string | undefined;
  field: Field;
  value: unknown;
  readonly: boolean;
  labelId: string;
  onSaved: (doc: DocLike) => void;
  lang: Lang;
}) {
  const { source, model } = useApp();
  const [busy, setBusy] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ error: boolean; text: string } | undefined>();
  const files = filesOf(value);
  const canEdit = !readonly && id !== undefined && source.uploadFile !== undefined;
  const url = (r: FileRef) =>
    id && source.fileUrl
      ? source.fileUrl(object, id, field.name, field.multiple ? r.id : undefined)
      : undefined;

  async function upload(list: File[]) {
    if (!canEdit || busy) return;
    for (const file of field.multiple ? list : list.slice(0, 1)) {
      const problem = fileProblem(field, file, lang);
      if (problem) return setNotice({ error: true, text: problem });
      setBusy(file.name);
      setNotice(undefined);
      try {
        const doc = await source.uploadFile!(object, id!, field.name, file, file.name);
        const now = filesOf(doc[field.name]).at(-1);
        if (now)
          await offerSmall(source, { object, id: id!, field: field.name, file: now.id }, file);
        onSaved(doc);
        setNotice({ error: false, text: t('file.uploaded', lang, { name: file.name }) });
      } catch (e) {
        setNotice({ error: true, text: sayProblem(e, lang, model.objects) });
        return;
      } finally {
        setBusy(undefined);
      }
    }
  }

  async function remove(r: FileRef) {
    if (!canEdit || busy || !source.removeFile) return;
    setBusy(r.name);
    try {
      onSaved(await source.removeFile(object, id!, field.name, field.multiple ? r.id : undefined));
      setNotice({ error: false, text: t('file.removed', lang, { name: r.name }) });
    } catch (e) {
      setNotice({ error: true, text: sayProblem(e, lang, model.objects) });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2 text-sm">
      {files.length ? (
        <ul className="flex flex-col gap-2">
          {files.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              {isImage(r) && id ? (
                <SmallPicture
                  object={object}
                  id={id}
                  field={field.name}
                  file={r}
                  multiple={field.multiple ?? false}
                  alt={t('file.preview', lang, { name: r.name })}
                  className="h-16 w-16 rounded-sm border border-border object-cover"
                />
              ) : null}
              {url(r) ? (
                <a
                  href={url(r)}
                  className="text-accent hover:underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {r.name}
                </a>
              ) : (
                <span>{r.name}</span>
              )}
              <span className="text-muted">{formatSize(r.size)}</span>
              {canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy !== undefined}
                  aria-label={t('file.remove', lang, { name: r.name })}
                  onClick={() => void remove(r)}
                >
                  ×
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : id !== undefined ? (
        <p className="text-muted">{t('file.none', lang)}</p>
      ) : null}
      {id === undefined && !readonly ? <p className="text-muted">{t('form.files', lang)}</p> : null}
      {canEdit ? (
        <FilePicker
          field={field}
          has={files.length > 0}
          disabled={busy !== undefined}
          onFiles={(list) => void upload(list)}
          lang={lang}
        />
      ) : null}
      <p role="status" className={cn('text-xs', notice?.error ? 'text-danger' : 'text-muted')}>
        {busy ? t('file.uploading', lang, { name: busy }) : (notice?.text ?? '')}
      </p>
    </div>
  );
}

/** List and board cells: a small image of the first picture, else the file names. */
export function FileThumb({
  object,
  id,
  field,
  value,
  text,
  lang,
}: {
  object: string;
  id: string;
  field: string;
  value: unknown;
  text: string;
  lang: Lang;
}) {
  const { source } = useApp();
  const files = filesOf(value);
  const image = files.find(isImage);
  const shown = image && source.fileUrl;
  return (
    <span className="inline-flex items-center gap-2">
      {shown ? (
        <SmallPicture
          object={object}
          id={id}
          field={field}
          file={image}
          multiple={Array.isArray(value)}
          alt={t('file.preview', lang, { name: image.name })}
          className="h-8 w-8 rounded-sm border border-border object-cover"
        />
      ) : null}
      <span className={cn(shown && 'sr-only')}>{text}</span>
    </span>
  );
}
