// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useEffect, useState } from 'react'
import type { User, Session } from '@/types/users'
import { plural } from '@lingui/core/macro'
import { useLingui, Trans } from '@lingui/react/macro'
import {
  Badge,
  Button,
  ConfirmDialog,
  IconButton,
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortHeader,
  PageHeader,
  Main,
  usePageTitle,
  getErrorMessage,
  toast,
  ListSkeleton,
  EmptyState,
  GeneralError,
  useDebounce,
  useFormat,
} from '@mochi/web'
import {
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Key,
  LockOpen,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react'
import { useStepUp } from '@/lib/use-step-up'
import { useAccountData, useAgentName } from '@/hooks/use-account'
import {
  useSystemUsersData,
  useCreateUser,
  useUpdateUser,
  useDeleteUser,
  useSuspendUser,
  useActivateUser,
  useUnlockUser,
  useUserSessions,
  useRevokeUserSessions,
  systemUsersOpening,
} from '@/hooks/use-system-users'

function CreateUserDialog({ onSuccess }: { onSuccess: () => void }) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState('')
  const [role, setRole] = useState('user')
  const createUser = useCreateUser()
  const stepUp = useStepUp()

  const create = (token?: string) =>
    createUser.mutate(
      { username, role, token },
      {
        onSuccess: () => {
          toast.success(t`User created`)
          setOpen(false)
          setUsername('')
          setRole('user')
          onSuccess()
        },
        onError: (error) => {
          toast.error(getErrorMessage(error, t`Failed to create user`))
        },
      }
    )

  // Creating an administrator grants a privilege, so it takes the same
  // step-up as promoting one; an ordinary user does not.
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (role === 'administrator') stepUp.request(create)
    else create()
  }

  return (
    <>
      {stepUp.dialog}
      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogTrigger asChild>
          <Button variant='outline' size='sm'>
            <Plus className='me-2 h-4 w-4' />
            <Trans>Add user</Trans>
          </Button>
        </ResponsiveDialogTrigger>
        <ResponsiveDialogContent>
          <form onSubmit={handleSubmit}>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>
                <Trans>Create user</Trans>
              </ResponsiveDialogTitle>
            </ResponsiveDialogHeader>
            <div className='grid gap-4 py-4'>
              <div className='grid gap-2'>
                <Label htmlFor='username'>
                  <Trans>Email</Trans>
                </Label>
                <Input
                  id='username'
                  type='email'
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder='user@example.com'
                  required
                />
              </div>
              <div className='grid gap-2'>
                <Label htmlFor='role'>
                  <Trans>Role</Trans>
                </Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='administrator'>
                      <Trans>Administrator</Trans>
                    </SelectItem>
                    <SelectItem value='user'>
                      <Trans>User</Trans>
                    </SelectItem>
                  </SelectContent>
                </Select>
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
                loading={createUser.isPending}
                icon={<UserPlus className='size-4' />}
              >
                <Trans>Create user</Trans>
              </Button>
            </ResponsiveDialogFooter>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}

