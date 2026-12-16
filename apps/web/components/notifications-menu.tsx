'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Check } from 'lucide-react'
import { apiRequest } from '@/lib/api-client'

type Notification = { id: string; title: string; body: string; readAt: string | null; createdAt: string }

export default function NotificationsMenu({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['workspace', workspaceId, 'notifications'], queryFn: () => apiRequest<Notification[]>(`/workspaces/${workspaceId}/notifications`), enabled: open })
  const markRead = useMutation({
    mutationFn: (id: string) => apiRequest(`/workspaces/${workspaceId}/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'notifications'] }),
  })
  const unread = query.data?.filter((item) => !item.readAt).length ?? 0

  return <div className="relative">
    <button className="icon-btn notification-btn" title="Notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} aria-controls="notifications-panel" onClick={() => setOpen((value) => !value)}><Bell size={17} />{unread > 0 && <i aria-hidden="true" />}</button>
    {open && <section id="notifications-panel" className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-background p-4 shadow-lg" aria-label="Notifications">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Notifications</h2><button className="text-sm underline" onClick={() => setOpen(false)}>Close</button></div>
      {query.isPending ? <p aria-live="polite">Loading notifications…</p> : query.isError ? <div role="alert"><p>Notifications could not be loaded.</p><button className="text-sm underline" onClick={() => query.refetch()}>Retry</button></div> : query.data?.length ? <ul className="flex max-h-80 flex-col gap-3 overflow-y-auto">{query.data.map((item) => <li className="flex items-start justify-between gap-3 border-b border-border pb-3" key={item.id}><div><strong className="block text-sm">{item.title}</strong><p className="text-sm leading-relaxed">{item.body}</p><time className="text-xs text-muted-foreground" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></div>{!item.readAt && <button className="icon-btn" aria-label={`Mark ${item.title} as read`} onClick={() => markRead.mutate(item.id)}><Check size={16} /></button>}</li>)}</ul> : <p className="text-sm text-muted-foreground">You&apos;re all caught up.</p>}
    </section>}
  </div>
}
