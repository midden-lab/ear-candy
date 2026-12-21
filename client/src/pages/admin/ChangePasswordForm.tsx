import { useState } from 'react'
import { changePassword } from '../../api'

// Mirrors the server's rules (server/src/utils/adminPassword.ts).
const MIN_PASSWORD_LENGTH = 16
const MAX_PASSWORD_BYTES = 72

interface ChangePasswordFormProps {
  onChanged: () => void
}

/** Why the input can't be sent, or null if it can. */
function inputError(newPassword: string, confirmPassword: string): string | null {
  // Spread counts code points, so an emoji is one character, not two.
  if ([...newPassword].length < MIN_PASSWORD_LENGTH) {
    return `New password must be at least ${MIN_PASSWORD_LENGTH} characters`
  }
  if (new TextEncoder().encode(newPassword).length > MAX_PASSWORD_BYTES) {
    return `New password must be at most ${MAX_PASSWORD_BYTES} bytes`
  }
  if (newPassword !== confirmPassword) return 'New passwords do not match'
  return null
}

/** Admin form for changing the password; calls `onChanged` once it has changed. */
export default function ChangePasswordForm({ onChanged }: ChangePasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const invalid = inputError(newPassword, confirmPassword)
    setError(invalid)
    if (invalid !== null) return
    setLoading(true)
    try {
      await changePassword(currentPassword, newPassword)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the password')
      return
    } finally {
      setLoading(false)
    }
    onChanged()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 border-t border-zinc-200 dark:border-zinc-800 pt-4">
      <h3 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Change password</h3>
      <div>
        <label htmlFor="current_password" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Current password</label>
        <input id="current_password" type="password" autoComplete="current-password" value={currentPassword}
          onChange={e => setCurrentPassword(e.target.value)}
          className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
      </div>
      <div>
        <label htmlFor="new_password" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">New password</label>
        <input id="new_password" type="password" autoComplete="new-password" value={newPassword}
          onChange={e => setNewPassword(e.target.value)}
          className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
      </div>
      <div>
        <label htmlFor="confirm_password" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Confirm new password</label>
        <input id="confirm_password" type="password" autoComplete="new-password" value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)}
          className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="rounded bg-[var(--accent)] px-6 py-2 text-[var(--accent-contrast)] font-medium hover:opacity-90 disabled:opacity-50"
      >
        {loading ? 'Changing…' : 'Change password'}
      </button>
    </form>
  )
}
