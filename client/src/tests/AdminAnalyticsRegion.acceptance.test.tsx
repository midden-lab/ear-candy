// Acceptance tests for issue #160 (region panel), revision 2, written by the
// orchestrator before the build. Builders must make these pass and must not
// edit this file.
import { render, screen, waitFor, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import AdminAnalytics from '../pages/admin/AdminAnalytics'
import * as api from '../api'

vi.mock('../api', () => ({
  getAnalyticsOverview: vi.fn(),
  getAnalyticsEpisodeStats: vi.fn(),
  getAnalyticsBreakdowns: vi.fn(),
}))

const overview = {
  totalPageViews: 5, totalPlayStarts: 1, totalPlayCompletes: 0,
  uniqueSessions: 3, newSessions: 2, returningSessions: 1,
  timeseries: [{ date: '2026-12-01', page_views: 5, play_starts: 1 }],
}

function breakdowns(regions: { key: string; count: number }[]) {
  return {
    countries: [{ key: 'US', count: 4 }, { key: 'CA', count: 1 }],
    regions,
    devices: [{ key: 'desktop', count: 5 }],
    browsers: [{ key: 'Chrome', count: 5 }],
    os: [{ key: 'macOS', count: 5 }],
    referrers: [],
  }
}

function mock(regions: { key: string; count: number }[]) {
  vi.mocked(api.getAnalyticsOverview).mockResolvedValue(overview as never)
  vi.mocked(api.getAnalyticsEpisodeStats).mockResolvedValue([] as never)
  vi.mocked(api.getAnalyticsBreakdowns).mockResolvedValue(breakdowns(regions) as never)
}

function section(title: string): HTMLElement {
  const heading = screen.getByText(title, { selector: 'h1,h2,h3,h4,h5,h6' })
  const box = heading.parentElement
  if (!box) throw new Error(`no container for ${title}`)
  return box
}

describe('AdminAnalytics region panel', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows a Regions breakdown with each region and its count', async () => {
    mock([{ key: 'US / California', count: 3 }, { key: 'CA / Ontario', count: 1 }])
    render(<AdminAnalytics />)
    await waitFor(() => expect(screen.getByText('Regions', { selector: 'h1,h2,h3,h4,h5,h6' })).toBeInTheDocument())
    const regions = section('Regions')
    expect(within(regions).getByText('US / California')).toBeInTheDocument()
    expect(within(regions).getByText('CA / Ontario')).toBeInTheDocument()
    expect(within(regions).getByText('3')).toBeInTheDocument()
  })

  it('places Regions directly after Countries', async () => {
    mock([{ key: 'US / California', count: 3 }])
    render(<AdminAnalytics />)
    await waitFor(() => expect(screen.getByText('Regions', { selector: 'h1,h2,h3,h4,h5,h6' })).toBeInTheDocument())
    const titles = screen.getAllByRole('heading').map(h => h.textContent?.trim())
    const c = titles.indexOf('Countries')
    expect(c).toBeGreaterThanOrEqual(0)
    expect(titles[c + 1]).toBe('Regions')
  })

  it('renders the Regions panel without rows when there is no region data', async () => {
    mock([])
    render(<AdminAnalytics />)
    await waitFor(() => expect(screen.getByText('Regions', { selector: 'h1,h2,h3,h4,h5,h6' })).toBeInTheDocument())
    expect(within(section('Regions')).queryByText('US / California')).not.toBeInTheDocument()
  })
})
