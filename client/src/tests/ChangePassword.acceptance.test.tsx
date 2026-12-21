// Acceptance tests (issue #21): the change-password form, from the Settings page back to the login page.
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const OLD = 'old-password-old-password'
const NEW = 'new-password-new-password'
const SETTINGS = {
  podcast_name: 'My Pod', tagline: '', description: '', cover_art_path: null, favicon_path: null, browser_tab_title: null,
  accent_color: '#5a3ef5', analytics_enabled: false, track_returning_listeners: false, excluded_analytics_ips: null,
}
let changeReply: () => Response
const sent: unknown[] = []

beforeEach(() => {
  sent.length = 0
  changeReply = () => Response.json({ ok: true })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/admin/change-password')) { sent.push(JSON.parse(String(init?.body))); return changeReply() }
    if (url.includes('/api/admin/session')) return Response.json({ authenticated: true })
    if (url.includes('settings')) return Response.json(SETTINGS)
    return Response.json([])
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

async function openForm() {
  const user = userEvent.setup()
  render(<App />)
  await user.click((await screen.findAllByRole('button', { name: /admin/i }))[0])
  await user.click(await screen.findByRole('button', { name: 'Settings' }))
  await screen.findByLabelText('Current password')
  return user
}
async function fill(user: ReturnType<typeof userEvent.setup>, current: string, next: string, confirm: string) {
  await user.type(screen.getByLabelText('Current password'), current)
  await user.type(screen.getByLabelText('New password'), next)
  await user.type(screen.getByLabelText('Confirm new password'), confirm)
  await user.click(screen.getByRole('button', { name: 'Change password' }))
}

describe('change password', () => {
  it('sends the change and returns to login with a notice', async () => {
    const user = await openForm()
    await fill(user, OLD, NEW, NEW)
    expect(await screen.findByRole('heading', { name: /admin login/i })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Password changed. Sign in with your new password.')
    expect(sent).toEqual([{ currentPassword: OLD, newPassword: NEW }])
  })

  it.each([
    ['short', 'short', 'New password must be at least 16 characters'],
    [NEW, `${NEW}x`, 'New passwords do not match'],
  ])('checks %j / %j before sending', async (next, confirm, message) => {
    const user = await openForm()
    await fill(user, OLD, next, confirm)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(sent).toEqual([])
  })

  it("shows the server's error and stays on the page", async () => {
    changeReply = () => Response.json({ error: 'Current password is incorrect' }, { status: 403 })
    const user = await openForm()
    await fill(user, 'wrong', NEW, NEW)
    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect')
    expect(screen.getByLabelText('Current password')).toBeInTheDocument()
  })
})
