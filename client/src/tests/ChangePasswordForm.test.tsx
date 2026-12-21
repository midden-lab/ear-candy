import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ChangePasswordForm from '../pages/admin/ChangePasswordForm'

const OLD = 'old-password-old-password'
const NEW = 'new-password-new-password'
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => Response.json({ ok: true }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllGlobals() })

async function submit(next: string, confirm = next, current = OLD) {
  const user = userEvent.setup()
  const onChanged = vi.fn()
  render(<ChangePasswordForm onChanged={onChanged} />)
  for (const [label, value] of [['Current password', current], ['New password', next], ['Confirm new password', confirm]]) {
    if (value) await user.type(screen.getByLabelText(label), value)
  }
  await user.click(screen.getByRole('button', { name: 'Change password' }))
  return { user, onChanged }
}

describe('ChangePasswordForm', () => {
  it('uses password inputs with autocomplete hints', () => {
    render(<ChangePasswordForm onChanged={() => {}} />)
    for (const [label, hint] of [['Current password', 'current-password'], ['New password', 'new-password'], ['Confirm new password', 'new-password']]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password')
      expect(screen.getByLabelText(label)).toHaveAttribute('autocomplete', hint)
    }
  })

  it('sends both passwords untrimmed and reports success', async () => {
    const spaced = `  ${NEW}  `
    const { onChanged } = await submit(spaced)
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/change-password', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ currentPassword: OLD, newPassword: spaced }),
    }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    ['an empty new password', '', '', 'New password must be at least 16 characters'],
    ['15 characters', 'a'.repeat(15), 'a'.repeat(15), 'New password must be at least 16 characters'],
    ['8 emoji', '😀'.repeat(8), '😀'.repeat(8), 'New password must be at least 16 characters'],
    ['73 bytes', 'a'.repeat(73), 'a'.repeat(73), 'New password must be at most 72 bytes'],
    ['37 two-byte characters', 'é'.repeat(37), 'é'.repeat(37), 'New password must be at most 72 bytes'],
    ['short and mismatched', 'short', 'other', 'New password must be at least 16 characters'],
    ['mismatched', NEW, `${NEW}x`, 'New passwords do not match'],
  ])('rejects %s without sending', async (_name, next, confirm, message) => {
    const { onChanged } = await submit(next, confirm)
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it.each([
    ['16 characters', 'a'.repeat(16)],
    ['72 bytes', 'é'.repeat(36)],
  ])('accepts %s', async (_name, next) => {
    const { onChanged } = await submit(next)
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it.each([
    ['the server error', () => Response.json({ error: 'Current password is incorrect' }, { status: 403 }), 'Current password is incorrect'],
    ['an expired session', () => Response.json({ error: 'Unauthorized' }, { status: 401 }), 'Your session has expired. Sign in again.'],
    ['a non-JSON response', () => new Response('<html>', { status: 502 }), 'Could not change the password'],
    ['a response with no error string', () => Response.json(null, { status: 500 }), 'Could not change the password'],
  ])('shows %s', async (_name, reply, message) => {
    fetchMock.mockImplementation(async () => reply())
    const { onChanged } = await submit(NEW)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('shows the fallback when the request never completes', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await submit(NEW)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not change the password')
  })

  it('disables the button while waiting and clears an earlier error', async () => {
    const { user } = await submit(NEW, `${NEW}x`)
    fetchMock.mockReturnValue(new Promise<Response>(() => {}))
    await user.clear(screen.getByLabelText('Confirm new password'))
    await user.type(screen.getByLabelText('Confirm new password'), NEW)
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByRole('button', { name: 'Changing…' })).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
