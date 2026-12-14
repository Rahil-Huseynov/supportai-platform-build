'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, ApiError } from '@/lib/api-client'
import { io } from 'socket.io-client'

type Props = { page: string; workspaceId: string }
type Dashboard = { metrics: Record<string, number>; recent: Array<{ id: string; subject: string | null; status: string; channel: string; updatedAt: string; contact: { name: string | null; email: string | null } | null; messages: Array<{ content: string }> }> }
type Agent = { id: string; name: string; description: string; status: string; configuration?: { instructions: string } | null; _count?: { conversations: number; sources: number } }
type Source = { id: string; name: string; type: string; status: string; createdAt: string; _count?: { documents: number } }
type Conversation = { id: string; subject: string | null; status: string; channel: string; updatedAt: string; contact: { name: string | null; email: string | null } | null; messages: Array<{ id: string; content: string; senderType: string; createdAt: string }> }
type Contact = { id: string; name: string | null; email: string | null; createdAt: string; _count: { conversations: number } }
type Handoff = { id: string; status: string; reason: string | null; conversation: { id: string; subject: string | null; contact: { name: string | null; email: string | null } | null; messages: Array<{ content: string }> } }
type Integration = { id: string; provider: string; name: string; enabled: boolean }
type WorkspaceSettings = { name: string; slug: string; subscription: { plan: string; status: string } | null; members: Array<{ role: string; user: { id: string; name: string; email: string } }> }

const labels: Record<string, string> = { dashboard: 'Dashboard', agents: 'AI Agents', knowledge: 'Knowledge Base', conversations: 'Conversations', contacts: 'Contacts', handoffs: 'Human handoffs', analytics: 'Analytics', integrations: 'Integrations', settings: 'Settings' }
function useWorkspaceQuery<T>(section: string, page: string, workspaceId: string) {
  const conversationId = section === 'conversations' ? page.split('/')[1] : undefined
  const resource = section === 'dashboard' || section === 'analytics' ? 'dashboard' : section === 'agents' ? 'agents' : section === 'knowledge' ? 'sources' : section === 'conversations' || section === 'handoffs' ? section : section === 'contacts' ? 'contacts' : section
  const endpoint = conversationId ? `conversations/${conversationId}` : resource
  return useQuery<T>({ queryKey: ['workspace', workspaceId, endpoint], queryFn: () => apiRequest<T>(`/workspaces/${workspaceId}/${endpoint}`), enabled: Boolean(workspaceId), retry: 1 })
}

