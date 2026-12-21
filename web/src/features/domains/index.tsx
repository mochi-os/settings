// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState, useMemo } from 'react'
import type { Domain, Route as RouteType, Delegation } from '@/types/domains'
import { useLingui, Trans } from '@lingui/react/macro'
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  FieldRow,
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
  EmptyState,
  GeneralError,
  Input,
  Label,
  ListSkeleton,
  naturalCompare,
  Skeleton,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  PageHeader,
  Main,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  usePageTitle,
  toast,
  getErrorMessage,
  useFormat,
} from '@mochi/web'
import {
  Check,
  ChevronRight,
  Globe,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Route,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useStepUp } from '@/lib/use-step-up'
import {
  useDomainsData,
  useCreateDomain,
  useDomainDetails,
  useUpdateDomain,
  useDeleteDomain,
  useVerifyDomain,
  useCreateRoute,
  useUpdateRoute,
  useDeleteRoute,
  useCreateDelegation,
  useDeleteDelegation,
  useUserSearch,
  useApps,
  useEntities,
} from '@/hooks/use-domains'

// A route method's label, for the method pickers and the route table alike.
function useMethodLabels(): Record<string, string> {
  const { t } = useLingui()
  return { app: t`App`, entity: t`Entity`, redirect: t`Redirect` }
}