function EditUserDialog({
  user,
  open,
  onOpenChange,
  onSuccess,
}: {
  user: User
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}) {
  const { t } = useLingui()
  const [username, setUsername] = useState(user.username)
  const [role, setRole] = useState(user.role)
  const updateUser = useUpdateUser()
  const stepUp = useStepUp()

  // The dialog stays mounted with its row, so reseed on open or an abandoned
  // edit comes back next time. Opening is driven from the row's menu, so
  // onOpenChange never sees it.
  useEffect(() => {
    if (open) {
      setUsername(user.username)
      setRole(user.role)
    }
  }, [open, user.username, user.role])

  const hasChanges = username !== user.username || role !== user.role

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!hasChanges) {
      onOpenChange(false)
      return
    }
    stepUp.request((token) =>
      updateUser.mutate(
        { uid: user.uid, username, role, token },
        {
          onSuccess: () => {
            toast.success(t`User updated`)
            onOpenChange(false)
            onSuccess()
          },
          onError: (error) => {
            toast.error(getErrorMessage(error, t`Failed to update user`))
          },
        }
      )
    )
  }

  return (
    <>
      {stepUp.dialog}
      <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
        <ResponsiveDialogContent>
          <form onSubmit={handleSubmit}>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>
                <Trans>Edit user</Trans>
              </ResponsiveDialogTitle>
            </ResponsiveDialogHeader>
            <div className='grid gap-4 py-4'>
              <div className='grid gap-2'>
                <Label htmlFor='edit-username'>
                  <Trans>Email</Trans>
                </Label>
                <Input
                  id='edit-username'
                  type='email'
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div className='grid gap-2'>
                <Label htmlFor='edit-role'>
                  <Trans>Role</Trans>
                </Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='administrator'>
                      <Trans>Administrator</Trans>
                    </SelectItem>
                    <SelectItem value='user'>
                      <Trans>User</Trans>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <ResponsiveDialogFooter>
              <Button
                type='button'
                variant='outline'
                onClick={() => onOpenChange(false)}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type='submit'
                loading={updateUser.isPending}
                disabled={!hasChanges}
                icon={<Check className='size-4' />}
              >
                <Trans>Save changes</Trans>
              </Button>
            </ResponsiveDialogFooter>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}

