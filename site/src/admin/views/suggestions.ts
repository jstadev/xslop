// #suggestions (SPEC 16): scan the replies under one X post, then confirm or dismiss what the model rated as slop.
// A suggestion decides nothing. Confirm sends the same write as the Confirm button of the review queue.

import { ApiError } from '../../lib/api.ts';
import { h } from '../../lib/dom.ts';
import { formatPercent } from '../../lib/format.ts';
import { plural } from '../explain.ts';
import { listFrom, num, str, type Row } from '../rows.ts';
import { HANDLE_RE } from '../route.ts';
import { api } from '../session.ts';
import { fail, guarded, note, postLink, say, table, time } from '../ui.ts';
import { head, type Ctx } from '../view.ts';

const POST_ID = /^[0-9]{5,25}$/;
/** Two calls of up to 30 s each on the server. */
const SCAN_TIMEOUT_MS = 75_000;

/** A post id, or the id in a post link such as https://x.com/name/status/123. */
export function postIdOf(raw: string): string | null {
  const v = raw.trim();
  if (POST_ID.test(v)) return v;
  const m = /\/status(?:es)?\/([0-9]{5,25})(?:[/?#]|$)/.exec(v);
  return m ? m[1]! : null;
}

function scanMessage(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === 'treg_off') return 'The scan is off on this server: TREG_API_URL and TREG_API_KEY are not set.';
  if (err.code === 'treg_failed') return 'The scan service did not answer as expected. Nothing is stored. Try again later.';
  if (err.status === 429) return 'You used the 20 scans of the last 24 hours. Try again later.';
  return null;
}

function xLink(handle: string): Node | string {
  return HANDLE_RE.test(handle) ? h('a', { href: `https://x.com/${handle}`, rel: 'noopener noreferrer', target: '_blank', class: 'handle ext' }, `@${handle}`) : handle;
}

export async function suggestions(_route: unknown, ctx: Ctx): Promise<Node[]> {
  const items = listFrom(await api('/api/admin/suggestions?limit=200', { signal: ctx.signal }), 'suggestions');

  const input = h('input', { id: 'scan-post', name: 'postId', type: 'text', inputmode: 'numeric', autocomplete: 'off', spellcheck: 'false', maxlength: 200, placeholder: 'post id or post link', 'data-filter': '' });
  const button = h('button', { type: 'submit', class: 'btn btn-primary btn-small', id: 'scan-submit' }, 'Scan');
  const form = h('form', { class: 'filters', id: 'scan-form' }, h('label', { for: 'scan-post' }, 'X post'), input, button);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const postId = postIdOf(input.value);
    if (postId === null) {
      input.setAttribute('aria-invalid', 'true');
      say('Type the id of an X post (5 to 25 digits) or paste a link to the post.', 'error');
      return;
    }
    input.removeAttribute('aria-invalid');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    say('Scanning the replies. This can take up to a minute.');
    try {
      const r = (await api('/api/admin/suggestions/scan', { method: 'POST', body: { postId }, timeoutMs: SCAN_TIMEOUT_MS })) as Row;
      const kept = num(r, 'kept') ?? 0;
      say(`The scan read ${plural(num(r, 'replies') ?? 0, 'reply', 'replies')} and rated ${plural(num(r, 'judged') ?? 0, 'reply', 'replies')}. ${plural(kept, 'new suggestion')}.`);
      await ctx.afterWrite();
    } catch (err) {
      const message = scanMessage(err);
      if (message) say(message, 'error');
      else fail(err);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  });

  const confirm = (handle: string) =>
    guarded('Confirm', 'btn-primary', async () => {
      await api(`/api/admin/accounts/${handle}`, { method: 'POST', body: { action: 'confirm' } });
      say(`@${handle} is confirmed. The shared list follows at once.`);
      await ctx.afterWrite();
    });
  const dismiss = (id: string, handle: string) =>
    guarded('Dismiss', 'btn-quiet', async () => {
      await api(`/api/admin/suggestions/${id}/dismiss`, { method: 'POST', body: {} });
      say(`The suggestion for @${handle} is dismissed.`);
      await ctx.afterWrite();
    });

  return [
    head('Suggestions', 'You type an X post. A small model reads the replies under it and names the replies that look like AI reply slop.', form),
    note(
      `A suggestion changes nothing on its own: no list, no status, no score. You decide. Confirm lists the account for every user now. Dismiss hides the suggestion. Accounts that already have a status or your decision do not show here. The table shows ${plural(items.length, 'open suggestion')}, most likely slop first.`,
    ),
    table(
      'Suggestions',
      [
        { label: 'Account', cell: (r: Row) => xLink(str(r, 'handle')) },
        { label: 'Reply', className: 'wrap', cell: (r) => h('div', null, h('bdi', null, str(r, 'text')), ' ', postLink(str(r, 'postId'), 'Open on X')) },
        { label: 'Slop', className: 'num', cell: (r) => formatPercent(num(r, 'probability') ?? 0) },
        { label: 'Scanned', cell: (r) => time(str(r, 'scannedAt')) },
        {
          label: 'Actions',
          className: 'acts',
          cell: (r) => {
            const handle = str(r, 'handle');
            const id = str(r, 'id');
            if (!HANDLE_RE.test(handle) || !/^[1-9][0-9]{0,17}$/.test(id)) return '';
            return h('div', { class: 'decide' }, confirm(handle), dismiss(id, handle));
          },
        },
      ],
      items,
      'No open suggestions. Type an X post above and press Scan.',
      'suggestions-table',
    ),
  ];
}
