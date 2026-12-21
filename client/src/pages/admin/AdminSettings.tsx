import { useState, useEffect } from 'react'
import { getAdminSettings, updateSettings, uploadFavicon, getMyIp } from '../../api'
import ChangePasswordForm from './ChangePasswordForm'

interface AdminSettingsProps {
  onPasswordChanged?: () => void
}

export default function AdminSettings({ onPasswordChanged }: AdminSettingsProps) {
  const [podcastName, setPodcastName] = useState('')
  const [browserTabTitle, setBrowserTabTitle] = useState('')
  const [tagline, setTagline] = useState('')
  const [description, setDescription] = useState('')
  const [accentColor, setAccentColor] = useState('#000000')
  const [faviconPath, setFaviconPath] = useState<string | null>(null)
  const [faviconUploading, setFaviconUploading] = useState(false)
  const [faviconUploadError, setFaviconUploadError] = useState('')
  const [analyticsEnabled, setAnalyticsEnabled] = useState(true)
  const [trackReturningListeners, setTrackReturningListeners] = useState(true)
  const [excludedIps, setExcludedIps] = useState('')
  const [myIpError, setMyIpError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    getAdminSettings().then(s => {
      setPodcastName(s.podcast_name)
      setBrowserTabTitle(s.browser_tab_title ?? '')
      setTagline(s.tagline)
      setDescription(s.description)
      setAccentColor(s.accent_color)
      setFaviconPath(s.favicon_path)
      setAnalyticsEnabled(s.analytics_enabled)
      setTrackReturningListeners(s.track_returning_listeners)
      setExcludedIps(s.excluded_analytics_ips ?? '')
    })
  }, [])

  async function handleAddMyIp() {
    setMyIpError('')
    try {
      const { ip } = await getMyIp()
      const current = excludedIps.split(',').map(s => s.trim()).filter(Boolean)
      if (!current.includes(ip)) {
        setExcludedIps([...current, ip].join(', '))
      }
    } catch (err) {
      setMyIpError(err instanceof Error ? err.message : 'Could not detect your IP')
    }
  }

  async function handleFaviconChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFaviconUploading(true)
    setFaviconUploadError('')
    try {
      const result = await uploadFavicon(file)
      setFaviconPath(result.path)
    } catch (err) {
      setFaviconUploadError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setFaviconUploading(false)
    }
  }

  function handleRemoveFavicon() {
    setFaviconPath(null)
    setFaviconUploadError('')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setSaved(false)
    try {
      await updateSettings({
        podcast_name: podcastName,
        browser_tab_title: browserTabTitle.trim() === '' ? null : browserTabTitle,
        tagline,
        description,
        accent_color: accentColor,
        favicon_path: faviconPath,
        analytics_enabled: analyticsEnabled,
        track_returning_listeners: trackReturningListeners,
        excluded_analytics_ips: excludedIps.trim() === '' ? null : excludedIps.trim(),
      })
      setSaved(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <h2 className="text-xl font-bold">Settings</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="podcast_name" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Podcast Name</label>
          <input id="podcast_name" type="text" value={podcastName}
            onChange={e => setPodcastName(e.target.value)}
            className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
        </div>
        <div className="ml-4 border-l border-zinc-200 dark:border-zinc-800 pl-4">
          <label htmlFor="browser_tab_title" className="block text-xs font-normal text-zinc-400 dark:text-zinc-500 mb-1">Browser Tab Title</label>
          <input id="browser_tab_title" type="text" value={browserTabTitle}
            onChange={e => setBrowserTabTitle(e.target.value)}
            placeholder={podcastName || 'Defaults to Podcast Name'}
            className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
          <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
            Shown in the browser tab. Defaults to your Podcast Name — set this only if you want something shorter or different (e.g. a business name instead of the podcast title). Keep it short — tabs truncate long titles.
          </p>
        </div>
        <div>
          <label htmlFor="tagline" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Tagline</label>
          <input id="tagline" type="text" value={tagline}
            onChange={e => setTagline(e.target.value)}
            className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
        </div>
        <div>
          <label htmlFor="description" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Description</label>
          <textarea id="description" rows={4} value={description}
            onChange={e => setDescription(e.target.value)}
            className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
        </div>
        <div>
          <label htmlFor="accent_color" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Accent Color</label>
          <input id="accent_color" type="color" value={accentColor}
            onChange={e => setAccentColor(e.target.value)}
            className="h-10 w-20 rounded bg-zinc-100 dark:bg-zinc-800 cursor-pointer" />
        </div>
        <div>
          <label className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1" htmlFor="favicon">Favicon</label>
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
              {faviconPath && (
                <img src={faviconPath} alt="Favicon preview" className="h-full w-full object-cover" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <input id="favicon" type="file" accept="image/png,image/x-icon,image/vnd.microsoft.icon,.ico" onChange={e => void handleFaviconChange(e)}
                className="w-full rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
              {faviconUploading && <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Uploading...</p>}
              {faviconUploadError && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{faviconUploadError}</p>}
              {faviconPath && !faviconUploading && (
                <button type="button" onClick={handleRemoveFavicon} className="text-sm text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 mt-1">
                  Remove favicon
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="space-y-3 border-t border-zinc-200 dark:border-zinc-800 pt-4">
          <h3 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Analytics</h3>
          <div>
            <label htmlFor="analytics_enabled" className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
              <input id="analytics_enabled" type="checkbox" checked={analyticsEnabled}
                onChange={e => setAnalyticsEnabled(e.target.checked)}
                className="rounded" />
              Enable analytics
            </label>
            <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1 ml-6">
              Tracks page views and episode plays/completions. Data is stored locally in your own database and never sent to a third party.
            </p>
          </div>
          <div>
            <label htmlFor="track_returning_listeners" className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
              <input id="track_returning_listeners" type="checkbox" checked={trackReturningListeners}
                onChange={e => setTrackReturningListeners(e.target.checked)}
                className="rounded" />
              Track returning listeners
            </label>
            <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1 ml-6">
              Uses a persistent, random, non-identifying id stored in the listener&apos;s own browser to distinguish new visits from returning ones in the dashboard. When off, a fresh id is used per visit instead.
            </p>
          </div>
          <div>
            <label htmlFor="excluded_analytics_ips" className="block text-sm text-zinc-500 dark:text-zinc-400 mb-1">Excluded IPs</label>
            <div className="flex gap-2">
              <input id="excluded_analytics_ips" type="text" value={excludedIps}
                onChange={e => setExcludedIps(e.target.value)}
                placeholder="e.g. 203.0.113.5, 198.51.100.9"
                className="flex-1 rounded bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-zinc-900 dark:text-zinc-100" />
              <button type="button" onClick={() => void handleAddMyIp()}
                className="shrink-0 rounded bg-zinc-200 dark:bg-zinc-700 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-600">
                Add my current IP
              </button>
            </div>
            {myIpError && <p className="text-sm text-red-600 dark:text-red-400 mt-1">{myIpError}</p>}
            <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
              Comma-separated IP addresses excluded from all analytics events (page views and playback) — useful for keeping your own visits out of the dashboard.
            </p>
          </div>
        </div>
        {saved && (
          <p role="status" className="text-sm text-green-600 dark:text-green-400">Settings saved!</p>
        )}
        <button
          type="submit"
          disabled={loading}
          className="rounded bg-[var(--accent)] px-6 py-2 text-[var(--accent-contrast)] font-medium hover:opacity-90 disabled:opacity-50"
        >
          {loading ? 'Saving…' : 'Save'}
        </button>
      </form>
      <ChangePasswordForm onChanged={() => onPasswordChanged?.()} />
    </div>
  )
}
