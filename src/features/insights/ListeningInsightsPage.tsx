import { useEffect, useMemo, useState } from 'react';
import { Activity, CalendarDays, Clock3, Disc3, Headphones, Music2, Users } from 'lucide-react';
import type { PlaybackHistoryEntry } from '../../types/music';
import { getAllQualifyingListeningHistory } from '../../services/library/database';
import {
  calculateListeningInsights,
  formatChartListeningDuration,
  formatListeningDuration,
  toDateInputValue,
  type InsightsDateRange,
  type InsightsMetric,
} from './insights';
import './insights.css';

const DATE_FILTERS: Array<{ id: InsightsDateRange; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'year', label: 'This Year' },
  { id: 'custom', label: 'Custom Range' },
];

function localDateOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDateInputValue(date);
}

function formatDateRange(start: string, end: string): string {
  if (!start || !end) return 'Select both dates';
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
  const first = new Date(start + 'T00:00:00');
  const last = new Date(end + 'T00:00:00');
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime())) return 'Select valid dates';
  return first.toLocaleDateString(undefined, options) + ' — ' + last.toLocaleDateString(undefined, options);
}

export function ListeningInsightsPage() {
  const [history, setHistory] = useState<PlaybackHistoryEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [range, setRange] = useState<InsightsDateRange>('all');
  const [metric, setMetric] = useState<InsightsMetric>('time');
  const [customStart, setCustomStart] = useState(() => localDateOffset(-6));
  const [customEnd, setCustomEnd] = useState(() => toDateInputValue(new Date()));
  const [now] = useState(() => new Date());

  useEffect(() => {
    let active = true;
    void getAllQualifyingListeningHistory()
      .then((entries) => {
        if (active) {
          setHistory(entries);
          setLoadFailed(false);
        }
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => { active = false; };
  }, []);

  const insights = useMemo(() => history === null
    ? null
    : calculateListeningInsights(history, range, now, { start: customStart, end: customEnd }),
  [history, range, now, customStart, customEnd]);

  const chartValues = insights?.chartBuckets.map((bucket) => metric === 'time'
    ? bucket.listeningMs
    : bucket.tracksPlayed) ?? [];
  const chartMaximum = Math.max(0, ...chartValues);
  const chartHasActivity = chartValues.some((value) => value > 0);

  const statistics = [
    {
      id: 'time',
      label: 'Listening Time',
      value: insights ? formatListeningDuration(insights.listeningTimeMs) : '—',
      detail: 'Qualifying time on the player',
      icon: Clock3,
    },
    {
      id: 'tracks',
      label: 'Tracks Played',
      value: insights ? insights.tracksPlayed.toLocaleString() : '—',
      detail: 'Qualified listening sessions',
      icon: Headphones,
    },
    {
      id: 'artists',
      label: 'Artists Played',
      value: insights ? insights.artistsPlayed.toLocaleString() : '—',
      detail: 'Unique artists in your history',
      icon: Users,
    },
    {
      id: 'albums',
      label: 'Albums Played',
      value: insights ? insights.albumsPlayed.toLocaleString() : '—',
      detail: 'Unique albums in your history',
      icon: Disc3,
    },
  ];

  return (
    <div className="page insights-page" aria-busy={history === null && !loadFailed}>
      <header className="insights-intro">
        <div className="insights-intro__topline">
          <span className="eyebrow">YOUR LISTENING / IN NUMBERS</span>
          <span className="insights-intro__mark"><Activity size={16} aria-hidden="true" /> LOCAL DATA</span>
        </div>
        <h1>Listening, <em>over time.</em></h1>
        <p>A closer look at the music that has been part of your days.</p>
      </header>

      <section className="insights-overview" aria-label="Listening overview">
        {statistics.map((stat) => {
          const Icon = stat.icon;
          return (
            <article className="insights-stat" key={stat.id}>
              <div className="insights-stat__heading">
                <span>{stat.label}</span>
                <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
              </div>
              <strong>{stat.value}</strong>
              <small>{stat.detail}</small>
            </article>
          );
        })}
      </section>

      <section className="insights-activity" aria-labelledby="insights-activity-title">
        <div className="insights-section-heading">
          <div>
            <span className="eyebrow">THE LISTENING RHYTHM</span>
            <h2 id="insights-activity-title">Activity</h2>
          </div>
          <span className="insights-section-heading__icon" aria-hidden="true"><CalendarDays size={17} /></span>
        </div>

        <div className="insights-date-filters" role="group" aria-label="Date range">
          {DATE_FILTERS.map((filter) => (
            <button
              key={filter.id}
              className={'insights-filter' + (range === filter.id ? ' is-active' : '')}
              type="button"
              aria-pressed={range === filter.id}
              onClick={() => setRange(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        {range === 'custom' ? (
          <div className="insights-custom-range">
            <label>
              <span>FROM</span>
              <input
                aria-label="Start date"
                type="date"
                value={customStart}
                max={customEnd || undefined}
                onChange={(event) => setCustomStart(event.target.value)}
              />
            </label>
            <span className="insights-custom-range__separator" aria-hidden="true">—</span>
            <label>
              <span>TO</span>
              <input
                aria-label="End date"
                type="date"
                value={customEnd}
                min={customStart || undefined}
                onChange={(event) => setCustomEnd(event.target.value)}
              />
            </label>
          </div>
        ) : null}

        <div className="insights-chart-heading">
          <div>
            <span className="eyebrow">LISTENING ACTIVITY</span>
            <p>{range === 'custom'
              ? formatDateRange(customStart, customEnd)
              : DATE_FILTERS.find((filter) => filter.id === range)?.label}</p>
          </div>
          <div className="insights-metric-switch" role="group" aria-label="Chart metric">
            <button
              type="button"
              aria-pressed={metric === 'time'}
              className={metric === 'time' ? 'is-active' : ''}
              onClick={() => setMetric('time')}
            >
              Time
            </button>
            <button
              type="button"
              aria-pressed={metric === 'tracks'}
              className={metric === 'tracks' ? 'is-active' : ''}
              onClick={() => setMetric('tracks')}
            >
              Tracks
            </button>
          </div>
        </div>

        <div className="insights-chart">
          {loadFailed ? (
            <div className="insights-chart__empty">
              <Music2 size={22} aria-hidden="true" />
              <strong>Listening history is unavailable</strong>
              <p>Your local history could not be read. Your playback library has not been changed.</p>
            </div>
          ) : history === null ? (
            <div className="insights-chart__empty" role="status">Gathering your listening history…</div>
          ) : !insights?.hasValidRange ? (
            <div className="insights-chart__empty">
              <CalendarDays size={22} aria-hidden="true" />
              <strong>Choose a valid date range</strong>
              <p>The end date must be the same as or later than the start date.</p>
            </div>
          ) : !chartHasActivity ? (
            <div className="insights-chart__empty">
              <Music2 size={22} aria-hidden="true" />
              <strong>No listening in this period yet</strong>
              <p>Once a track reaches its listening threshold, your activity will appear here.</p>
            </div>
          ) : (
            <>
              <div className="insights-chart__legend">
                <span><i aria-hidden="true" /> {metric === 'time' ? 'Minutes listened' : 'Qualified plays'}</span>
                <strong>{metric === 'time'
                  ? formatChartListeningDuration(chartMaximum)
                  : chartMaximum.toLocaleString() + (chartMaximum === 1 ? ' play' : ' plays')}</strong>
              </div>
              <div
                className="insights-chart__plot"
                role="img"
                aria-label={metric === 'time' ? 'Listening time by period' : 'Qualified track plays by period'}
                style={{ gridTemplateColumns: 'repeat(' + (insights.chartBuckets.length || 1) + ', minmax(0, 1fr))' }}
              >
                {insights.chartBuckets.map((bucket, index) => {
                  const value = metric === 'time' ? bucket.listeningMs : bucket.tracksPlayed;
                  const height = chartMaximum > 0 && value > 0
                    ? Math.max(5, (value / chartMaximum) * 100)
                    : 0;
                  const showLabel = insights.chartBuckets.length <= 12
                    || index === 0
                    || index === insights.chartBuckets.length - 1
                    || index % Math.ceil(insights.chartBuckets.length / 6) === 0;
                  const tooltip = metric === 'time'
                    ? bucket.label + ': ' + formatChartListeningDuration(value)
                    : bucket.label + ': ' + value + (value === 1 ? ' track' : ' tracks');
                  return (
                    <div className="insights-chart__column" key={bucket.key} title={tooltip}>
                      <div className="insights-chart__bar-area">
                        <span
                          className={'insights-chart__bar' + (value === 0 ? ' is-empty' : '')}
                          style={{ height: height + '%' }}
                        />
                      </div>
                      <small>{showLabel ? bucket.label : ''}</small>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>

      <footer className="insights-footnote">
        <span className="insights-footnote__dot" aria-hidden="true" />
        <p>Built from qualifying listening sessions stored on this device. Nothing is sent to a server.</p>
      </footer>
    </div>
  );
}
