'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { AlertTriangle, Headphones } from 'lucide-react'
import { apiRequest, ApiError } from '@/lib/api-client'

type AuthValues = { name?: string; workspaceName?: string; email: string; password?: string }

export default function AuthPage({ type }: { type: string }) {
  const registering = type === 'register'
  const reset = type === 'forgot-password'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()
  const schema = z.object({ name: z.string().optional(), workspaceName: z.string().optional(), email: z.email(), password: z.string().max(128).optional() }).superRefine((values, context) => {
    if (registering && (values.name?.trim().length ?? 0) < 2) context.addIssue({ code: 'custom', path: ['name'], message: 'Enter at least 2 characters.' })
    if (registering && (values.workspaceName?.trim().length ?? 0) < 2) context.addIssue({ code: 'custom', path: ['workspaceName'], message: 'Enter at least 2 characters.' })
    const password = values.password ?? ''
    if (!reset && !password) context.addIssue({ code: 'custom', path: ['password'], message: 'Enter your password.' })
    if (registering && (password.length < 12 || password.length > 128)) context.addIssue({ code: 'custom', path: ['password'], message: 'Use 12–128 characters.' })
  })
  const { register, handleSubmit, formState: { errors } } = useForm<AuthValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', workspaceName: '', email: '', password: '' },
  })

  async function submit(values: AuthValues) {
    if (reset) {
      setError('Password reset is not enabled yet. Contact your workspace administrator.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const path = registering ? '/auth/register' : '/auth/login'
      const payload = registering ? { ...values, password: values.password ?? '' } : { email: values.email, password: values.password ?? '' }
      await apiRequest(path, { method: 'POST', body: JSON.stringify(payload) })
      router.push('/dashboard')
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Unable to reach the SupportAI API. Check that the API and database are running.')
    } finally {
      setBusy(false)
    }
  }

  const title = registering ? 'Create your account' : reset ? 'Reset your password' : 'Welcome back'
  return <div className="auth-layout">
    <div className="auth-brand"><Link href="/login" className="brand"><span className="brand-mark"><Headphones size={20} /></span><span>Support<span>AI</span></span></Link><div className="auth-quote"><h2>Support that feels<br />like your best people.</h2><p>Sign in to manage your workspace and customer conversations.</p></div><small>SupportAI</small></div>
    <div className="auth-form-side"><form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
      <h1>{title}</h1><p>{registering ? 'Create your workspace to get started.' : reset ? 'Password recovery is currently managed by your administrator.' : 'Enter your details to sign in to your workspace.'}</p>
      {registering && <><label className="field-label">Your name<input autoComplete="name" {...register('name')} aria-invalid={Boolean(errors.name)} />{errors.name && <small role="alert">{errors.name.message}</small>}</label><label className="field-label">Workspace name<input autoComplete="organization" {...register('workspaceName')} aria-invalid={Boolean(errors.workspaceName)} />{errors.workspaceName && <small role="alert">{errors.workspaceName.message}</small>}</label></>}
      <label className="field-label">Work email<input type="email" autoComplete="email" {...register('email')} aria-invalid={Boolean(errors.email)} />{errors.email && <small role="alert">Enter a valid email address.</small>}</label>
      {!reset && <label className="field-label">Password<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} {...register('password')} aria-invalid={Boolean(errors.password)} />{errors.password && <small role="alert">{registering ? 'Use 12–128 characters.' : 'Enter your password.'}</small>}</label>}
      {error && <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" role="alert"><AlertTriangle size={18} aria-hidden="true" />{error}</div>}
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : reset ? 'Request reset' : registering ? 'Create account' : 'Sign in'}</button>
      <div className="auth-switch">{registering ? <>Already have an account? <Link href="/login">Sign in</Link></> : <>New to SupportAI? <Link href="/register">Create an account</Link></>}</div>
    </form></div>
  </div>
}