function AddDomainDialog({ onSuccess }: { onSuccess: () => void }) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const [domain, setDomain] = useState('')
  const createDomain = useCreateDomain()
  const stepUp = useStepUp()

  // The server starts answering for the hostname, so registering it takes a
  // step-up, whose proof the request spends.
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    stepUp.request((token) =>
      createDomain.mutate(
        { domain, token },
        {
          onSuccess: () => {
            toast.success(t`Domain created`)
            setOpen(false)
            setDomain('')
            onSuccess()
          },
          onError: (error: unknown) => {
            toast.error(getErrorMessage(error, t`Failed to create domain`))
          },
        }
      )
    )
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={setOpen}>
      <ResponsiveDialogTrigger asChild>
        <Button size='sm' variant='outline'>
          <Plus className='me-2 h-4 w-4' />
          <Trans>Add domain</Trans>
        </Button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent>
        <form onSubmit={handleSubmit}>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              <Trans>Add domain</Trans>
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>
              <Trans>Add domain</Trans>
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <div className='grid gap-4 py-4'>
            <div className='grid gap-2'>
              <Label htmlFor='domain'>
                <Trans>Domain</Trans>
              </Label>
              <Input
                id='domain'
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder={t`example.com or *.example.com`}
                required
              />
            </div>
          </div>
          <ResponsiveDialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setOpen(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type='submit'
              loading={createDomain.isPending}
              icon={<Plus className='size-4' />}
            >
              <Trans>Add domain</Trans>
            </Button>
          </ResponsiveDialogFooter>
        </form>
        {stepUp.dialog}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function AddRouteDialog({
  domain,
  onSuccess,
  delegations,
  admin,
}: {
  domain: string
  onSuccess: () => void
  delegations?: Delegation[]
  admin: boolean
}) {
  const { t } = useLingui()
  const { formatList } = useFormat()
  const methodLabels = useMethodLabels()
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState('')
  const [method, setMethod] = useState('app')
  const [target, setTarget] = useState('')
  const [priority, setPriority] = useState('0')
  const createRoute = useCreateRoute()
  const stepUp = useStepUp()
  const { data: apps, error: appsError } = useApps()
  const { data: entities, error: entitiesError } = useEntities()

  // Check if path is allowed for non-admin users
  const isPathAllowed = (testPath: string): boolean => {
    if (admin) return true
    if (!delegations || delegations.length === 0) return false
    return delegations.some((d) => {
      // Mirrors the server's delegation_covers: trailing slashes are stripped
      // first, so "" and "/" both cover the whole domain, and matching is on
      // whole path segments (/blog covers /blog/post, not /blogger).
      const delegated = d.path.replace(/\/+$/, '')
      if (delegated === '') return true
      return testPath === delegated || testPath.startsWith(delegated + '/')
    })
  }

  const pathAllowed = isPathAllowed(path)
  const allowedPaths = delegations?.map((d) => d.path || '/') || []
  const paths = formatList(allowedPaths)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const create = (token?: string) =>
      createRoute.mutate(
        {
          domain,
          path,
          method,
          target,
          priority: parseInt(priority, 10),
          ...(token ? { token } : {}),
        },
        {
          onSuccess: () => {
            toast.success(t`Route created`)
            setOpen(false)
            setPath('')
            setMethod('app')
            setTarget('')
            setPriority('0')
            onSuccess()
          },
          onError: (error: unknown) => {
            toast.error(getErrorMessage(error, t`Failed to create route`))
          },
        }
      )
    // A route decides what a hostname serves, so an administrator's takes a
    // step-up; a delegate's under their own paths does not.
    if (admin) stepUp.request(create)
    else create()
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={setOpen}>
      <ResponsiveDialogTrigger asChild>
        <Button size='sm' variant='outline'>
          <Plus className='me-2 h-4 w-4' />
          <Trans>Add route</Trans>
        </Button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent>
        <form onSubmit={handleSubmit}>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              <Trans>Add route</Trans>
            </ResponsiveDialogTitle>
            {!admin && allowedPaths.length > 0 && (
              <ResponsiveDialogDescription>
                {t`You can manage these paths: ${paths}`}
              </ResponsiveDialogDescription>
            )}
          </ResponsiveDialogHeader>
          <div className='grid gap-4 py-4'>
            <div className='grid gap-2'>
              <Label htmlFor='path'>
                <Trans>Path</Trans>
              </Label>
              <Input
                id='path'
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder={t`/ or /blog`}
                className={
                  !admin && !pathAllowed && path ? 'border-destructive' : ''
                }
              />
              {!admin && !pathAllowed && path && (
                <p className='text-destructive text-xs'>
                  {t`Path not allowed. You can only add routes under: ${formatList(allowedPaths)}`}
                </p>
              )}
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='method'>
                <Trans>Method</Trans>
              </Label>
              <select
                id='method'
                value={method}
                onChange={(e) => {
                  setMethod(e.target.value)
                  setTarget('')
                }}
                className='border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none'
              >
                <option value='app'>{methodLabels.app}</option>
                <option value='entity'>{methodLabels.entity}</option>
                <option value='redirect'>{methodLabels.redirect}</option>
              </select>
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='target'>
                <Trans>Target</Trans>
              </Label>
              {method === 'app' ? (
                <select
                  id='target'
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  required
                  className='border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none'
                >
                  <option value='' disabled className='text-muted-foreground'>
                    <Trans>Select an app</Trans>
                  </option>
                  {apps?.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name}
                    </option>
                  ))}
                </select>
              ) : method === 'entity' ? (
                <select
                  id='target'
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  required
                  className='border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none'
                >
                  <option value='' disabled className='text-muted-foreground'>
                    <Trans>Select an entity</Trans>
                  </option>
                  {entities?.map((entity) => (
                    <option key={entity.id} value={entity.id}>
                      {entity.name}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id='target'
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder='https://example.com'
                  required
                />
              )}
              {((method === 'app' && appsError) ||
                (method === 'entity' && entitiesError)) && (
                <p className='text-destructive text-xs'>{t`Failed to load`}</p>
              )}
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='priority'>
                <Trans>Priority</Trans>
              </Label>
              <Input
                id='priority'
                type='number'
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                placeholder='0'
              />
            </div>
          </div>
          <ResponsiveDialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setOpen(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type='submit'
              loading={createRoute.isPending}
              disabled={!admin && !pathAllowed}
              icon={<Plus className='size-4' />}
            >
              <Trans>Add route</Trans>
            </Button>
          </ResponsiveDialogFooter>
        </form>
        {stepUp.dialog}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function EditRouteDialog({
  route,
  onSuccess,
  admin,
}: {
  route: RouteType
  onSuccess: () => void
  admin: boolean
}) {
  const { t } = useLingui()
  const methodLabels = useMethodLabels()
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState(route.method)
  const [target, setTarget] = useState(route.target)
  const [priority, setPriority] = useState(String(route.priority))
  const [enabled, setEnabled] = useState(route.enabled === 1)
  const updateRoute = useUpdateRoute()
  const stepUp = useStepUp()
  const { data: apps, error: appsError } = useApps()
  const { data: entities, error: entitiesError } = useEntities()

  const routeDirty = useMemo(() => {
    const priorityNum = parseInt(priority, 10)
    return (
      method !== route.method ||
      target !== route.target ||
      priorityNum !== route.priority ||
      enabled !== (route.enabled === 1)
    )
  }, [method, target, priority, enabled, route])

  // The route's own target stays a choice where the list lacks it - a
  // delegate's entity, an app since removed - so the select shows it and,
  // being required, does not refuse to submit for want of a selection.
  const choices = method === 'app' ? apps : entities
  const current =
    method === route.method &&
    route.target !== '' &&
    !choices?.some((choice) => choice.id === route.target)
      ? { id: route.target, name: route.target_name || route.target }
      : null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!routeDirty) {
      setOpen(false)
      return
    }
    // The method and target go only when changed, so a target left alone is
    // never part of the save.
    const moved = method !== route.method || target !== route.target
    const save = (token?: string) =>
      updateRoute.mutate(
        {
          domain: route.domain,
          path: route.path,
          ...(method !== route.method ? { method } : {}),
          ...(moved ? { target } : {}),
          priority: parseInt(priority, 10),
          enabled,
          ...(token ? { token } : {}),
        },
        {
          onSuccess: () => {
            toast.success(t`Route updated`)
            setOpen(false)
            onSuccess()
          },
          onError: (error: unknown) => {
            toast.error(getErrorMessage(error, t`Failed to update route`))
          },
        }
      )
    // As a route's creation: an administrator's change takes a step-up.
    if (admin) stepUp.request(save)
    else save()
  }

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen)
    if (isOpen) {
      setMethod(route.method)
      setTarget(route.target)
      setPriority(String(route.priority))
      setEnabled(route.enabled === 1)
    }
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <ResponsiveDialogTrigger asChild>
            <Button
              variant='ghost'
              size='icon'
              className='h-8 w-8'
              aria-label={t`Edit route`}
            >
              <Pencil className='h-4 w-4' />
            </Button>
          </ResponsiveDialogTrigger>
        </TooltipTrigger>
        <TooltipContent>{t`Edit route`}</TooltipContent>
      </Tooltip>
      <ResponsiveDialogContent>
        <form onSubmit={handleSubmit}>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              <Trans>Edit route</Trans>
            </ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <div className='grid gap-4 py-4'>
            <div className='grid gap-2'>
              <Label htmlFor='edit-method'>
                <Trans>Method</Trans>
              </Label>
              <select
                id='edit-method'
                value={method}
                onChange={(e) => {
                  setMethod(e.target.value)
                  setTarget('')
                }}
                className='border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none'
              >
                <option value='app'>{methodLabels.app}</option>
                <option value='entity'>{methodLabels.entity}</option>
                <option value='redirect'>{methodLabels.redirect}</option>
              </select>
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='edit-target'>
                <Trans>Target</Trans>
              </Label>
              {method === 'app' ? (
                <select
                  id='edit-target'
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  required
                  className='border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none'
                >
                  <option value='' disabled className='text-muted-foreground'>
                    <Trans>Select an app</Trans>
                  </option>
                  {current && (
                    <option value={current.id}>{current.name}</option>
                  )}
                  {apps?.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name}
                    </option>
                  ))}
                </select>
              ) : method === 'entity' ? (
                <select
                  id='edit-target'
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  required
                  className='border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none'
                >
                  <option value='' disabled className='text-muted-foreground'>
                    <Trans>Select an entity</Trans>
                  </option>
                  {current && (
                    <option value={current.id}>{current.name}</option>
                  )}
                  {entities?.map((entity) => (
                    <option key={entity.id} value={entity.id}>
                      {entity.name}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id='edit-target'
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder='https://example.com'
                  required
                />
              )}
              {((method === 'app' && appsError) ||
                (method === 'entity' && entitiesError)) && (
                <p className='text-destructive text-xs'>{t`Failed to load`}</p>
              )}
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='edit-priority'>
                <Trans>Priority</Trans>
              </Label>
              <Input
                id='edit-priority'
                type='number'
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                placeholder='0'
              />
            </div>
            <div className='flex items-center gap-2'>
              <input
                id='edit-enabled'
                type='checkbox'
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className='h-4 w-4'
              />
              <Label htmlFor='edit-enabled'>
                <Trans>Enabled</Trans>
              </Label>
            </div>
          </div>
          <ResponsiveDialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setOpen(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type='submit'
              loading={updateRoute.isPending}
              disabled={!routeDirty}
              icon={<Check className='size-4' />}
            >
              <Trans>Save changes</Trans>
            </Button>
          </ResponsiveDialogFooter>
        </form>
        {stepUp.dialog}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function AddDelegationDialog({
  domain,
  onSuccess,
}: {
  domain: string
  onSuccess: () => void
}) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedUser, setSelectedUser] = useState<{
    uid: string
    username: string
  } | null>(null)
  const [showResults, setShowResults] = useState(false)
  const createDelegation = useCreateDelegation()
  const stepUp = useStepUp()
  const { data: searchResults, isLoading: isSearching } =
    useUserSearch(searchQuery)

  // A delegation hands a path of the hostname to another account, so it
  // takes a step-up, whose proof the request spends.
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUser) return
    const owner = selectedUser.uid
    stepUp.request((token) =>
      createDelegation.mutate(
        { domain, path, owner, token },
        {
          onSuccess: () => {
            toast.success(t`Delegation created`)
            setOpen(false)
            setPath('')
            setSearchQuery('')
            setSelectedUser(null)
            onSuccess()
          },
          onError: (error: unknown) => {
            toast.error(getErrorMessage(error, t`Failed to create delegation`))
          },
        }
      )
    )
  }

  const handleSelectUser = (user: { uid: string; username: string }) => {
    setSelectedUser(user)
    setSearchQuery(user.username)
    setShowResults(false)
  }

  const handleSearchChange = (value: string) => {
    setSearchQuery(value)
    setSelectedUser(null)
    setShowResults(true)
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={setOpen}>
      <ResponsiveDialogTrigger asChild>
        <Button size='sm' variant='outline'>
          <Plus className='me-2 h-4 w-4' />
          <Trans>Add delegation</Trans>
        </Button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent>
        <form onSubmit={handleSubmit}>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              <Trans>Add delegation</Trans>
            </ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <div className='grid gap-4 py-4'>
            <div className='grid gap-2'>
              <Label htmlFor='path'>
                <Trans>Path</Trans>
              </Label>
              <Input
                id='path'
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder={t`/ or /blog`}
              />
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='user'>
                <Trans>User</Trans>
              </Label>
              <div className='relative'>
                <Input
                  id='user'
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  onFocus={() => setShowResults(true)}
                  onBlur={() => setTimeout(() => setShowResults(false), 200)}
                  placeholder={t`Search for a user`}
                  autoComplete='off'
                />
                {showResults && searchQuery.length >= 2 && (
                  <div className='bg-popover absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-md border shadow-lg'>
                    {isSearching ? (
                      <div className='text-muted-foreground flex items-center gap-2 p-2 text-sm'>
                        <Loader2 className='h-4 w-4 animate-spin' />
                        <Trans>Searching...</Trans>
                      </div>
                    ) : searchResults && searchResults.length > 0 ? (
                      searchResults.map((user) => (
                        <button
                          key={user.uid}
                          type='button'
                          className='hover:bg-hover hover:text-hover-foreground flex w-full items-center justify-between px-3 py-2 text-start text-sm'
                          onClick={() => handleSelectUser(user)}
                        >
                          <span>{user.username}</span>
                          <span className='text-muted-foreground text-xs'>
                            {user.role === 'administrator'
                              ? t`Administrator`
                              : t`User`}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className='text-muted-foreground p-2 text-sm'>
                        <Trans>No users found</Trans>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          <ResponsiveDialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setOpen(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type='submit'
              loading={createDelegation.isPending}
              disabled={!selectedUser}
              icon={<Plus className='size-4' />}
            >
              <Trans>Add delegation</Trans>
            </Button>
          </ResponsiveDialogFooter>
        </form>
        {stepUp.dialog}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function RouteRow({
  route,
  onDelete,
  onUpdate,
  isDeleting,
  admin,
}: {
  route: RouteType
  onDelete: () => void
  onUpdate: () => void
  isDeleting: boolean
  admin: boolean
}) {
  const { t } = useLingui()
  const methodLabels = useMethodLabels()
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)

  return (
    <TableRow>
      <TableCell className='font-mono text-sm'>{route.path || '/'}</TableCell>
      <TableCell>{methodLabels[route.method] ?? route.method}</TableCell>
      <TableCell className='max-w-[200px] truncate text-sm'>
        {route.target_name || route.target}
      </TableCell>
      <TableCell>{route.priority}</TableCell>
      <TableCell>
        {route.enabled ? <Trans>Enabled</Trans> : <Trans>Disabled</Trans>}
      </TableCell>
      <TableCell className='text-end'>
        {route.manageable && (
          <div className='flex justify-end gap-1'>
            <EditRouteDialog route={route} onSuccess={onUpdate} admin={admin} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant='ghost'
                  size='icon'
                  className='h-8 w-8'
                  loading={isDeleting}
                  icon={<Trash2 className='h-4 w-4' />}
                  aria-label={t`Delete route`}
                  onClick={() => setShowDeleteDialog(true)}
                ></Button>
              </TooltipTrigger>
              <TooltipContent>{t`Delete route`}</TooltipContent>
            </Tooltip>
            <ConfirmDialog
              open={showDeleteDialog}
              onOpenChange={setShowDeleteDialog}
              title={t`Delete route?`}
              desc={t`This will remove the route for path "${route.path || '/'}".`}
              confirmText={t`Delete`}
              icon={<Trash2 className='size-4' />}
              destructive
              handleConfirm={() => {
                onDelete()
                setShowDeleteDialog(false)
              }}
              isLoading={isDeleting}
            />
          </div>
        )}
      </TableCell>
    </TableRow>
  )
}

function DelegationRow({
  delegation,
  onDelete,
  isDeleting,
}: {
  delegation: Delegation
  onDelete: () => void
  isDeleting: boolean
}) {
  const { t } = useLingui()
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)

  return (
    <TableRow>
      <TableCell className='font-mono text-sm'>
        {delegation.path || '/'}
      </TableCell>
      <TableCell>{delegation.username}</TableCell>
      <TableCell className='text-end'>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='ghost'
              size='icon'
              loading={isDeleting}
              icon={<Trash2 className='h-4 w-4' />}
              aria-label={t`Delete delegation`}
              onClick={() => setShowDeleteDialog(true)}
            ></Button>
          </TooltipTrigger>
          <TooltipContent>{t`Delete delegation`}</TooltipContent>
        </Tooltip>
        <ConfirmDialog
          open={showDeleteDialog}
          onOpenChange={setShowDeleteDialog}
          title={t`Delete delegation?`}
          desc={t`This will remove the delegation for ${delegation.username} on path "${delegation.path || '/'}".`}
          confirmText={t`Delete`}
          icon={<Trash2 className='size-4' />}
          destructive
          handleConfirm={() => {
            onDelete()
            setShowDeleteDialog(false)
          }}
          isLoading={isDeleting}
        />
      </TableCell>
    </TableRow>
  )
}

function DomainDetails({
  domain,
  isAdmin,
  onDelete,
  isDeleting,
}: {
  domain: Domain
  isAdmin: boolean
  onDelete?: () => void
  isDeleting?: boolean
}) {
  const { t } = useLingui()
  // The DNS name the verification record goes under.
  const record = '_mochi-verify.' + domain.domain
  const [expanded, setExpanded] = useState(false)
  const { data, isLoading, error, refetch } = useDomainDetails(
    expanded ? domain.domain : ''
  )
  const updateDomain = useUpdateDomain()
  const verifyDomain = useVerifyDomain()
  const deleteRoute = useDeleteRoute()
  const deleteDelegation = useDeleteDelegation()
  const [deletingRoute, setDeletingRoute] = useState<string | null>(null)
  const [deletingDelegation, setDeletingDelegation] = useState<string | null>(
    null
  )
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showTlsDialog, setShowTlsDialog] = useState(false)
  const stepUp = useStepUp()
  const admin = data?.admin ?? false

  // A domain's settings decide whether its hostname routes at all, how it is
  // served and whose handles it offers, so each change takes a step-up, whose
  // proof the request spends; the switch moves once it is proven.
  const update = (change: {
    verified?: boolean
    tls?: boolean
    automatic?: boolean
  }) =>
    stepUp.request((token) =>
      updateDomain.mutate(
        { domain: domain.domain, ...change, token },
        {
          onSuccess: () => toast.success(t`Domain updated`),
          onError: (error) =>
            toast.error(getErrorMessage(error, t`Failed to update domain`)),
        }
      )
    )

  const handleToggleVerified = (checked: boolean) =>
    update({ verified: checked })

  const setTls = (checked: boolean) => update({ tls: checked })

  // Turning automatic certificates off is destructive only when no certificate
  // was installed by hand (the domain then stops answering), so confirm only
  // then.
  const handleToggleTls = (checked: boolean) => {
    if (!checked && !domain.certificate) {
      setShowTlsDialog(true)
      return
    }
    setTls(checked)
  }

  // A domain the server set up because someone connected through it offers
  // no handles until a route at / gives it an owner or an administrator opens
  // it to everyone.
  const openable =
    !!domain.automatic &&
    !!data &&
    !data.routes.some((route) => route.path === '/' || route.path === '')

  const handleOpen = () => update({ automatic: false })

  const handleDeleteRoute = (path: string) => {
    const remove = (token?: string) => {
      setDeletingRoute(path)
      deleteRoute.mutate(
        { domain: domain.domain, path, ...(token ? { token } : {}) },
        {
          onSuccess: () => {
            toast.success(t`Route deleted`)
            setDeletingRoute(null)
          },
          onError: (error) => {
            toast.error(getErrorMessage(error, t`Failed to delete route`))
            setDeletingRoute(null)
          },
        }
      )
    }
    // As a route's creation: an administrator's removal takes a step-up.
    if (admin) stepUp.request(remove)
    else remove()
  }

  // Taking a path from the account it was delegated to takes a step-up, as
  // handing it over does.
  const handleDeleteDelegation = (d: Delegation) =>
    stepUp.request((token) => {
      const key = `${d.domain}:${d.path}:${d.owner}`
      setDeletingDelegation(key)
      deleteDelegation.mutate(
        { domain: d.domain, path: d.path, owner: d.owner, token },
        {
          onSuccess: () => {
            toast.success(t`Delegation deleted`)
            setDeletingDelegation(null)
          },
          onError: (error) => {
            toast.error(
              getErrorMessage(error, t`Failed to delete delegation`)
            )
            setDeletingDelegation(null)
          },
        }
      )
    })

  return (
    <Card className='gap-0 py-0 shadow-md'>
      <button
        type='button'
        className='flex w-full cursor-pointer items-center justify-between px-[var(--card-px)] py-4 text-start'
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className='flex items-center gap-3'>
          <Globe className='text-muted-foreground h-5 w-5' />
          <span className='block'>
            <span className='text-base font-semibold'>{domain.domain}</span>
            {isAdmin && (
              <span className='mt-1 flex items-center gap-2'>
                {domain.verified ? (
                  <Badge variant='default' className='text-xs'>
                    <Check className='me-1 h-3 w-3' />
                    <Trans>Verified</Trans>
                  </Badge>
                ) : (
                  <Badge variant='secondary' className='text-xs'>
                    <X className='me-1 h-3 w-3' />
                    <Trans>Unverified</Trans>
                  </Badge>
                )}
                {/* Reported by the server, which is the only side that can
                    answer it: besides the automatic setting and any manual
                    certificate, it turns on the verification policy and
                    whether ACME is configured at all. */}
                {domain.https ? (
                  <Badge variant='outline' className='text-xs'>
                    <Lock className='me-1 h-3 w-3' />
                    {/* jsx-text-ok: protocol acronym, verbatim in every locale */}
                    TLS
                  </Badge>
                ) : null}
              </span>
            )}
          </span>
        </span>
        <ChevronRight
          className={`text-muted-foreground h-5 w-5 transition-transform ${
            expanded ? 'rotate-90' : ''
          }`}
        />
      </button>
      {expanded && (
        <CardContent className='space-y-6 border-t pt-2 pb-6'>
          {/* Admin-only: Settings */}
          {isAdmin && (
            <div className='divide-y-0'>
              <FieldRow label={t`Verified`} inline>
                <Switch
                  checked={domain.verified === 1}
                  onCheckedChange={handleToggleVerified}
                  loading={updateDomain.isPending}
                />
              </FieldRow>
              {domain.token && (
                <FieldRow label={t`DNS verification`}>
                  <div className='flex w-full flex-wrap items-center justify-between gap-3'>
                    <div className='min-w-0 space-y-1'>
                      <p className='text-muted-foreground text-sm'>
                        <Trans>
                          Create a TXT record for{' '}
                          <code className='bg-muted rounded px-1'>{record}</code>
                        </Trans>
                      </p>
                      <p className='font-mono text-xs break-all'>
                        {/* jsx-text-ok: verbatim DNS TXT record value the user copies */}
                        mochi-verify={domain.token}
                      </p>
                    </div>
                    {!domain.verified && (
                      <Button
                        size='sm'
                        variant='outline'
                        loading={verifyDomain.isPending}
                        icon={<Search className='me-2 h-4 w-4' />}
                        onClick={() => {
                          verifyDomain.mutate(domain.domain, {
                            onSuccess: (data) => {
                              if (data.verified) {
                                toast.success(t`Domain verified`)
                              } else {
                                toast.error(t`TXT record not found`)
                              }
                            },
                            onError: (error) => {
                              toast.error(
                                getErrorMessage(
                                  error,
                                  t`Failed to verify domain`
                                )
                              )
                            },
                          })
                        }}
                      >
                        <Trans>Verify DNS</Trans>
                      </Button>
                    )}
                  </div>
                </FieldRow>
              )}
              <FieldRow label={t`Automatic certificates`} inline>
                <Switch
                  checked={domain.tls === 1}
                  onCheckedChange={handleToggleTls}
                  loading={updateDomain.isPending}
                />
              </FieldRow>
              {openable && (
                <FieldRow label={t`Handles`}>
                  <Button
                    size='sm'
                    variant='outline'
                    loading={updateDomain.isPending}
                    icon={<Users className='me-2 h-4 w-4' />}
                    onClick={handleOpen}
                  >
                    <Trans>Open to everyone</Trans>
                  </Button>
                </FieldRow>
              )}
            </div>
          )}

          {/* Routes */}
          <div>
            <div className='mb-3 flex items-center justify-between'>
              <div className='flex items-center gap-2 text-sm font-medium'>
                <Route className='h-4 w-4' />
                <Trans>Routes</Trans>
              </div>
              <AddRouteDialog
                domain={domain.domain}
                onSuccess={() => refetch()}
                delegations={data?.delegations}
                admin={data?.admin ?? false}
              />
            </div>
            {error ? (
              <GeneralError
                error={error}
                minimal
                mode='inline'
                reset={refetch}
              />
            ) : isLoading ? (
              <Skeleton className='h-20 w-full' />
            ) : data?.routes && data.routes.length > 0 ? (
              <Table bordered={false}>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <Trans>Path</Trans>
                    </TableHead>
                    <TableHead>
                      <Trans>Method</Trans>
                    </TableHead>
                    <TableHead>
                      <Trans>Target</Trans>
                    </TableHead>
                    <TableHead>
                      <Trans>Priority</Trans>
                    </TableHead>
                    <TableHead>
                      <Trans>Status</Trans>
                    </TableHead>
                    <TableHead className='w-[50px]' />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.routes.map((route) => (
                    <RouteRow
                      key={`${route.domain}:${route.path}`}
                      route={route}
                      onDelete={() => handleDeleteRoute(route.path)}
                      onUpdate={() => refetch()}
                      isDeleting={deletingRoute === route.path}
                      admin={admin}
                    />
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className='text-muted-foreground py-4 text-center text-sm'>
                <Trans>No routes configured</Trans>
              </p>
            )}
          </div>

          {/* Admin-only: Delegations */}
          {isAdmin && (
            <div>
              <div className='mb-3 flex items-center justify-between'>
                <div className='flex items-center gap-2 text-sm font-medium'>
                  <Users className='h-4 w-4' />
                  <Trans>Delegations</Trans>
                </div>
                <AddDelegationDialog
                  domain={domain.domain}
                  onSuccess={() => refetch()}
                />
              </div>
              {error ? (
                <GeneralError
                  error={error}
                  minimal
                  mode='inline'
                  reset={refetch}
                />
              ) : isLoading ? (
                <Skeleton className='h-20 w-full' />
              ) : data?.delegations && data.delegations.length > 0 ? (
                <Table bordered={false}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <Trans>Path</Trans>
                      </TableHead>
                      <TableHead>
                        <Trans>User</Trans>
                      </TableHead>
                      <TableHead className='w-[50px]' />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.delegations.map((d) => (
                      <DelegationRow
                        key={`${d.domain}:${d.path}:${d.owner}`}
                        delegation={d}
                        onDelete={() => handleDeleteDelegation(d)}
                        isDeleting={
                          deletingDelegation ===
                          `${d.domain}:${d.path}:${d.owner}`
                        }
                      />
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className='text-muted-foreground py-4 text-center text-sm'>
                  <Trans>No delegations configured</Trans>
                </p>
              )}
            </div>
          )}

          {/* Admin-only: Delete domain */}
          {isAdmin && onDelete && (
            <>
              <FieldRow label={t`Delete domain`} className='border-t pt-4'>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => setShowDeleteDialog(true)}
                  loading={isDeleting}
                  icon={<Trash2 className='me-2 size-4' />}
                >
                  <Trans>Delete</Trans>
                </Button>
              </FieldRow>
              <ConfirmDialog
                open={showDeleteDialog}
                onOpenChange={setShowDeleteDialog}
                title={t`Delete domain?`}
                desc={t`This will permanently delete "${domain.domain}" and all its routes. This action cannot be undone.`}
                confirmText={t`Delete domain`}
                icon={<Trash2 className='size-4' />}
                destructive
                handleConfirm={() => {
                  onDelete()
                  setShowDeleteDialog(false)
                }}
                isLoading={isDeleting}
              />
            </>
          )}
        </CardContent>
      )}
      <ConfirmDialog
        open={showTlsDialog}
        onOpenChange={setShowTlsDialog}
        title={t`Turn off automatic certificates?`}
        desc={t`No certificate has been installed for "${domain.domain}", so it will stop serving over HTTPS until you install one.`}
        confirmText={t`Turn off`}
        icon={<ShieldOff className='size-4' />}
        destructive
        handleConfirm={() => {
          setTls(false)
          setShowTlsDialog(false)
        }}
        isLoading={updateDomain.isPending}
      />
      {stepUp.dialog}
    </Card>
  )
}

export function Domains() {
  const { t } = useLingui()
  usePageTitle(t`Domains`)
  const { data, isLoading, error, refetch } = useDomainsData()
  const { formatNumber } = useFormat()
  const deleteDomain = useDeleteDomain()
  const stepUp = useStepUp()
  const [deletingDomain, setDeletingDomain] = useState<string | null>(null)

  // The hostname stops serving every route on it, so deleting it takes a
  // step-up, whose proof the request spends.
  const handleDelete = (domain: string) =>
    stepUp.request((token) => {
      setDeletingDomain(domain)
      deleteDomain.mutate(
        { domain, token },
        {
          onSuccess: () => {
            toast.success(t`Domain deleted`)
            setDeletingDomain(null)
            refetch()
          },
          onError: (error: unknown) => {
            toast.error(getErrorMessage(error, t`Failed to delete domain`))
            setDeletingDomain(null)
          },
        }
      )
    })

  const isAdmin = data?.admin ?? false

  return (
    <>
      <PageHeader
        icon={<Globe className='size-4 md:size-5' />}
        title={
          <div className='flex items-center gap-2'>
            <Trans>Domains</Trans>
            {data?.count !== undefined && (
              <span className='text-muted-foreground font-normal'>
                ({formatNumber(data.count)})
              </span>
            )}
          </div>
        }
        actions={isAdmin && <AddDomainDialog onSuccess={() => refetch()} />}
      />

      <Main className='space-y-4'>
        {error ? (
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        ) : isLoading ? (
          <ListSkeleton variant='simple' height='h-20' count={2} />
        ) : data?.domains && data.domains.length > 0 ? (
          [...data.domains]
            .sort((a, b) => naturalCompare(a.domain, b.domain))
            .map((domain) => (
              <DomainDetails
                key={domain.domain}
                domain={domain}
                isAdmin={isAdmin}
                onDelete={() => handleDelete(domain.domain)}
                isDeleting={deletingDomain === domain.domain}
              />
            ))
        ) : (
          <EmptyState
            icon={Shield}
            title={
              isAdmin
                ? t`No domains configured`
                : t`You don't have access to any domains.`
            }
            className='p-4'
          />
        )}
      </Main>
      {stepUp.dialog}
    </>
  )
}
