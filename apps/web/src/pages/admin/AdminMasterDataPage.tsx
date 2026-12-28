import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileClock, ListTree, MapPinOff, Plus, Table2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { SelectMenu } from '../../components/ui/select-menu';
import { useMediaQuery } from '../../hooks/use-media-query';
import { useNow } from '../../hooks/use-now';
import { useSessionCheck } from '../../lib/admin-console';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  createAdminAmenity,
  createAdminInstitution,
  createAdminLocation,
  createAdminPropertyCategory,
  listAdminAmenities,
  listAdminInstitutions,
  listAdminLocations,
  listAdminPropertyCategories,
  updateAdminAmenity,
  updateAdminInstitution,
  updateAdminLocation,
  updateAdminPropertyCategory,
} from '../../lib/master-data-api';
import { cn } from '../../lib/utils';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import {
  ADD_BUTTON,
  changesOnly,
  EMPTY_FORM,
  formOf,
  isChanged,
  LEVEL,
  LEVELS,
  MASTER_TABS,
  masterRowId,
  NEW,
  PAYLOADS,
  problemIn,
  sorted,
  sortsOf,
  TAB_LABELS,
  treeOrder,
  WORDS,
  type FieldProblem,
  type MasterForm,
  type MasterItem,
  type MasterTab,
} from './master-data';
import { MasterDataForm } from './MasterDataForm';
import { MasterDataKpis } from './MasterDataKpis';
import { MasterDataTable } from './MasterDataTable';
import { PageFilter, QueueEmptyState, QueuePager, QueueTabs } from './queue-parts';
import { NoticeBar, ReviewFrame, type ReviewNotice } from './review-parts';
import { useReviewPanel } from './use-review-panel';

const PAGE_SIZE = 10;
const FILTERS = ['type', 'status', 'sort', 'view'] as const;
const STATUSES = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
] as const;
const TYPES = [
  { value: 'all', label: 'All' },
  ...LEVELS.map((type) => ({ value: type, label: LEVEL[type].label })),
] as const;

function createItem(tab: MasterTab, form: MasterForm): Promise<MasterItem> {
  if (tab === 'locations') return createAdminLocation(PAYLOADS.locations(form));
  if (tab === 'institutions') return createAdminInstitution(PAYLOADS.institutions(form));
  if (tab === 'amenities') return createAdminAmenity(PAYLOADS.amenities(form));
  return createAdminPropertyCategory(PAYLOADS.categories(form));
}
function updateItem(tab: MasterTab, item: MasterItem, form: MasterForm): Promise<MasterItem> {
  if (tab === 'locations')
    return updateAdminLocation(item.id, changesOnly(PAYLOADS.locations(form), item));
  if (tab === 'institutions')
    return updateAdminInstitution(item.id, changesOnly(PAYLOADS.institutions(form), item));
  if (tab === 'amenities')
    return updateAdminAmenity(item.id, changesOnly(PAYLOADS.amenities(form), item));
  return updateAdminPropertyCategory(item.id, changesOnly(PAYLOADS.categories(form), item));
}
const SET_ACTIVE = {
  locations: updateAdminLocation,
  institutions: updateAdminInstitution,
  amenities: updateAdminAmenity,
  categories: updateAdminPropertyCategory,
};

