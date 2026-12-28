import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Power } from 'lucide-react';
import { useOptionalAuth } from '../../lib/auth-store';
import { ApiError } from '../../lib/api-client';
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
  type AdminAmenity,
  type AdminInstitution,
  type AdminLocation,
  type AdminPropertyCategory,
  type LocationType,
} from '../../lib/master-data-api';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Drawer } from '../../components/ui/drawer';
import { ErrorState } from '../../components/ui/error-state';
import { EmptyState } from '../../components/ui/empty-state';

type TabKey = 'locations' | 'institutions' | 'amenities' | 'categories';

const LOCATION_TYPES: LocationType[] = ['country', 'state', 'district', 'city', 'neighbourhood'];

function parseAliases(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseOptionalCoord(raw: string, label: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return num;
}

function formatError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unable to save master-data change.';
}

export function AdminMasterDataPage() {
  const refreshSession = useOptionalAuth()?.refreshSession;
  const opener = useRef<HTMLElement | null>(null);
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>('locations');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Shared form fields
  const [name, setName] = useState('');
  const [locType, setLocType] = useState<LocationType>('neighbourhood');
  const [parentId, setParentId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [aliasesText, setAliasesText] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [icon, setIcon] = useState('');
  const [isActive, setIsActive] = useState(true);

  const locationsQuery = useQuery({
    queryKey: ['admin', 'master-data', 'locations'],
    queryFn: ({ signal }) => listAdminLocations(signal),
  });
  const institutionsQuery = useQuery({
    queryKey: ['admin', 'master-data', 'institutions'],
    queryFn: ({ signal }) => listAdminInstitutions(signal),
  });
  const amenitiesQuery = useQuery({
    queryKey: ['admin', 'master-data', 'amenities'],
    queryFn: ({ signal }) => listAdminAmenities(signal),
  });
  const categoriesQuery = useQuery({
    queryKey: ['admin', 'master-data', 'categories'],
    queryFn: ({ signal }) => listAdminPropertyCategories(signal),
  });

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'master-data'] });
    await queryClient.invalidateQueries({ queryKey: ['public', 'master-data'] });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmedName = name.trim();
      if (!trimmedName) throw new Error('Name is required.');

      if (activeTab === 'locations') {
        const lat = parseOptionalCoord(latitude, 'Latitude', -90, 90);
        const lng = parseOptionalCoord(longitude, 'Longitude', -180, 180);
        if ((lat === null) !== (lng === null)) {
          throw new Error('Provide both latitude and longitude, or leave both blank.');
        }
        const orderNum = Number(displayOrder);
        if (!Number.isInteger(orderNum) || orderNum < 0 || orderNum > 10000) {
          throw new Error('Display order must be a whole number between 0 and 10000.');
        }
        const payload = {
          name: trimmedName,
          type: locType,
          parent_id: parentId || null,
          latitude: lat,
          longitude: lng,
          aliases: parseAliases(aliasesText),
          display_order: orderNum,
          is_active: isActive,
        };
        return editingId ? updateAdminLocation(editingId, payload) : createAdminLocation(payload);
      }

      if (activeTab === 'institutions') {
        if (!locationId) throw new Error('Parent location is required.');
        const lat = parseOptionalCoord(latitude, 'Latitude', -90, 90);
        const lng = parseOptionalCoord(longitude, 'Longitude', -180, 180);
        if ((lat === null) !== (lng === null)) {
          throw new Error('Provide both latitude and longitude, or leave both blank.');
        }
        const payload = {
          name: trimmedName,
          location_id: locationId,
          latitude: lat,
          longitude: lng,
          aliases: parseAliases(aliasesText),
          is_active: isActive,
        };
        return editingId
          ? updateAdminInstitution(editingId, payload)
          : createAdminInstitution(payload);
      }

      if (activeTab === 'amenities') {
        const payload = {
          name: trimmedName,
          icon: icon.trim() || null,
          is_active: isActive,
        };
        return editingId ? updateAdminAmenity(editingId, payload) : createAdminAmenity(payload);
      }

      const payload = { name: trimmedName, is_active: isActive };
      return editingId
        ? updateAdminPropertyCategory(editingId, payload)
        : createAdminPropertyCategory(payload);
    },
    onSuccess: async () => {
      await invalidateAll();
      setDrawerOpen(false);
      setFormError(null);
      setStatusNotice('Master data saved.');
    },
    onError: (err) => {
      setFormError(formatError(err));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (item: { id: string; nextActive: boolean }) => {
      if (activeTab === 'locations') {
        return updateAdminLocation(item.id, { is_active: item.nextActive });
      }
      if (activeTab === 'institutions') {
        return updateAdminInstitution(item.id, { is_active: item.nextActive });
      }
      if (activeTab === 'amenities') {
        return updateAdminAmenity(item.id, { is_active: item.nextActive });
      }
      return updateAdminPropertyCategory(item.id, { is_active: item.nextActive });
    },
    onSuccess: async (_res, vars) => {
      await invalidateAll();
      setStatusNotice(vars.nextActive ? 'Record reactivated.' : 'Record deactivated.');
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setFormError(null);
    setName('');
    setLocType('neighbourhood');
    setParentId('');
    setLocationId(locationsQuery.data?.[0]?.id ?? '');
    setAliasesText('');
    setDisplayOrder('0');
    setLatitude('');
    setLongitude('');
    setIcon('');
    setIsActive(true);
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawerOpen(true);
  };

  const openEditLocation = (loc: AdminLocation) => {
    setEditingId(loc.id);
    setFormError(null);
    setName(loc.name);
    setLocType(loc.type);
    setParentId(loc.parent_id ?? '');
    setAliasesText(loc.aliases.join(', '));
    setDisplayOrder(String(loc.display_order));
    setLatitude(loc.latitude !== null ? String(loc.latitude) : '');
    setLongitude(loc.longitude !== null ? String(loc.longitude) : '');
    setIsActive(loc.is_active);
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawerOpen(true);
  };

  const openEditInstitution = (inst: AdminInstitution) => {
    setEditingId(inst.id);
    setFormError(null);
    setName(inst.name);
    setLocationId(inst.location_id);
    setAliasesText(inst.aliases.join(', '));
    setLatitude(inst.latitude !== null ? String(inst.latitude) : '');
    setLongitude(inst.longitude !== null ? String(inst.longitude) : '');
    setIsActive(inst.is_active);
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawerOpen(true);
  };

  const openEditAmenity = (am: AdminAmenity) => {
    setEditingId(am.id);
    setFormError(null);
    setName(am.name);
    setIcon(am.icon ?? '');
    setIsActive(am.is_active);
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawerOpen(true);
  };

  const openEditCategory = (cat: AdminPropertyCategory) => {
    setEditingId(cat.id);
    setFormError(null);
    setName(cat.name);
    setIsActive(cat.is_active);
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawerOpen(true);
  };

  const handleToggleActive = (id: string, currentActive: boolean, label: string) => {
    if (
      currentActive &&
      typeof window !== 'undefined' &&
      !window.confirm(
        `Deactivate "${label}"? Existing references remain intact, but it will be hidden from public pickers.`,
      )
    ) {
      return;
    }
    toggleMutation.mutate({ id, nextActive: !currentActive });
  };

  const locationNameById = new Map((locationsQuery.data ?? []).map((l) => [l.id, l.name]));

  const currentQuery =
    activeTab === 'locations'
      ? locationsQuery
      : activeTab === 'institutions'
        ? institutionsQuery
        : activeTab === 'amenities'
          ? amenitiesQuery
          : categoriesQuery;

  const accessError = [currentQuery.error, saveMutation.error, toggleMutation.error].find(
    (err) =>
      err instanceof ApiError &&
      (err.status === 401 ||
        ['FORBIDDEN_ROLE', 'MFA_REQUIRED', 'ACCOUNT_DISABLED'].includes(err.code)),
  );
  useEffect(() => {
    if (accessError) void refreshSession?.();
  }, [accessError, refreshSession]);
  if (accessError) return <p role="alert">{formatError(accessError)}</p>;

  return (
    <div className="space-y-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">Master Data Management</h1>
          <p className="text-sm text-muted">
            Manage locations, institutions, amenities, and property categories. All changes are
            audit-logged.
          </p>
        </div>
        <Button type="button" onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add {activeTab === 'categories' ? 'Category' : activeTab.slice(0, -1)}
        </Button>
      </div>

      {toggleMutation.isError && <p role="alert">{formatError(toggleMutation.error)}</p>}
      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          {statusNotice}
        </div>
      )}

      <div role="tablist" aria-label="Master data catalogs" className="flex flex-wrap gap-2">
        {(
          [
            ['locations', 'Locations'],
            ['institutions', 'Institutions'],
            ['amenities', 'Amenities'],
            ['categories', 'Property Categories'],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            variant={activeTab === key ? 'primary' : 'secondary'}
            onClick={() => {
              setActiveTab(key);
              setStatusNotice(null);
            }}
          >
            {label}
          </Button>
        ))}
      </div>

      <Card>
        {currentQuery.isLoading ? (
          <p role="status" className="py-8 text-center text-sm text-muted">
            Loading {activeTab}…
          </p>
        ) : currentQuery.isError ? (
          <ErrorState
            title="Unable to load master data"
            description={formatError(currentQuery.error)}
            onRetry={() => void currentQuery.refetch()}
          />
        ) : (currentQuery.data?.length ?? 0) === 0 ? (
          <EmptyState
            title={`No ${activeTab} configured`}
            description="Create the first entry to populate public discovery pickers."
            action={
              <Button type="button" onClick={openCreate}>
                Add {activeTab === 'categories' ? 'Category' : activeTab.slice(0, -1)}
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted">
                  <th className="py-3 pr-4">Name</th>
                  {activeTab === 'locations' && (
                    <>
                      <th className="py-3 pr-4">Type</th>
                      <th className="py-3 pr-4">Parent</th>
                      <th className="py-3 pr-4">Order</th>
                      <th className="py-3 pr-4">Aliases</th>
                    </>
                  )}
                  {activeTab === 'institutions' && (
                    <>
                      <th className="py-3 pr-4">Location</th>
                      <th className="py-3 pr-4">Coordinates</th>
                      <th className="py-3 pr-4">Aliases</th>
                    </>
                  )}
                  {activeTab === 'amenities' && <th className="py-3 pr-4">Icon</th>}
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {activeTab === 'locations' &&
                  (locationsQuery.data ?? []).map((loc) => (
                    <tr key={loc.id}>
                      <td className="py-3 pr-4 font-medium text-ink">{loc.name}</td>
                      <td className="py-3 pr-4 capitalize">{loc.type}</td>
                      <td className="py-3 pr-4">
                        {loc.parent_id
                          ? (locationNameById.get(loc.parent_id) ?? loc.parent_id)
                          : '—'}
                      </td>
                      <td className="py-3 pr-4">{loc.display_order}</td>
                      <td className="py-3 pr-4">{loc.aliases.join(', ') || '—'}</td>
                      <td className="py-3 pr-4">
                        <Badge tone={loc.is_active ? 'success' : 'neutral'}>
                          {loc.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right space-x-2">
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Edit ${loc.name}`}
                          onClick={() => openEditLocation(loc)}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`${loc.is_active ? 'Deactivate' : 'Reactivate'} ${loc.name}`}
                          onClick={() => handleToggleActive(loc.id, loc.is_active, loc.name)}
                        >
                          <Power className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}

                {activeTab === 'institutions' &&
                  (institutionsQuery.data ?? []).map((inst) => (
                    <tr key={inst.id}>
                      <td className="py-3 pr-4 font-medium text-ink">{inst.name}</td>
                      <td className="py-3 pr-4">
                        {locationNameById.get(inst.location_id) ?? inst.location_id}
                      </td>
                      <td className="py-3 pr-4">
                        {inst.latitude !== null && inst.longitude !== null
                          ? `${inst.latitude}, ${inst.longitude}`
                          : '—'}
                      </td>
                      <td className="py-3 pr-4">{inst.aliases.join(', ') || '—'}</td>
                      <td className="py-3 pr-4">
                        <Badge tone={inst.is_active ? 'success' : 'neutral'}>
                          {inst.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right space-x-2">
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Edit ${inst.name}`}
                          onClick={() => openEditInstitution(inst)}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`${inst.is_active ? 'Deactivate' : 'Reactivate'} ${inst.name}`}
                          onClick={() => handleToggleActive(inst.id, inst.is_active, inst.name)}
                        >
                          <Power className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}

                {activeTab === 'amenities' &&
                  (amenitiesQuery.data ?? []).map((am) => (
                    <tr key={am.id}>
                      <td className="py-3 pr-4 font-medium text-ink">{am.name}</td>
                      <td className="py-3 pr-4">{am.icon ?? '—'}</td>
                      <td className="py-3 pr-4">
                        <Badge tone={am.is_active ? 'success' : 'neutral'}>
                          {am.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right space-x-2">
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Edit ${am.name}`}
                          onClick={() => openEditAmenity(am)}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`${am.is_active ? 'Deactivate' : 'Reactivate'} ${am.name}`}
                          onClick={() => handleToggleActive(am.id, am.is_active, am.name)}
                        >
                          <Power className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}

                {activeTab === 'categories' &&
                  (categoriesQuery.data ?? []).map((cat) => (
                    <tr key={cat.id}>
                      <td className="py-3 pr-4 font-medium text-ink">{cat.name}</td>
                      <td className="py-3 pr-4">
                        <Badge tone={cat.is_active ? 'success' : 'neutral'}>
                          {cat.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right space-x-2">
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Edit ${cat.name}`}
                          onClick={() => openEditCategory(cat)}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`${cat.is_active ? 'Deactivate' : 'Reactivate'} ${cat.name}`}
                          onClick={() => handleToggleActive(cat.id, cat.is_active, cat.name)}
                        >
                          <Power className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
        trigger={<span className="sr-only" />}
        title={`${editingId ? 'Edit' : 'Create'} ${activeTab === 'categories' ? 'Category' : activeTab.slice(0, -1)}`}
        description="Updates are validated server-side and recorded in audit logs."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            saveMutation.mutate();
          }}
        >
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="md-name" className="block text-sm font-medium text-ink mb-1">
              Name
            </label>
            <input
              id="md-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
            />
          </div>

          {activeTab === 'locations' && (
            <>
              <div>
                <label htmlFor="md-type" className="block text-sm font-medium text-ink mb-1">
                  Location Type
                </label>
                <select
                  id="md-type"
                  value={locType}
                  onChange={(e) => setLocType(e.target.value as LocationType)}
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
                >
                  {LOCATION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="md-parent" className="block text-sm font-medium text-ink mb-1">
                  Parent Location
                </label>
                <select
                  id="md-parent"
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
                >
                  <option value="">None (top-level)</option>
                  {(locationsQuery.data ?? [])
                    .filter((l) => l.id !== editingId)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.type})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="md-order" className="block text-sm font-medium text-ink mb-1">
                  Display Order
                </label>
                <input
                  id="md-order"
                  type="number"
                  min={0}
                  max={10000}
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
                />
              </div>
            </>
          )}

          {activeTab === 'institutions' && (
            <div>
              <label htmlFor="md-location" className="block text-sm font-medium text-ink mb-1">
                Location
              </label>
              <select
                id="md-location"
                required
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
              >
                <option value="">Select location</option>
                {(locationsQuery.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.type})
                  </option>
                ))}
              </select>
            </div>
          )}

          {(activeTab === 'locations' || activeTab === 'institutions') && (
            <>
              <div>
                <label htmlFor="md-aliases" className="block text-sm font-medium text-ink mb-1">
                  Aliases (comma-separated)
                </label>
                <input
                  id="md-aliases"
                  type="text"
                  value={aliasesText}
                  onChange={(e) => setAliasesText(e.target.value)}
                  placeholder="e.g. 5th Mile, Near Campus"
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="md-lat" className="block text-sm font-medium text-ink mb-1">
                    Latitude
                  </label>
                  <input
                    id="md-lat"
                    type="text"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="27.33"
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="md-lng" className="block text-sm font-medium text-ink mb-1">
                    Longitude
                  </label>
                  <input
                    id="md-lng"
                    type="text"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="88.61"
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === 'amenities' && (
            <div>
              <label htmlFor="md-icon" className="block text-sm font-medium text-ink mb-1">
                Icon identifier
              </label>
              <input
                id="md-icon"
                type="text"
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="e.g. wifi"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-ink"
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => {
                if (
                  editingId &&
                  !e.target.checked &&
                  !window.confirm('Deactivate this record and hide it from public pickers?')
                )
                  return;
                setIsActive(e.target.checked);
              }}
            />
            Active (visible in public selectors)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