function SessionsDialog({
  user,
  open,
  onOpenChange,
}: {
  user: User
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useLingui()
  const { formatTimestamp } = useFormat()
  const agentName = useAgentName()
  const { data, isLoading, error, refetch } = useUserSessions(user.uid, open)
  const revokeSession = useRevokeUserSessions()
  const [revokeAllOpen, setRevokeAllOpen] = useState(false)

  const handleRevoke = (session?: string) => {
    revokeSession.mutate(
      { uid: user.uid, session },
      {
        onSuccess: (result) => {
          toast.success(
            session
              ? t`Session revoked`
              : plural(result.revoked, {
                  one: 'Revoked # session',
                  other: 'Revoked # sessions',
                })
          )
          setRevokeAllOpen(false)
          refetch()
        },
        onError: (error) => {
          toast.error(getErrorMessage(error, t`Failed to revoke session`))
        },
      }
    )
  }

  const formatSession = (session: Session) => agentName(session.agent)

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className='max-w-2xl'>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            <Trans>Sessions for {user.username}</Trans>
          </ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <div className='py-4'>
          {isLoading ? (
            <ListSkeleton count={2} height='h-12' variant='simple' />
          ) : error && !data ? (
            // A failed load is not a user without sessions.
            <GeneralError
              error={error}
              minimal
              mode='inline'
              reset={() => void refetch()}
            />
          ) : data?.sessions && data.sessions.length > 0 ? (
            <Table stickyFirstColumn>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <Trans>Device</Trans>
                  </TableHead>
                  <TableHead>
                    <Trans>IP address</Trans>
                  </TableHead>
                  <TableHead>
                    <Trans>Last accessed</Trans>
                  </TableHead>
                  <TableHead className='w-[80px]' />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.sessions.map((session: Session) => (
                  <TableRow key={session.id}>
                    <TableCell>{formatSession(session)}</TableCell>
                    <TableCell className='font-mono text-sm'>
                      {session.address || t`Unknown`}
                    </TableCell>
                    <TableCell>{formatTimestamp(session.accessed)}</TableCell>
                    <TableCell>
                      <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => handleRevoke(session.id)}
                        disabled={revokeSession.isPending}
                        loading={
                          revokeSession.isPending &&
                          revokeSession.variables?.session === session.id
                        }
                      >
                        <Trans>Revoke</Trans>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState
              icon={Key}
              title={t`No active sessions`}
            />
          )}
        </div>
        <ResponsiveDialogFooter>
          <Button variant='outline' onClick={() => onOpenChange(false)}>
            <Trans>Close</Trans>
          </Button>
          {data?.sessions && data.sessions.length > 0 && (
            <Button
              variant='outline'
              onClick={() => setRevokeAllOpen(true)}
              disabled={revokeSession.isPending}
              loading={
                revokeSession.isPending && !revokeSession.variables?.session
              }
            >
              <Trans>Revoke all sessions</Trans>
            </Button>
          )}
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>

      <ConfirmDialog
        open={revokeAllOpen}
        onOpenChange={setRevokeAllOpen}
        title={t`Revoke all sessions?`}
        desc={t`"${user.username}" will be signed out on every device and will have to sign in again.`}
        confirmText={t`Revoke all`}
        icon={<LogOut className='size-4' />}
        destructive
        handleConfirm={() => handleRevoke()}
        isLoading={revokeSession.isPending}
      />
    </ResponsiveDialog>
  )
}

function UserRow({
  user,
  onUpdate,
  isSelf,
  unlockable,
}: {
  user: User
  onUpdate: () => void
  isSelf: boolean
  unlockable: boolean
}) {
  const { t } = useLingui()
  const { formatTimestamp } = useFormat()
  const [editOpen, setEditOpen] = useState(false)
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [suspendOpen, setSuspendOpen] = useState(false)
  const deleteUser = useDeleteUser()
  const suspendUser = useSuspendUser()
  const activateUser = useActivateUser()
  const unlockUser = useUnlockUser()
  const stepUp = useStepUp()

  const isAdmin = user.role === 'administrator'
  const isSuspended = user.status === 'suspended'

  const handleDelete = () => {
    stepUp.request((token) =>
      deleteUser.mutate(
        { uid: user.uid, token },
        {
          onSuccess: () => {
            toast.success(t`User deleted`)
            setDeleteOpen(false)
            onUpdate()
          },
          onError: (error) => {
            toast.error(getErrorMessage(error, t`Failed to delete user`))
          },
        }
      )
    )
  }

  const handleUnlock = () => {
    stepUp.request((token) =>
      unlockUser.mutate(
        { uid: user.uid, token },
        {
          onSuccess: () => toast.success(t`Sign-in unlocked`),
          onError: (error) => {
            toast.error(getErrorMessage(error, t`Failed to unlock sign-in`))
          },
        }
      )
    )
  }

  const handleToggleStatus = () => {
    const action = isSuspended ? activateUser : suspendUser
    stepUp.request((token) =>
      action.mutate(
        { uid: user.uid, token },
        {
          onSuccess: () => {
            toast.success(
              isSuspended ? t`Suspension removed` : t`User suspended`
            )
            setSuspendOpen(false)
            onUpdate()
          },
          onError: (error) => {
            toast.error(getErrorMessage(error, t`Failed to update user status`))
          },
        }
      )
    )
  }

  return (
    <TableRow className={isSuspended ? 'opacity-60' : ''}>
      {stepUp.dialog}
      <TableCell>
        <span className='font-medium'>{user.username}</span>
      </TableCell>
      <TableCell>
        <div className='flex items-center gap-2'>
          <Badge variant={isAdmin ? 'default' : 'secondary'}>
            {isAdmin ? <Trans>Administrator</Trans> : <Trans>User</Trans>}
          </Badge>
          {isSuspended && (
            <Badge variant='destructive'>
              <Trans>Suspended</Trans>
            </Badge>
          )}
        </div>
      </TableCell>
      <TableCell className='text-muted-foreground text-sm'>
        {user.last ? (
          formatTimestamp(user.last)
        ) : (
          <span className='italic'>
            <Trans>Never</Trans>
          </span>
        )}
      </TableCell>
      <TableCell className='w-[50px]'>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton variant='ghost' label={t`Open user actions`}>
              <MoreHorizontal className='h-4 w-4' />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <DropdownMenuItem onSelect={() => setEditOpen(true)}>
              <Pencil className='me-2 h-4 w-4' />
              <Trans>Edit user</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSessionsOpen(true)}>
              <Key className='me-2 h-4 w-4' />
              <Trans>Manage sessions</Trans>
            </DropdownMenuItem>
            {unlockable && (
              <DropdownMenuItem onClick={handleUnlock}>
                <LockOpen className='me-2 h-4 w-4' />
                <Trans>Unlock sign-in</Trans>
              </DropdownMenuItem>
            )}
            {!isSelf && (
              <DropdownMenuItem
                onClick={
                  isSuspended ? handleToggleStatus : () => setSuspendOpen(true)
                }
              >
                {isSuspended ? (
                  <>
                    <UserCheck className='me-2 h-4 w-4' />
                    <Trans>Remove suspension</Trans>
                  </>
                ) : (
                  <>
                    <Ban className='me-2 h-4 w-4' />
                    <Trans>Suspend user</Trans>
                  </>
                )}
              </DropdownMenuItem>
            )}
            {!isSelf && (
              <DropdownMenuItem onClick={() => setDeleteOpen(true)}>
                <Trash2 className='me-2 h-4 w-4' />
                <Trans>Delete user</Trans>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <EditUserDialog
          user={user}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSuccess={onUpdate}
        />
        <SessionsDialog
          user={user}
          open={sessionsOpen}
          onOpenChange={setSessionsOpen}
        />

        <ConfirmDialog
          open={suspendOpen}
          onOpenChange={setSuspendOpen}
          title={t`Suspend user?`}
          desc={t`"${user.username}" will be signed out and unable to sign in again until the suspension is removed.`}
          confirmText={t`Suspend`}
          icon={<Ban className='size-4' />}
          destructive
          handleConfirm={handleToggleStatus}
          isLoading={suspendUser.isPending}
        />

        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={t`Delete user?`}
          desc={t`This will permanently delete the user "${user.username}". This action cannot be undone.`}
          confirmText={t`Delete`}
          icon={<Trash2 className='size-4' />}
          destructive
          handleConfirm={handleDelete}
          isLoading={deleteUser.isPending}
        />
      </TableCell>
    </TableRow>
  )
}

type SortColumn = 'username' | 'status' | 'last'
type SortOrder = 'asc' | 'desc'

function SortableHeader({
  column,
  label,
  currentSort,
  currentOrder,
  onSort,
}: {
  column: SortColumn
  label: string
  currentSort: SortColumn
  currentOrder: SortOrder
  onSort: (column: SortColumn) => void
}) {
  return (
    <TableSortHeader
      active={currentSort === column}
      direction={currentOrder}
      onToggle={() => onSort(column)}
    >
      {label}
    </TableSortHeader>
  )
}

export function SystemUsers() {
  const { t } = useLingui()
  const { formatNumber } = useFormat()
  usePageTitle(t`Users`)
  // The page the route's loader asked for, so the first one shows its answer.
  const [search, setSearch] = useState<string>(systemUsersOpening.search)
  const [limit, setLimit] = useState<number>(systemUsersOpening.limit)
  const [offset, setOffset] = useState<number>(systemUsersOpening.offset)
  const [sort, setSort] = useState<SortColumn>(systemUsersOpening.sort)
  const [order, setOrder] = useState<SortOrder>(systemUsersOpening.order)

  const debouncedSearch = useDebounce(search, 300)
  const { data: accountData } = useAccountData()
  const currentUsername = accountData?.identity?.username

  // Reset to the first page during render, not in an effect: an effect runs
  // after the render that already requested the old page of the new query.
  const query = JSON.stringify([debouncedSearch, sort, order])
  const [previous, setPrevious] = useState(query)
  if (query !== previous) {
    setPrevious(query)
    setOffset(0)
  }

  const { data, isLoading, ErrorComponent, refetch } = useSystemUsersData(
    limit,
    offset,
    debouncedSearch,
    sort,
    order
  )

  // Deleting the last row of a page leaves offset past the end, and the empty
  // state replaces the pagination controls - so there would be no Previous to
  // click. Step back to the last page that still has rows, during render for
  // the same reason the query reset above is.
  if (data && offset > 0 && offset >= data.count) {
    setOffset(
      Math.max(0, Math.floor(Math.max(0, data.count - 1) / limit) * limit)
    )
  }

  // The page's place in the list, for the pagination line.
  const first = formatNumber(offset + 1)
  const last = formatNumber(Math.min(offset + limit, data?.count ?? 0))
  const total = formatNumber(data?.count ?? 0)

  const handleSort = (column: SortColumn) => {
    if (sort === column) {
      setOrder(order === 'asc' ? 'desc' : 'asc')
    } else {
      setSort(column)
      setOrder('asc')
    }
  }

  const users = data?.users ?? []

  if (ErrorComponent) {
    return (
      <>
        <PageHeader
          title={t`Users`}
          icon={<Users className='size-4 md:size-5' />}
        />
        <Main>{ErrorComponent}</Main>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={
          <div className='flex items-center gap-2'>
            <Trans>Users</Trans>
            {data?.count !== undefined && (
              <span className='text-muted-foreground font-normal'>
                ({formatNumber(data.count)})
              </span>
            )}
          </div>
        }
        actions={
          <div className='flex w-full items-center gap-2 md:w-auto md:gap-4'>
            <div className='relative min-w-0 flex-1 md:flex-none'>
              <Search className='text-muted-foreground absolute start-2.5 top-2.5 h-4 w-4' />
              <Input
                placeholder={t`Search users`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className='w-full ps-8 md:w-64'
              />
            </div>
            <CreateUserDialog onSuccess={() => refetch()} />
          </div>
        }
      />

      <Main>
        {isLoading ? (
          <ListSkeleton count={3} height='h-12' variant='simple' />
        ) : users.length > 0 ? (
          <>
            <Table stickyFirstColumn>
              <TableHeader>
                <TableRow>
                  <SortableHeader
                    column='username'
                    label={t`User`}
                    currentSort={sort}
                    currentOrder={order}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    column='status'
                    label={t`Status`}
                    currentSort={sort}
                    currentOrder={order}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    column='last'
                    label={t`Last login`}
                    currentSort={sort}
                    currentOrder={order}
                    onSort={handleSort}
                  />
                  <TableHead className='w-[50px]' />
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <UserRow
                    key={user.uid}
                    user={user}
                    onUpdate={() => refetch()}
                    isSelf={user.username === currentUsername}
                    unlockable={data?.unlock ?? false}
                  />
                ))}
              </TableBody>
            </Table>

            {/* Pagination */}
            {data && data.count > limit && (
              <div className='mt-4 flex items-center justify-between py-4'>
                <div className='text-muted-foreground flex items-center gap-2 text-sm'>
                  <span>
                    {plural(data.count, {
                      one: `Showing ${first}–${last} of ${total} user`,
                      other: `Showing ${first}–${last} of ${total} users`,
                    })}
                  </span>
                  <Select
                    value={String(limit)}
                    onValueChange={(v) => {
                      setLimit(Number(v))
                      setOffset(0)
                    }}
                  >
                    <SelectTrigger className='h-8 w-20'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='10'>10</SelectItem>
                      <SelectItem value='25'>25</SelectItem>
                      <SelectItem value='50'>50</SelectItem>
                      <SelectItem value='100'>100</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className='flex items-center gap-2'>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => setOffset(Math.max(0, offset - limit))}
                    disabled={offset === 0}
                  >
                    <ChevronLeft className='me-1 h-4 w-4 rtl:rotate-180' />
                    <Trans>Previous</Trans>
                  </Button>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => setOffset(offset + limit)}
                    disabled={offset + limit >= data.count}
                  >
                    <Trans>Next</Trans>
                    <ChevronRight className='ms-1 h-4 w-4 rtl:rotate-180' />
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            icon={Users}
            title={
              debouncedSearch
                ? t`No users match your search`
                : t`No users found`
            }
            className='p-4'
          />
        )}
      </Main>
    </>
  )
}
