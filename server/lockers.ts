import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LockerEntry, LockerKind, LockerRole } from '../src/shared/types.ts';

/**
 * Lockers: the journal and knowledge base of the PO and BA bots of a project (table bot_lockers).
 * Entries are embedded with an OpenAI-compatible embeddings endpoint (bge-m3 on llama.cpp by default)
 * for semantic search; when it is unreachable, entries are stored without a vector, found by full-text
 * search, and embedded later by backfill().
 */

export const LOCKER_ROLES: readonly LockerRole[] = ['po', 'ba'];
export const LOCKER_KINDS: readonly LockerKind[] = ['journal', 'knowledge'];
export const MAX_LOCKER_BODY = 20000;
const EMBED_DIM = 1024;
const EMBED_CHARS = 8000;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const toEntry = (r: Row): LockerEntry => ({
  id: r.id,
  projectId: r.project_id,
  role: r.role,
  kind: r.kind,
  title: r.title,
  body: r.body ?? '',
  tags: r.tags ?? [],
  ...(r.task_key ? { taskKey: r.task_key } : {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  ...(r.archived_at ? { archivedAt: r.archived_at } : {}),
  ...(typeof r.score === 'number' ? { score: Math.round(r.score * 1000) / 1000 } : {}),
});

const COLUMNS = 'id, project_id, role, kind, title, body, tags, task_key, created_at, updated_at, archived_at';

export class LockerError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

function must(result: { data: unknown; error: { message: string; code?: string } | null }, what: string): any {
  if (result.error) {
    if (result.error.code === '23505') throw new LockerError(`${what}: already exists.`, 409);
    throw new LockerError(`${what}: ${result.error.message}`, 500);
  }
  return result.data;
}

export class LockerStore {
  private readonly embedUrl: string;
  private readonly embedModel: string;
  private warned = false;

  constructor(private readonly db: SupabaseClient) {
    this.embedUrl = (process.env.EMBEDDINGS_URL ?? 'http://host.docker.internal:8101/v1/embeddings').trim();
    this.embedModel = process.env.EMBEDDINGS_MODEL?.trim() || 'bge-m3';
  }

  get semantic(): boolean {
    return Boolean(this.embedUrl);
  }

  /** The vector of one text as pgvector's text form, or null when the service is off or fails. */
  private async embed(text: string): Promise<string | null> {
    if (!this.embedUrl) return null;
    try {
      const response = await fetch(this.embedUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.embedModel, input: [text.slice(0, EMBED_CHARS)] }),
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const vector = (await response.json())?.data?.[0]?.embedding;
      if (!Array.isArray(vector) || vector.length !== EMBED_DIM || !vector.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        throw new Error(`expected ${EMBED_DIM} numbers`);
      }
      this.warned = false;
      return `[${vector.join(',')}]`;
    } catch (err) {
      if (!this.warned) console.error('Embeddings unavailable, using full-text search:', (err as Error).message);
      this.warned = true;
      return null;
    }
  }

  /**
   * Adds a journal entry, or writes a knowledge note: a note with the same title (case ignored) in the
   * same locker is rewritten, so the knowledge base holds one current note per subject.
   */
  async write(input: {
    projectId: string;
    role: LockerRole;
    kind: LockerKind;
    title: string;
    body: string;
    tags: string[];
    taskKey?: string;
  }): Promise<{ entry: LockerEntry; updated: boolean }> {
    const embedding = await this.embed(`${input.title}\n\n${input.body}`);
    const now = new Date().toISOString();
    if (input.kind === 'knowledge') {
      const existing = must(
        await this.db
          .from('bot_lockers')
          .select('id, title')
          .eq('project_id', input.projectId)
          .eq('role', input.role)
          .eq('kind', 'knowledge')
          .is('archived_at', null)
          .limit(5000),
        'Find knowledge note'
      ) as Row[];
      // Compared here, not with ilike: a title may hold % _ or *, which PostgREST reads as wildcards.
      const match = existing.find((r) => String(r.title).toLowerCase() === input.title.toLowerCase());
      if (match) {
        const row = must(
          await this.db
            .from('bot_lockers')
            .update({ title: input.title, body: input.body, tags: input.tags, task_key: input.taskKey ?? null, embedding, updated_at: now })
            .eq('id', match.id)
            .select(COLUMNS)
            .single(),
          'Update knowledge note'
        );
        return { entry: toEntry(row), updated: true };
      }
    }
    const row = must(
      await this.db
        .from('bot_lockers')
        .insert({
          id: `lck-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
          project_id: input.projectId,
          role: input.role,
          kind: input.kind,
          title: input.title,
          body: input.body,
          tags: input.tags,
          task_key: input.taskKey ?? null,
          embedding,
        })
        .select(COLUMNS)
        .single(),
      'Write locker entry'
    );
    return { entry: toEntry(row), updated: false };
  }

  /** Semantic search when the query can be embedded, full-text search otherwise. */
  async search(input: {
    projectId: string;
    query: string;
    role?: LockerRole;
    kind?: LockerKind;
    limit: number;
  }): Promise<{ mode: 'semantic' | 'fulltext'; entries: LockerEntry[] }> {
    const embedding = await this.embed(input.query);
    if (embedding) {
      const rows = must(
        await this.db.rpc('cadence_match_lockers', {
          p_project_id: input.projectId,
          p_embedding: embedding,
          p_role: input.role ?? null,
          p_kind: input.kind ?? null,
          p_limit: input.limit,
        }),
        'Search lockers'
      ) as Row[];
      // Entries not embedded yet are still worth a full-text look.
      if (rows.length > 0) return { mode: 'semantic', entries: rows.map((r) => toEntry({ ...r, project_id: input.projectId })) };
    }
    let q = this.db
      .from('bot_lockers')
      .select(COLUMNS)
      .eq('project_id', input.projectId)
      .is('archived_at', null)
      .textSearch('search', input.query, { type: 'websearch', config: 'simple' });
    if (input.role) q = q.eq('role', input.role);
    if (input.kind) q = q.eq('kind', input.kind);
    const rows = must(await q.order('updated_at', { ascending: false }).limit(input.limit), 'Search lockers') as Row[];
    return { mode: 'fulltext', entries: rows.map(toEntry) };
  }

  /** Newest first. Archived entries only when asked for. */
  async list(input: {
    projectId: string;
    role?: LockerRole;
    kind?: LockerKind;
    limit: number;
    archived?: boolean;
  }): Promise<LockerEntry[]> {
    let q = this.db.from('bot_lockers').select(COLUMNS).eq('project_id', input.projectId);
    q = input.archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
    if (input.role) q = q.eq('role', input.role);
    if (input.kind) q = q.eq('kind', input.kind);
    const rows = must(await q.order('updated_at', { ascending: false }).limit(input.limit), 'List lockers') as Row[];
    return rows.map(toEntry);
  }

  async remove(projectId: string, id: string): Promise<LockerEntry | null> {
    const rows = must(
      await this.db.from('bot_lockers').delete().eq('id', id).eq('project_id', projectId).is('archived_at', null).select(COLUMNS),
      'Delete locker entry'
    ) as Row[];
    return rows[0] ? toEntry(rows[0]) : null;
  }

  /** Every live entry of the project, oldest first, for the release bundle. */
  async exportLive(projectId: string): Promise<LockerEntry[]> {
    const rows = must(
      await this.db
        .from('bot_lockers')
        .select(COLUMNS)
        .eq('project_id', projectId)
        .is('archived_at', null)
        .order('created_at', { ascending: true })
        .limit(10000),
      'Export lockers'
    ) as Row[];
    return rows.map(toEntry);
  }

  /** Marks the live entries archived in this bundle and drops their vectors. Returns how many. */
  async archive(projectId: string, bundle: string): Promise<number> {
    const rows = must(
      await this.db
        .from('bot_lockers')
        .update({ archived_at: new Date().toISOString(), bundle, embedding: null })
        .eq('project_id', projectId)
        .is('archived_at', null)
        .select('id'),
      'Archive lockers'
    ) as Row[];
    return rows.length;
  }

  /** Embeds live entries stored while the embeddings service was down. */
  async backfill(limit = 50): Promise<number> {
    if (!this.embedUrl) return 0;
    const rows = must(
      await this.db.from('bot_lockers').select('id, title, body').is('embedding', null).is('archived_at', null).limit(limit),
      'Find unembedded entries'
    ) as Row[];
    let done = 0;
    for (const row of rows) {
      const embedding = await this.embed(`${row.title}\n\n${row.body}`);
      if (!embedding) break;
      must(await this.db.from('bot_lockers').update({ embedding }).eq('id', row.id), 'Embed entry');
      done++;
    }
    return done;
  }
}

/** The locker entries as Markdown files: path -> content, for the release bundle. */
export function lockerFiles(projectKey: string, entries: LockerEntry[]): Record<string, string> {
  const files: Record<string, string> = {};
  const slug = (s: string) =>
    s
      .replace(/[đĐ]/g, 'd')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'note';
  const meta = (e: LockerEntry) =>
    [
      `- Written: ${e.createdAt}${e.updatedAt !== e.createdAt ? `, last updated ${e.updatedAt}` : ''}`,
      e.taskKey ? `- Ticket: ${e.taskKey}` : '',
      e.tags.length ? `- Tags: ${e.tags.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

  for (const role of LOCKER_ROLES) {
    const journal = entries.filter((e) => e.role === role && e.kind === 'journal');
    if (journal.length) {
      files[`journal/${role}/journal.md`] =
        `# ${role.toUpperCase()} journal: ${projectKey}\n\n` +
        journal.map((e) => `## ${e.createdAt.slice(0, 10)} · ${e.title}\n\n${meta(e)}\n\n${e.body.trim()}\n`).join('\n');
    }
    const used = new Set<string>();
    for (const e of entries.filter((x) => x.role === role && x.kind === 'knowledge')) {
      let name = slug(e.title);
      while (used.has(name)) name += '-' + e.id.slice(-4);
      used.add(name);
      files[`journal/${role}/knowledge/${name}.md`] = `# ${e.title}\n\n${meta(e)}\n\n${e.body.trim()}\n`;
    }
  }
  files['journal/README.md'] =
    `# Bot lockers of ${projectKey}\n\n` +
    `Journal and knowledge base the Cadence PO and BA bots kept while the project was active, ` +
    `packed with the codebase when the project was released and archived.\n\n` +
    `- ${entries.length} entries: ${entries.filter((e) => e.kind === 'journal').length} journal, ` +
    `${entries.filter((e) => e.kind === 'knowledge').length} knowledge\n` +
    `- journal/<role>/journal.md: one entry per run, oldest first\n` +
    `- journal/<role>/knowledge/*.md: one current note per subject\n`;
  return files;
}