export default function WorkspacePages({ page, workspaceId }: Props) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [details, setDetails] = useState('')
  const [feedback, setFeedback] = useState('')
  const [reply, setReply] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const section = page.split('/')[0]
  const title = labels[section] ?? labels.dashboard
  const isDashboard = section === 'dashboard' || section === 'analytics'
  const query = useWorkspaceQuery<Dashboard | Agent[] | Source[] | Conversation[] | Handoff[] | Contact[] | Integration[] | WorkspaceSettings>(section, page, workspaceId)
  useEffect(() => {
    if (!workspaceId) return
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ? new URL(process.env.NEXT_PUBLIC_API_URL, window.location.origin).origin : 'http://localhost:4000'
    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL || apiUrl, { withCredentials: true, transports: ['websocket'] })
    const refreshWorkspace = () => { void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }) }
    socket.on('connect', () => socket.emit('workspace:join', { workspaceId }))
    socket.on('workspace:changed', refreshWorkspace)
    socket.on('conversation:message', refreshWorkspace)
    return () => { socket.removeAllListeners(); socket.disconnect() }
  }, [workspaceId, queryClient])

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!uploadFile) throw new Error('Select a PDF, DOCX, or TXT file first.')
      const body = new FormData()
      body.append('file', uploadFile)
      return apiRequest(`/workspaces/${workspaceId}/documents/upload`, { method: 'POST', body })
    },
    onSuccess: async () => { setUploadFile(null); setFeedback('Upload accepted. Processing is queued.'); await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'sources'] }) },
    onError: (error) => setFeedback(error instanceof ApiError ? error.message : 'Upload could not be completed.'),
  })

  const mutation = useMutation({
    mutationFn: async () => {
      if (section === 'agents') return apiRequest(`/workspaces/${workspaceId}/agents`, { method: 'POST', body: JSON.stringify({ name, description: details, status: 'ACTIVE' }) })
      if (section === 'knowledge') return apiRequest(`/workspaces/${workspaceId}/sources`, { method: 'POST', body: JSON.stringify({ name, type: 'URL', sourceUrl: details }) })
      if (section === 'conversations') return apiRequest(`/workspaces/${workspaceId}/conversations`, { method: 'POST', body: JSON.stringify({ subject: name, channel: 'WEB' }) })
      if (section === 'contacts') return apiRequest(`/workspaces/${workspaceId}/contacts`, { method: 'POST', body: JSON.stringify({ name }) })
      if (section === 'integrations') return apiRequest(`/workspaces/${workspaceId}/integrations`, { method: 'POST', body: JSON.stringify({ provider: 'CUSTOM', name, enabled: false }) })
      throw new Error('This operation is not available yet.')
    },
    onSuccess: async () => { setName(''); setDetails(''); setFeedback('Saved.'); await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }) },
    onError: (error) => setFeedback(error instanceof ApiError ? error.message : 'The request could not be completed.'),
  })
  const resourceMutation = useMutation({
    mutationFn: ({ resource, id, method, body }: { resource: string; id: string; method: 'PATCH' | 'DELETE'; body?: unknown }) => apiRequest(`/workspaces/${workspaceId}/${resource}/${id}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    onSuccess: async () => { setFeedback('Changes saved.'); await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }) },
    onError: (error) => setFeedback(error instanceof ApiError ? error.message : 'The change could not be saved.'),
  })
  const removeResource = (resource: string, id: string, label: string) => {
    if (window.confirm(`Delete this ${label}? This cannot be undone.`)) resourceMutation.mutate({ resource, id, method: 'DELETE' })
  }
  const updateResource = (resource: string, id: string, field: string, value: string | boolean) => {
    resourceMutation.mutate({ resource, id, method: 'PATCH', body: { [field]: value } })
  }
  const conversationId = section === 'conversations' ? page.split('/')[1] : undefined
  const aiReplyMutation = useMutation({
    mutationFn: () => {
      if (!conversationId || !reply.trim()) throw new Error('Write a customer message first.')
      return apiRequest(`/workspaces/${workspaceId}/conversations/${conversationId}/ai-reply`, { method: 'POST', body: JSON.stringify({ content: reply.trim() }) })
    },
    onSuccess: async () => { setReply(''); setFeedback('AI response saved.'); await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }) },
    onError: (error) => setFeedback(error instanceof ApiError ? error.message : 'AI response could not be generated.'),
  })

  const resolveHandoffMutation = useMutation({
    mutationFn: (handoffId: string) => apiRequest(`/workspaces/${workspaceId}/handoffs/${handoffId}/resolve`, { method: 'POST' }),
    onSuccess: async () => { setFeedback('Handoff resolved.'); await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }) },
    onError: (error) => setFeedback(error instanceof ApiError ? error.message : 'Handoff could not be resolved.'),
  })

  if (query.isPending) return <section className="panel p-6" aria-live="polite"><p className="eyebrow">Loading workspace data</p><h2>{title}</h2><p>Connecting to the SupportAI API…</p></section>
  if (query.isError) return <section className="panel p-6" role="alert"><p className="eyebrow">Could not load data</p><h2>{title}</h2><p>{query.error instanceof Error ? query.error.message : 'The API request failed.'}</p><button className="btn btn-secondary" onClick={() => query.refetch()}>Retry</button></section>

  const empty = (message: string) => <div className="panel p-6"><h2>Nothing here yet</h2><p>{message}</p></div>
  const actionForm = (placeholder: string, detailPlaceholder?: string) => <form className="panel p-4 mb-4 flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); mutation.mutate() }}><label className="sr-only" htmlFor="new-name">Name</label><input id="new-name" className="field-input" value={name} onChange={(event) => setName(event.target.value)} placeholder={placeholder} required maxLength={255} />{detailPlaceholder && <><label className="sr-only" htmlFor="new-detail">Details</label><input id="new-detail" className="field-input" value={details} onChange={(event) => setDetails(event.target.value)} placeholder={detailPlaceholder} maxLength={2048} required /></>}<button className="btn btn-primary" type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Create'}</button>{feedback && <p role="status">{feedback}</p>}</form>

  if (isDashboard) {
    const data = query.data as Dashboard
    const metricEntries = Object.entries(data?.metrics ?? {})
    return <><header className="page-title-row"><div><div className="eyebrow">LIVE WORKSPACE DATA</div><h1>{title}</h1><p>Current records from your SupportAI workspace.</p></div></header><div className="metrics-grid">{metricEntries.map(([key, value]) => <article className="metric-card" key={key}><div className="metric-top">{key.replace(/[A-Z]/g, (letter) => ` ${letter}`).replace(/^./, (first) => first.toUpperCase())}</div><div className="metric-value">{value}</div></article>)}</div><section className="panel table-panel"><div className="panel-head"><div><h2>Recent conversations</h2><p>Most recently updated</p></div></div>{data?.recent.length ? <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Subject</th><th>Channel</th><th>Status</th></tr></thead><tbody>{data.recent.map((row) => <tr key={row.id}><td>{row.contact?.name ?? row.contact?.email ?? 'Visitor'}</td><td>{row.subject ?? row.messages[0]?.content ?? 'New conversation'}</td><td>{row.channel}</td><td>{row.status}</td></tr>)}</tbody></table></div> : empty('New conversations will appear here after they are created.')}</section></>
  }

  if (section === 'agents') {
    const agents = query.data as Agent[]
    return <><header className="page-title-row"><div><h1>AI Agents</h1><p>Create and manage workspace agents.</p></div></header>{actionForm('Agent name', 'Description (optional)')}{agents.length ? <div className="agents-grid">{agents.map((agent) => <article className="agent-card" key={agent.id}><div className="agent-title-line"><h2>{agent.name}</h2><span className="badge">{agent.status}</span></div><p>{agent.description || 'No description added.'}</p><div className="agent-facts"><span>{agent._count?.sources ?? 0} sources</span><span>{agent._count?.conversations ?? 0} conversations</span></div><div className="flex gap-2"><button className="btn btn-secondary" onClick={() => updateResource('agents', agent.id, 'status', agent.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')} disabled={resourceMutation.isPending}>Toggle status</button><button className="btn btn-secondary" onClick={() => { const instructions = window.prompt('Agent instructions', agent.configuration?.instructions ?? ''); if (instructions !== null) resourceMutation.mutate({ resource: 'agents', id: agent.id, method: 'PATCH', body: { instructions } }) }} disabled={resourceMutation.isPending}>Edit instructions</button><button className="btn btn-secondary" onClick={() => removeResource('agents', agent.id, 'agent')} disabled={resourceMutation.isPending}>Delete</button></div></article>)}</div> : empty('Create an agent to start configuring support behavior.')}</>
  }
  if (section === 'knowledge') {
    const sources = query.data as Source[]
    return <><header className="page-title-row"><div><h1>Knowledge Base</h1><p>Sources stored in your workspace.</p></div></header>{actionForm('Source name', 'HTTPS URL')}{feedback && <p role="status">{feedback}</p>}<form className="panel p-4 mb-4 flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); uploadMutation.mutate() }}><label className="field-label" htmlFor="document-upload">Upload PDF, DOCX, or TXT<input id="document-upload" type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)} /></label><button className="btn btn-secondary" type="submit" disabled={!uploadFile || uploadMutation.isPending}>{uploadMutation.isPending ? 'Uploading…' : 'Upload document'}</button>{feedback && <p role="status">{feedback}</p>}</form>{sources.length ? <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Documents</th><th>Actions</th></tr></thead><tbody>{sources.map((source) => <tr key={source.id}><td>{source.name}</td><td>{source.type}</td><td>{source.status}</td><td>{source._count?.documents ?? 0}</td><td><button className="btn btn-secondary" onClick={() => { const nextName = window.prompt('Source name', source.name); if (nextName !== null) resourceMutation.mutate({ resource: 'sources', id: source.id, method: 'PATCH', body: { name: nextName } }) }} disabled={resourceMutation.isPending}>Edit</button> <button className="btn btn-secondary" onClick={() => removeResource('sources', source.id, 'source')} disabled={resourceMutation.isPending}>Delete</button></td></tr>)}</tbody></table></div></div> : empty('Add a knowledge source to begin. File processing is not enabled yet.')}</>
  }
  if (section === 'conversations' && conversationId) {
    const thread = query.data as unknown as Conversation
    return <><Link className="text-link" href="/conversations">Back to conversations</Link><header className="page-title-row"><div><h1>{thread.subject ?? 'Conversation'}</h1><p>{thread.contact?.name ?? thread.contact?.email ?? 'Visitor'} · {thread.channel} · {thread.status}</p></div></header><section className="panel p-6"><div className="thread-messages">{thread.messages.map((message) => <article className={`message-row ${message.senderType === 'CUSTOMER' ? 'from-user' : ''}`} key={message.id}><div className="message-bubble"><p>{message.content}</p><small>{message.senderType} · {new Date(message.createdAt).toLocaleString()}</small>{message.senderType === 'AGENT' && <div className="flex gap-2"><button className="btn btn-secondary" onClick={() => { const content = window.prompt('Edit agent message', message.content); if (content !== null) resourceMutation.mutate({ resource: `conversations/${conversationId}/messages`, id: message.id, method: 'PATCH', body: { content } }) }}>Edit</button><button className="btn btn-secondary" onClick={() => removeResource(`conversations/${conversationId}/messages`, message.id, 'message')}>Delete</button></div>}</div></article>)}</div><form className="composer" onSubmit={(event) => { event.preventDefault(); aiReplyMutation.mutate() }}><label className="sr-only" htmlFor="customer-message">Customer message for AI</label><textarea id="customer-message" className="field-input" value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Enter a customer message to get a grounded AI response…" maxLength={8000} required rows={3} /><button className="btn btn-primary" type="submit" disabled={aiReplyMutation.isPending}>{aiReplyMutation.isPending ? 'Generating…' : 'Send to AI agent'}</button></form>{feedback && <p role="status">{feedback}</p>}</section></>
  }

  if (section === 'handoffs') {
    const handoffs = query.data as unknown as Handoff[]
    return <><header className="page-title-row"><div><h1>Human handoffs</h1><p>Escalations awaiting a human response.</p></div></header>{handoffs.length ? <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Customer</th><th>Conversation</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead><tbody>{handoffs.map((handoff) => <tr key={handoff.id}><td>{handoff.conversation.contact?.name ?? handoff.conversation.contact?.email ?? 'Visitor'}</td><td><Link href={`/conversations/${handoff.conversation.id}`}>{handoff.conversation.subject ?? handoff.conversation.messages[0]?.content ?? 'Conversation'}</Link></td><td>{handoff.reason ?? 'Human help requested'}</td><td>{handoff.status}</td><td>{handoff.status !== 'RESOLVED' && <button className="btn btn-secondary" onClick={() => resolveHandoffMutation.mutate(handoff.id)} disabled={resolveHandoffMutation.isPending}>Resolve</button>} <button className="btn btn-secondary" onClick={() => removeResource('handoffs', handoff.id, 'handoff')} disabled={resourceMutation.isPending}>Delete</button></td></tr>)}</tbody></table></div></div> : empty('No human handoffs have been requested.')}{feedback && <p role="status">{feedback}</p>}</>
  }

  if (section === 'conversations') {
    const conversations = query.data as unknown as Conversation[]
    return <><header className="page-title-row"><div><h1>{title}</h1><p>Live conversations from the selected workspace.</p></div></header>{actionForm('Conversation subject')}{conversations.length ? <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Customer</th><th>Subject</th><th>Status</th><th>Channel</th><th>Last update</th><th>Actions</th></tr></thead><tbody>{conversations.map((item) => <tr key={item.id}><td>{item.contact?.name ?? item.contact?.email ?? 'Visitor'}</td><td><Link href={`/conversations/${item.id}`}>{item.subject ?? item.messages[0]?.content ?? 'Conversation'}</Link></td><td>{item.status}</td><td>{item.channel}</td><td>{new Date(item.updatedAt).toLocaleString()}</td><td><button className="btn btn-secondary" onClick={() => updateResource('conversations', item.id, 'status', item.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED')} disabled={resourceMutation.isPending}>Toggle status</button> <button className="btn btn-secondary" onClick={() => removeResource('conversations', item.id, 'conversation')} disabled={resourceMutation.isPending}>Delete</button></td></tr>)}</tbody></table></div></div> : empty('New conversations will appear here.')}</>
  }
  if (section === 'contacts') {
    const contacts = query.data as Contact[]
    return <><header className="page-title-row"><div><h1>Contacts</h1><p>Customer profiles belonging to this workspace.</p></div></header>{actionForm('Contact name')}{contacts.length ? <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Conversations</th><th>Joined</th><th>Actions</th></tr></thead><tbody>{contacts.map((contact) => <tr key={contact.id}><td>{contact.name ?? 'Unnamed contact'}</td><td>{contact.email ?? '—'}</td><td>{contact._count.conversations}</td><td>{new Date(contact.createdAt).toLocaleDateString()}</td><td><button className="btn btn-secondary" onClick={() => { const nextName = window.prompt('Contact name', contact.name ?? ''); if (nextName !== null) resourceMutation.mutate({ resource: 'contacts', id: contact.id, method: 'PATCH', body: { name: nextName } }) }} disabled={resourceMutation.isPending}>Edit</button> <button className="btn btn-secondary" onClick={() => removeResource('contacts', contact.id, 'contact')} disabled={resourceMutation.isPending}>Delete</button></td></tr>)}</tbody></table></div></div> : empty('Contacts are created when a customer starts a conversation.')}</>
  }
  if (section === 'integrations') {
    const integrations = query.data as Integration[]
    return <><header className="page-title-row"><div><h1>Integrations</h1><p>Configured integrations for this workspace.</p></div></header>{actionForm('Integration name')}{feedback && <p role="status">{feedback}</p>}{integrations.length ? <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Provider</th><th>Name</th><th>Status</th><th>Actions</th></tr></thead><tbody>{integrations.map((integration) => <tr key={integration.id}><td>{integration.provider}</td><td>{integration.name}</td><td>{integration.enabled ? 'Enabled' : 'Disabled'}</td><td><button className="btn btn-secondary" onClick={() => updateResource('integrations', integration.id, 'enabled', !integration.enabled)} disabled={resourceMutation.isPending}>Toggle</button> <button className="btn btn-secondary" onClick={() => removeResource('integrations', integration.id, 'integration')} disabled={resourceMutation.isPending}>Delete</button></td></tr>)}</tbody></table></div></div> : empty('No integrations are configured.')}</>
  }
  if (section === 'settings') {
    const settings = query.data as WorkspaceSettings
    return <><header className="page-title-row"><div><h1>Settings</h1><p>Workspace profile and membership information.</p></div></header><section className="panel p-6"><h2>{settings.name}</h2><p>Workspace slug: {settings.slug}</p><p>Plan: {settings.subscription?.plan ?? 'none'} ({settings.subscription?.status ?? 'inactive'})</p><h3>Members</h3>{settings.members.length ? <ul>{settings.members.map((member) => <li key={member.user.id}>{member.user.name} · {member.user.email} · {member.role}</li>)}</ul> : empty('No members yet.')}</section></>
  }
  return <><header className="page-title-row"><div><h1>{title}</h1></div></header>{empty('This page has not been connected to a workspace endpoint yet.')}</>
}
