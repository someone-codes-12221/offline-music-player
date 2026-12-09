import { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowLeft, CalendarDays, Clock3, Disc3, Headphones, Music2, Users,
} from 'lucide-react';
import { Artwork } from '../../components/common/Artwork';
import { loadAllTrackRecords } from '../../services/library/queries';
import { getAllQualifyingListeningHistory } from '../../services/library/database';
import type { LibraryTrack } from '../../types/library';
import type { PlaybackHistoryEntry } from '../../types/music';
import {
  buildMusicRankings,
  calculateListeningInsights,
  formatChartListeningDuration,
  formatListeningDuration,
  sortRankingItems,
  toDateInputValue,
  type InsightsDateRange,
  type InsightsMetric,
  type MusicRankingItem,
  type RankingCategory,
  type RankingSort,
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

const RANKING_TITLES: Record<RankingCategory, string> = {
  artists: 'Top Artists',
  tracks: 'Top Tracks',
  albums: 'Top Albums',
};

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

function formatPlayCount(value: number): string {
  return value.toLocaleString() + (value === 1 ? ' play' : ' plays');
}

interface RankingSectionProps {
  category: RankingCategory;
  items: MusicRankingItem[];
  sort: RankingSort;
  expanded: boolean;
  onSortChange: (sort: RankingSort) => void;
  onViewAll: () => void;
  onBack: () => void;
}

function RankingSection({
  category,
  items,
  sort,
  expanded,
  onSortChange,
  onViewAll,
  onBack,
}: RankingSectionProps) {
  const title = RANKING_TITLES[category];
  const entityLabel = category === 'artists' ? 'artists' : category === 'tracks' ? 'tracks' : 'albums';
  const visibleItems = expanded ? items : items.slice(0, 5);

  return (
    <section className={'insights-ranking-section' + (expanded ? ' is-expanded' : '')} aria-label={title}>
      <div className="insights-ranking-section__heading">
        <div>
          <span className="eyebrow">{expanded ? 'COMPLETE LIST' : 'YOUR MOST LISTENED'}</span>
          <h3>{title}</h3>
        </div>
        <div className="insights-ranking-sort" role="group" aria-label={'Sort ' + title + ' by'}>
          <button
            type="button"
            aria-pressed={sort === 'plays'}
            className={sort === 'plays' ? 'is-active' : ''}
            onClick={() => onSortChange('plays')}
          >
            Play Count
          </button>
          <button
            type="button"
            aria-pressed={sort === 'time'}
            className={sort === 'time' ? 'is-active' : ''}
            onClick={() => onSortChange('time')}
          >
            Listening Time
          </button>
        </div>
      </div>

      {expanded ? (
        <button className="insights-ranking-back" type="button" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" /> Back to rankings
        </button>
      ) : null}

      {visibleItems.length > 0 ? (
        <ol className="insights-ranking-list">
          {visibleItems.map((item, index) => (
            <li className="insights-ranking-row" key={item.key}>
              <span className="insights-ranking-row__position">{String(index + 1).padStart(2, '0')}</span>
              <Artwork
                artworkId={item.artworkId}
                alt={item.title + ' artwork'}
                className="insights-ranking-row__art"
              />
              <div className="insights-ranking-row__copy">
                <strong title={item.title}>{item.title}</strong>
                <span title={item.subtitle}>{item.subtitle}</span>
              </div>
              <div className="insights-ranking-row__stats">
                <strong>{formatPlayCount(item.playCount)}</strong>
                <span>{formatListeningDuration(item.listeningMs)}</span>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="insights-ranking-empty">
          <Music2 size={18} aria-hidden="true" />
          <span>No qualifying {entityLabel} in this period.</span>
        </div>
      )}

      {!expanded && items.length > 5 ? (
        <button
          className="insights-ranking-view-all"
          type="button"
          aria-expanded="false"
          onClick={onViewAll}
        >
          View all {items.length.toLocaleString()} {entityLabel}
          <span aria-hidden="true">→</span>
        </button>
      ) : null}
    </section>
  );
}

export function ListeningInsightsPage() {
  const [history, setHistory] = useState<PlaybackHistoryEntry[] | null>(null);
  const [libraryTracks, setLibraryTracks] = useState<LibraryTrack[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [range, setRange] = useState<InsightsDateRange>('all');
  const [metric, setMetric] = useState<InsightsMetric>('time');
  const [customStart, setCustomStart] = useState(() => localDateOffset(-6));
  const [customEnd, setCustomEnd] = useState(() => toDateInputValue(new Date()));
  const [now] = useState(() => new Date());
  const [rankingSorts, setRankingSorts] = useState<Record<RankingCategory, RankingSort>>({
    artists: 'plays',
    tracks: 'plays',
    albums: 'plays',
  });
  const [viewAllCategory, setViewAllCategory] = useState<RankingCategory | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getAllQualifyingListeningHistory(),
      loadAllTrackRecords().catch(() => [] as LibraryTrack[]),
    ])
      .then(([entries, tracks]) => {
        if (active) {
          setHistory(entries);
          setLibraryTracks(tracks);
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

  const rankings = useMemo(() => insights
    ? buildMusicRankings(insights.filteredHistory, libraryTracks)
    : { artists: [], tracks: [], albums: [] },
  [insights, libraryTracks]);

  const sortedRankings = useMemo(() => ({
    artists: sortRankingItems(rankings.artists, rankingSorts.artists),
    tracks: sortRankingItems(rankings.tracks, rankingSorts.tracks),
    albums: sortRankingItems(rankings.albums, rankingSorts.albums),
  }), [rankings, rankingSorts]);

  const updateRankingSort = (category: RankingCategory, sort: RankingSort) => {
    setRankingSorts((current) => ({ ...current, [category]: sort }));
  };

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

      {viewAllCategory ? (
        <div className="insights-rankings insights-rankings--expanded">
          <RankingSection
            category={viewAllCategory}
            items={sortedRankings[viewAllCategory]}
            sort={rankingSorts[viewAllCategory]}
            expanded
            onSortChange={(sort) => updateRankingSort(viewAllCategory, sort)}
            onViewAll={() => undefined}
            onBack={() => setViewAllCategory(null)}
          />
        </div>
      ) : (
        <section className="insights-rankings" aria-label="Music rankings">
          <div className="insights-rankings__intro">
            <span className="eyebrow">YOUR LISTENING, RANKED</span>
            <h2>Favourites by the numbers.</h2>
            <p>Ranked from qualifying sessions in the selected period.</p>
          </div>
          <RankingSection
            category="artists"
            items={sortedRankings.artists}
            sort={rankingSorts.artists}
            expanded={false}
            onSortChange={(sort) => updateRankingSort('artists', sort)}
            onViewAll={() => setViewAllCategory('artists')}
            onBack={() => setViewAllCategory(null)}
          />
          <RankingSection
            category="tracks"
            items={sortedRankings.tracks}
            sort={rankingSorts.tracks}
            expanded={false}
            onSortChange={(sort) => updateRankingSort('tracks', sort)}
            onViewAll={() => setViewAllCategory('tracks')}
            onBack={() => setViewAllCategory(null)}
          />
          <RankingSection
            category="albums"
            items={sortedRankings.albums}
            sort={rankingSorts.albums}
            expanded={false}
            onSortChange={(sort) => updateRankingSort('albums', sort)}
            onViewAll={() => setViewAllCategory('albums')}
            onBack={() => setViewAllCategory(null)}
          />
        </section>
      )}

      <footer className="insights-footnote">
        <span className="insights-footnote__dot" aria-hidden="true" />
        <p>Built from qualifying listening sessions stored on this device. Nothing is sent to a server.</p>
      </footer>
    </div>
  );
}
