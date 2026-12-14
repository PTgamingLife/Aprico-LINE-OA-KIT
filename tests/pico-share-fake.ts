// The share / group database functions (supabase/brain/migrations/20261214001100_pico_share_group_functions.sql)
// in plain JS for the fake databases in tests. `me` is the JWT's LINE user (null = service_role).
// Returns undefined for any other function name.
export type Clock = { now: number };

const shared = { next: 5000 }; // one id counter for every fake handle
export function picoShareRpc(tables: Record<string, any[]>, me: string | null, clock: Clock, ids = shared) {
  const t = (n: string) => (tables[n] ??= []);
  const today = () => new Date(clock.now + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const paid = (u: string) => t('line_oa_kit_subscriptions').some((s) => s.line_subject === u && s.status === 'active' && s.paid_until >= today());
  const iso = () => new Date(clock.now).toISOString();
  const add = (n: string, r: any) => t(n).push({ id: ids.next++, created_at: iso(), ...r });
  const links = () => t('pico_links');
  const err = (e: string) => ({ data: { error: e } });
  const ok = (x: any = {}) => ({ data: { ok: true, ...x } });
  const nick = (v: unknown) => String(v ?? '').trim().slice(0, 12);
  const rowsOk = (rows: any) =>
    Array.isArray(rows) &&
    rows.every(
      (r) =>
        ['event', 'todo', 'memo'].includes(r?.kind) &&
        String(r?.title ?? '').trim().length >= 1 && String(r?.title ?? '').trim().length <= 80 &&
        (r.day == null || /^\d{4}-\d{2}-\d{2}$/.test(r.day)) &&
        /^(|([01]\d|2[0-3]):[0-5]\d)$/.test(r.time ?? ''),
    );
  const live = (token: string) => t('pico_invites').find((i) => i.token === token && Date.parse(i.expires_at) > clock.now);
  const user = () => {
    if (!me) throw Error('pico_no_identity');
    return me;
  };
  const fns: Record<string, (a: any) => any> = {
    pico_link_request: (a) => {
      const m = user();
      const code = String(a.p_code ?? '').replace(/^\s*(APR-?)?/i, '').toUpperCase();
      const n = nick(a.p_nickname);
      if (!/^[A-Z0-9]{4,12}$/.test(code)) return err('bad_code');
      if (!n) return err('bad_name');
      if (!paid(m)) return err('not_member');
      if (links().some((l) => l.owner === m && l.nickname === n)) return err('name_taken');
      if (links().filter((l) => l.owner === m).length >= 20) return err('max');
      const f = t('pico_users').find((u) => u.ref_code === code)?.line_user_id;
      if (!f) return err('unknown');
      if (f === m) return err('self');
      if (links().some((l) => l.owner === m && l.friend === f)) return err('exists');
      if (!paid(f)) return err('friend_not_member');
      add('pico_links', { owner: m, friend: f, status: 'sent', nickname: n, their_name: null });
      add('pico_links', { owner: f, friend: m, status: 'received', nickname: null, their_name: String(a.p_my_name ?? '').trim().slice(0, 40) || 'Aprico 會員' });
      return ok();
    },
    pico_link_accept: (a) => {
      const m = user();
      const l = links().find((x) => x.id === a.p_id && x.owner === m && x.status === 'received');
      if (!l) return err('not_found');
      const n = nick(a.p_nickname);
      if (!n) return err('bad_name');
      if (!paid(m)) return err('not_member');
      if (links().some((x) => x.owner === m && x.nickname === n && x.id !== l.id)) return err('name_taken');
      Object.assign(l, { status: 'active', nickname: n });
      links().filter((x) => x.owner === l.friend && x.friend === m).forEach((x) => (x.status = 'active'));
      return ok();
    },
    pico_link_remove: (a) => {
      const m = user();
      const other = links().find((x) => x.id === a.p_id && x.owner === m)?.friend;
      if (!other) return err('not_found');
      tables.pico_links = links().filter((x) => !((x.owner === m && x.friend === other) || (x.owner === other && x.friend === m)));
      return ok();
    },
    pico_invite_view: (a) => {
      const m = user();
      const inv = live(a.p_token);
      if (!inv) return err('expired');
      if (inv.owner === m) return err('self');
      return ok({ from: inv.name, expiresAt: inv.expires_at, paid: paid(m), linked: links().some((l) => l.owner === m && l.friend === inv.owner && l.status === 'active') });
    },
    pico_invite_accept: (a) => {
      const m = user();
      const inv = live(a.p_token);
      if (!inv) return err('expired');
      if (inv.owner === m) return err('self');
      if (!paid(m)) return err('not_member');
      if (links().some((l) => l.owner === m && l.friend === inv.owner && l.status === 'active')) return ok({ linked: true });
      if (!paid(inv.owner)) return err('friend_not_member');
      const n = nick(a.p_nickname) || String(inv.name).slice(0, 12);
      if (links().some((l) => l.owner === m && l.friend !== inv.owner && l.nickname === n)) return err('name_taken');
      if (links().filter((l) => l.owner === m && l.friend !== inv.owner).length >= 20 || links().filter((l) => l.owner === inv.owner && l.friend !== m).length >= 20) return err('max');
      tables.pico_links = links().filter((x) => !((x.owner === m && x.friend === inv.owner) || (x.owner === inv.owner && x.friend === m)));
      add('pico_links', { owner: m, friend: inv.owner, status: 'active', nickname: n, their_name: String(inv.name).slice(0, 40) || 'Aprico 會員' });
      add('pico_links', { owner: inv.owner, friend: m, status: 'active', nickname: null, their_name: String(a.p_my_name ?? '').trim().slice(0, 40) || 'Aprico 會員' });
      return ok({ linked: true, name: n });
    },
    pico_share_send: (a) => {
      const m = user();
      const both = links().some((l) => l.owner === m && l.friend === a.p_friend && l.status === 'active') && links().some((l) => l.owner === a.p_friend && l.friend === m && l.status === 'active');
      if (!both) return err('not_linked');
      if (!paid(m)) return err('not_member');
      if (!paid(a.p_friend)) return err('friend_not_member');
      if (!rowsOk(a.p_rows) || a.p_rows.length < 1 || a.p_rows.length > 20) return err('bad_rows');
      for (const r of a.p_rows) add('pico_inbox', { from_user: m, to_user: a.p_friend, kind: r.kind, day: r.day || null, time: r.time ?? '', title: String(r.title).trim(), status: 'pending' });
      return ok({ count: a.p_rows.length });
    },
    pico_inbox_mark_told: (a) => {
      const m = user();
      t('pico_inbox').filter((r) => a.p_ids.includes(r.id) && r.from_user === m && r.status !== 'pending' && !r.told_at).forEach((r) => (r.told_at = iso()));
      return { data: null };
    },
    pico_group_join: (a) => {
      const m = user();
      if (!t('pico_groups').some((g) => g.group_id === a.p_group)) return err('no_group');
      if (t('pico_group_members').some((g) => g.group_id === a.p_group && g.line_user_id === m)) return ok({ already: true });
      if (!paid(m)) return err('not_member');
      add('pico_group_members', { group_id: a.p_group, line_user_id: m, name: String(a.p_name ?? '').slice(0, 40), features: { ai: true, todo: true, calendar: true }, tally: '', keep7: false, digested_at: iso() });
      return ok();
    },
    pico_group_leave: (a) => {
      const m = user();
      tables.pico_group_members = t('pico_group_members').filter((g) => !(g.group_id === a.p_group && g.line_user_id === m));
      tables.pico_group_msgs = t('pico_group_msgs').filter((g) => !(g.group_id === a.p_group && g.line_user_id === m));
      return ok();
    },
    pico_group_digest_save: (a) => {
      if (me && me !== a.p_member) throw Error('pico_not_you');
      if (!t('pico_group_members').some((g) => g.group_id === a.p_group && g.line_user_id === a.p_member)) return err('not_member_of_group');
      const rows = a.p_rows ?? [];
      if (!rowsOk(rows) || rows.length > 60) return err('bad_rows');
      for (const r of rows)
        add('pico_inbox', { from_user: a.p_group, to_user: a.p_member, kind: r.kind, day: r.day || null, time: r.time ?? '', end_time: r.end_time ?? '', location: String(r.location ?? '').slice(0, 60), title: String(r.title).trim(), status: 'pending' });
      const body = String(a.p_note_body ?? '').trim();
      if (body && body.length <= 1500) add('pico_group_notes', { group_id: a.p_group, line_user_id: a.p_member, title: String(a.p_note_title ?? '').trim().slice(0, 60) || '整理結果', body });
      return ok({ items: rows.length });
    },
    pico_group_cleanup: () => {
      if (me) throw Error('pico_system_only');
      const ago = (h: number) => new Date(clock.now - h * 3600000).toISOString();
      const keep = (g: any) => t('pico_group_members').some((m) => m.group_id === g.group_id && m.line_user_id === g.line_user_id && m.keep7);
      tables.pico_group_msgs = t('pico_group_msgs').filter((g) => g.created_at >= ago(7 * 24) && (g.created_at >= ago(24) || keep(g)));
      tables.pico_group_notes = t('pico_group_notes').filter((n) => n.created_at >= ago(30 * 24));
      return { data: null };
    },
  };
  return async (name: string, args: any) => {
    const f = fns[name];
    if (!f) return undefined;
    try {
      return { error: null, ...f(args ?? {}) };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  };
}