export function AdminMasterDataPage() {
  const client = useQueryClient();
  const refreshSession = useOptionalAuth()?.refreshSession;
  const split = useMediaQuery('(min-width: 1024px)');
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const pick = <T extends string>(name: string, allowed: readonly { value: T }[]) =>
    allowed.find(({ value }) => value === params.get(name))?.value ?? allowed[0]!.value;
  const tab = MASTER_TABS.find((key) => key === params.get('tab')) ?? 'locations';
  const words = WORDS[tab];
  const sorts = sortsOf(tab);
  const sort = pick('sort', sorts);
  const status = pick('status', STATUSES);
  const type = tab === 'locations' ? pick('type', TYPES) : 'all';
  const tree = tab === 'locations' && params.get('view') === 'tree';

  const [search, setSearch] = useState({ tab, text: '' });
  const text = search.tab === tab ? search.text : '';
  const query = text.trim().toLowerCase();
  // Any other set of rows starts at its first page.
  const rowsKey = [tab, sort, status, type, tree, query].join(':');
  const [paging, setPaging] = useState({ rowsKey, page: 1 });
  /** A new entry whose page has to be shown once the list has it. */
  const [reveal, setReveal] = useState<string | null>(null);

  // What was typed for each entry, until it is saved or discarded.
  const [drafts, setDrafts] = useState<Record<string, Partial<MasterForm>>>({});
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  /** What to do once the Admin agrees to lose the changes. */
  const [leaving, setLeaving] = useState<{ next: () => void } | null>(null);
  const saving = useRef(false);
  const leaveTrigger = useRef<HTMLElement | null>(null);
  const busy = notice?.tone === 'busy';

  const locations = useQuery({
    queryKey: ['admin', 'master-data', 'locations'],
    queryFn: ({ signal }) => listAdminLocations(signal),
    retry: false,
  });
  const institutions = useQuery({
    queryKey: ['admin', 'master-data', 'institutions'],
    queryFn: ({ signal }) => listAdminInstitutions(signal),
    retry: false,
  });
  const amenities = useQuery({
    queryKey: ['admin', 'master-data', 'amenities'],
    queryFn: ({ signal }) => listAdminAmenities(signal),
    retry: false,
  });
  const categories = useQuery({
    queryKey: ['admin', 'master-data', 'categories'],
    queryFn: ({ signal }) => listAdminPropertyCategories(signal),
    retry: false,
  });
  const queries = { locations, institutions, amenities, categories };
  const all = Object.values(queries);
  const failed = all.filter((one) => one.isError);
  useSessionCheck(failed[0]?.error ?? null);
  // A failed refresh hides what was shown before, so nobody edits old data.
  const lists: Record<MasterTab, MasterItem[] | undefined> = {
    locations: locations.isSuccess ? locations.data : undefined,
    institutions: institutions.isSuccess ? institutions.data : undefined,
    amenities: amenities.isSuccess ? amenities.data : undefined,
    categories: categories.isSuccess ? categories.data : undefined,
  };
  const counts = all.every((one) => one.isSuccess)
    ? (Object.fromEntries(MASTER_TABS.map((key) => [key, lists[key]!.length])) as Record<
        MasterTab,
        number
      >)
    : undefined;
  const locationNames = new Map(lists.locations?.map((item) => [item.id, item.name]));
  const locationName = (id: string) => locationNames.get(id) ?? 'Unknown location';

  // The API returns every entry at once, so all of this covers all of them.
  const items = lists[tab];
  const matches = (item: MasterItem) =>
    (status === 'all' || item.is_active === (status === 'active')) &&
    (type === 'all' || item.type === type) &&
    (!query ||
      [
        item.name,
        ...(item.aliases ?? []),
        item.icon,
        item.parent_id && locationName(item.parent_id),
        item.location_id && locationName(item.location_id),
      ].some((value) => value?.toLowerCase().includes(query)));
  const ordered =
    tab === 'locations' && (tree || sort === 'order')
      ? treeOrder(items ?? [], sort)
      : sorted(items ?? [], sort).map((item) => ({ item, depth: 0 }));
  const matched = ordered.filter(({ item }) => matches(item));
  let shown: ((typeof ordered)[number] & { context?: boolean })[] = matched;
  if (tree && matched.length < ordered.length) {
    // A match keeps the locations above it, or its place in the tree could not be seen.
    const parents = new Map(items!.map((item) => [item.id, item.parent_id]));
    const direct = new Set(matched.map(({ item }) => item.id));
    const keep = new Set<string>();
    for (const start of direct)
      for (let id: string | null | undefined = start; id && !keep.has(id); id = parents.get(id))
        keep.add(id);
    shown = ordered
      .filter(({ item }) => keep.has(item.id))
      .map((row) => ({ ...row, context: !direct.has(row.item.id) }));
  }
  // The tree stays in one piece.
  const totalPages = tree ? 1 : Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(totalPages, paging.rowsKey === rowsKey ? paging.page : 1);
  const rows = tree ? shown : shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  if (reveal && items?.some((item) => item.id === reveal)) {
    const at = shown.findIndex(({ item }) => item.id === reveal);
    setReveal(null);
    if (at >= 0) setPaging({ rowsKey, page: Math.floor(at / PAGE_SIZE) + 1 });
  }

  const { selectedId, panel, heading, select, open, close, reset, restoreFocus } = useReviewPanel({
    view: tab,
    split,
    first: rows[0]?.item.id,
    rowId: masterRowId,
    onSelect: () => {
      setProblem(null);
      setConfirming(false);
      setNotice((current) => (current?.tone === 'busy' ? current : null));
    },
  });
  const creating = selectedId === NEW;
  const item = creating ? undefined : items?.find((one) => one.id === selectedId);
  const draftKey = creating ? `${NEW}:${tab}` : (selectedId ?? '');
  const base = item ? formOf(item) : EMPTY_FORM;
  const form: MasterForm = { ...base, ...drafts[draftKey] };
  const dirty = selectedId !== null && isChanged(form, base);
  const showPanel =
    items !== undefined &&
    (creating || (item !== undefined && (!split || dirty || shown.length > 0)));

  // Saving can disable the control that had the focus.
  useEffect(() => {
    if (notice && document.activeElement === document.body) panel.current?.focus();
  }, [notice, panel]);

  const forget = (key: string) =>
    setDrafts((old) => Object.fromEntries(Object.entries(old).filter(([id]) => id !== key)));
  /** Asks first if there are changes that would be lost. */
  const leave = (next: () => void) => {
    if (saving.current) return;
    if (!dirty) return next();
    leaveTrigger.current = document.activeElement as HTMLElement;
    setLeaving({ next });
  };
  const show = (next: MasterTab) => {
    if (next === tab) return;
    leave(() => {
      reset();
      setNotice(null);
      setProblem(null);
      setConfirming(false);
      setSearch({ tab: next, text: '' });
      setParams((previous) => {
        const updated = new URLSearchParams(previous);
        updated.set('tab', next);
        for (const name of FILTERS) updated.delete(name);
        return updated;
      });
    });
  };
  /** `null` is the default, which the URL leaves out. */
  const filter = (name: (typeof FILTERS)[number], value: string | null) =>
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      if (value === null) updated.delete(name);
      else updated.set(name, value);
      return updated;
    });
  const showAll = () => {
    setSearch({ tab, text: '' });
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.delete('type');
      updated.delete('status');
      return updated;
    });
  };
  const add = () => {
    if (!creating) leave(() => open(NEW, true));
  };
  const openRow = (id: string, fromKeyboard: boolean) => {
    if (id === selectedId) open(id, fromKeyboard);
    else leave(() => open(id, fromKeyboard));
  };

  /** Sends one change, then reads the lists again: the usual failure is that they were old. */
  async function send(id: string, request: () => Promise<MasterItem>, done: string) {
    if (saving.current) return;
    saving.current = true;
    setNotice({ id, tone: 'busy', text: 'Saving…' });
    let result: ReviewNotice;
    let saved: MasterItem | null = null;
    try {
      saved = await request();
      result = { id: id === NEW ? saved.id : id, tone: 'success', text: done };
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403))
        void refreshSession?.();
      result = {
        id,
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to save the change.',
      };
    }
    await Promise.all(
      [
        ['admin', 'master-data'],
        ['public', 'master-data'],
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
    // Other Admin pages keep the names of locations and categories for a while.
    void client.invalidateQueries({
      predicate: ({ queryKey: [area, , name] }) =>
        area === 'admin' && /^(host|listing)-(locations|categories)$/.test(String(name)),
    });
    saving.current = false;
    if (saved && id === NEW) {
      forget(`${NEW}:${tab}`);
      setReveal(saved.id);
      select(saved.id);
    }
    setNotice(result);
    return saved;
  }

  async function save() {
    const refused = problemIn(tab, form);
    setProblem(refused);
    if (refused) return setNotice(null);
    if (!item) {
      await send(NEW, () => createItem(tab, form), `${form.name.trim()} was created.`);
      return;
    }
    if (await send(item.id, () => updateItem(tab, item, form), 'Changes saved.')) forget(item.id);
  }
  async function changeStatus() {
    if (!item) return;
    const is_active = !item.is_active;
    // Only the status: anything typed in the form stays there.
    const saved = await send(
      item.id,
      () => SET_ACTIVE[tab](item.id, { is_active }),
      `${item.name} was ${is_active ? 'reactivated' : 'deactivated'}.`,
    );
    if (saved) setConfirming(false);
  }

  const filtered = query !== '' || status !== 'all' || type !== 'all';
  const current = queries[tab];
  const others = failed.filter((one) => one !== current);
  const addLabel = `Add ${words.one}`;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead title="Master data" description="Manage the public catalogues." noIndex />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!"
          >
            Master Data Management
            <GradientDot />
          </h1>
          <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
            Manage locations, institutions, amenities, and property categories. All changes are
            audit-logged.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/audit"
            className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-console-line bg-surface px-3.5 text-[13px] leading-5 font-medium text-console-ink no-underline shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50 pointer-coarse:min-h-11"
          >
            <FileClock aria-hidden="true" className="h-4 w-4" />
            View audit log
          </Link>
          <button
            type="button"
            id={ADD_BUTTON}
            aria-haspopup="dialog"
            disabled={!items}
            onClick={add}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] bg-linear-to-r from-console-accent to-indigo-600 px-3.5 text-[13px] leading-5 font-medium text-white shadow-md shadow-violet-500/25 transition hover:brightness-110 disabled:opacity-60 pointer-coarse:min-h-11"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            {addLabel}
          </button>
        </div>
      </header>

      <MasterDataKpis
        lists={lists}
        busy={all.some((one) => one.isFetching)}
        tab={tab}
        now={now}
        locationName={locationName}
        onSelect={show}
      />
      {others.length > 0 && (
        <Problem
          title="Could not load every list."
          message={others[0]!.error!.message}
          onRetry={() => others.forEach((one) => void one.refetch())}
        />
      )}
      {notice && !(showPanel && notice.id === selectedId) && <NoticeBar notice={notice} />}

      <div
        className={cn(
          'grid grid-cols-1 items-start gap-4',
          split && showPanel && 'grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]',
        )}
      >
        <section
          aria-label={TAB_LABELS.find(({ key }) => key === tab)!.label}
          className="@container min-w-0 overflow-hidden rounded-2xl border border-console-line bg-surface shadow-card"
        >
          <div className="flex flex-col gap-3 p-4">
            <QueueTabs
              label="Master data catalogues"
              filters={TAB_LABELS}
              status={tab}
              counts={counts}
              onChange={show}
            />
            {items && items.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className={cn(
                    'flex min-w-0 flex-wrap gap-2',
                    tab === 'locations' ? 'flex-[1_1_360px]' : 'flex-[1_1_200px]',
                  )}
                >
                  <div className="min-w-0 flex-[1_1_200px]">
                    <PageFilter
                      by={words.search}
                      label={`Search by ${words.search}`}
                      value={text}
                      onChange={(value) => setSearch({ tab, text: value })}
                    />
                  </div>
                  {tab === 'locations' && (
                    <div
                      role="group"
                      aria-label="Layout"
                      className="flex h-10 gap-0.5 rounded-[10px] border border-console-line bg-[#eeedf5] p-0.5 pointer-coarse:h-11"
                    >
                      {(
                        [
                          ['Tree', ListTree, true],
                          ['Table', Table2, false],
                        ] as const
                      ).map(([label, Icon, value]) => (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={tree === value}
                          onClick={() => filter('view', value ? 'tree' : null)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg px-2.5 text-xs leading-4 font-medium transition-colors',
                            tree === value
                              ? 'bg-surface text-console-accent-strong shadow-sm'
                              : 'text-console-muted hover:text-console-ink',
                          )}
                        >
                          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {tab === 'locations' && (
                    <SelectMenu
                      label="Filter by type"
                      prefix="Type"
                      value={type}
                      options={TYPES}
                      onChange={(value) => filter('type', value === 'all' ? null : value)}
                    />
                  )}
                  <SelectMenu
                    label="Filter by status"
                    prefix="Status"
                    value={status}
                    options={STATUSES}
                    onChange={(value) => filter('status', value === 'all' ? null : value)}
                  />
                  <SelectMenu
                    label="Sort by"
                    prefix="Sort"
                    value={sort}
                    options={sorts}
                    onChange={(value) => filter('sort', value === sorts[0]!.value ? null : value)}
                  />
                </div>
              </div>
            )}
          </div>

          {current.isPending && (
            <div className="border-t border-console-line">
              <LoadingRows label={`Loading ${words.many}`} />
            </div>
          )}
          {current.isError && (
            <div className="border-t border-console-line p-3">
              <Problem
                title={`Could not load the ${words.many}.`}
                message={current.error.message}
                onRetry={() => void current.refetch()}
              />
            </div>
          )}
          {items &&
            (rows.length > 0 ? (
              <MasterDataTable
                tab={tab}
                rows={rows}
                tree={tree}
                showAdded={
                  tab === 'amenities' ||
                  tab === 'categories' ||
                  sort === 'oldest' ||
                  sort === 'newest'
                }
                selectedId={showPanel ? selectedId : null}
                locationName={locationName}
                onOpen={openRow}
                onPower={(target) => {
                  const ask = () => {
                    open(target.id, false);
                    setConfirming(true);
                  };
                  if (target.id === selectedId) ask();
                  else leave(ask);
                }}
                onMove={(row) => {
                  // Moving on must not lose what was typed; Enter asks about it.
                  if (split && selectedId && !dirty && !busy) select(rows[row]!.item.id);
                }}
                onClose={() => leave(close)}
              />
            ) : (
              <div className="border-t border-console-line">
                <QueueEmptyState
                  icon={MapPinOff}
                  title={filtered ? `No ${words.many} found` : `No ${words.many} yet`}
                  description={
                    filtered
                      ? `None of the ${items.length} ${words.many} match these filters.`
                      : `Add the first ${words.one} to offer it in search and forms.`
                  }
                  action={
                    <Button variant="secondary" size="small" onClick={filtered ? showAll : add}>
                      {filtered ? 'Show all' : addLabel}
                    </Button>
                  }
                />
              </div>
            ))}
          {rows.length > 0 && !tree && (
            <QueuePager
              label={`Pages of ${words.many}`}
              page={page}
              totalPages={totalPages}
              total={shown.length}
              onPage={(next) => setPaging({ rowsKey, page: next })}
            />
          )}
        </section>

        {showPanel && (
          <ReviewFrame
            split={split}
            eyebrow={
              creating
                ? 'Create'
                : `Quick Edit · ${words.one.charAt(0).toUpperCase()}${words.one.slice(1)}`
            }
            verb="Edit"
            name={item?.name}
            fallback={`New ${words.one}`}
            description="Changes are checked by the server and recorded in the audit log."
            notice={notice?.id === selectedId ? notice : null}
            panel={panel}
            onClose={() => leave(close)}
            onClosed={restoreFocus}
          >
            <MasterDataForm
              key={draftKey}
              tab={tab}
              item={item}
              form={form}
              dirty={dirty}
              problem={problem}
              busy={busy}
              confirming={confirming}
              locations={lists.locations ?? []}
              institutions={lists.institutions ?? []}
              onChange={(change) => {
                setProblem(null);
                setDrafts((old) => ({ ...old, [draftKey]: { ...old[draftKey], ...change } }));
              }}
              onSave={() => void save()}
              onStatus={() => void changeStatus()}
              onConfirming={setConfirming}
              onCancel={() => leave(close)}
            />
          </ReviewFrame>
        )}
      </div>

      {leaving && (
        <Modal
          open
          trigger={<span hidden />}
          title="Discard your changes?"
          description={`What you typed for ${item?.name ?? `the new ${words.one}`} was not saved.`}
          onOpenChange={(isOpen) => {
            if (!isOpen) setLeaving(null);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const before = leaveTrigger.current;
            (before?.isConnected ? before : panel.current)?.focus();
          }}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLeaving(null)}>
              Keep editing
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                forget(draftKey);
                setLeaving(null);
                leaving.next();
              }}
            >
              Discard changes
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
