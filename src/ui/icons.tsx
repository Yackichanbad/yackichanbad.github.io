import type { ReactNode } from 'react'

/** Original icons, drawn on a 24 by 24 grid. */
const CONTROLS = {
  undo: 'M9 7L5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2',
  redo: 'M15 7l4 4-4 4M19 11h-9a5 5 0 0 0 0 10h2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  start: 'M6 6v12M18 6l-8 6 8 6z',
  play: 'M8 5.5l11 6.5-11 6.5z',
  pause: 'M8 6v12M16 6v12',
  record: 'M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z',
  loop: 'M7 7h8a5 5 0 0 1 0 10H9a5 5 0 0 1-4.5-7M9 4L6 7l3 3',
  metronome: 'M9 4h6l3 16H6zM12 15l6-9',
  file: 'M7 3h7l4 4v14H7zM14 3v4h4',
  folder: 'M3 6h6l2 2.5h10V19H3z',
  plus: 'M12 5v14M5 12h14',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
} as const

export type IconName = keyof typeof CONTROLS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={CONTROLS[name]} />
    </svg>
  )
}

/** The logo's vocabulary: rounded rectangles. */
const blocks = (...list: [x: number, y: number, width: number, height: number][]) =>
  list.map(([x, y, width, height]) => <rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} rx="1.6" />)

export const TRACK_ICONS = {
  voice: {
    label: 'Voice',
    words: /voice|vocal|vox|sing|lead|take|rap/i,
    line: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
    blocks: blocks([8.5, 2, 7, 12], [3, 8, 3.5, 8], [17.5, 8, 3.5, 8], [7, 18, 10, 3.5]),
    solid: (
      <>
        <rect x="8" y="2" width="8" height="12.5" rx="4" />
        <path className="line" d="M5 11a7 7 0 0 0 14 0M12 18v3.5" />
      </>
    ),
  },
  choir: {
    label: 'Choir',
    words: /choir|backing|harmon|ooh|aah/i,
    line: 'M8 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM16 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 19c0-5 10-5 10 0M14 15c4-1 7 1 7 4',
    blocks: blocks([2, 9, 5.5, 11], [9.25, 4, 5.5, 16], [16.5, 9, 5.5, 11]),
    solid: (
      <>
        <circle cx="8.5" cy="8" r="3.8" />
        <path d="M2 19.5a6.5 6.5 0 0 1 13 0z" />
        <circle cx="17" cy="9.5" r="2.9" />
        <path d="M16.8 19.5H22a5.2 5.2 0 0 0-6.6-5 8 8 0 0 1 1.4 5z" />
      </>
    ),
  },
  drums: {
    label: 'Drums',
    words: /drum|kick|snare|perc|kit|hat|cymbal|shaker/i,
    line: 'M4 9c0-2 16-2 16 0v7c0 2.5-16 2.5-16 0zM4 9c0 2 16 2 16 0M7 3l4 4M18 3l-4 4',
    blocks: blocks([2.5, 5, 19, 5], [2.5, 12, 8.7, 8], [12.8, 12, 8.7, 8]),
    solid: (
      <>
        <ellipse cx="12" cy="9.5" rx="9" ry="3" />
        <path d="M3 12.4v5c0 1.9 4 3.4 9 3.4s9-1.5 9-3.4v-5c-1.8 1.5-5.2 2.3-9 2.3s-7.2-.8-9-2.3z" />
        <path className="line" d="M4 2.5l5 4.5M20 2.5l-5 4.5" />
      </>
    ),
  },
  beat: {
    label: 'Beat',
    words: /beat|loop|machine/i,
    line: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    blocks: blocks([3, 3, 8, 8], [13, 13, 8, 8], [14.5, 4.5, 5, 5], [4.5, 14.5, 5, 5]),
    solid: (
      <>
        <rect x="3" y="3" width="8" height="8" rx="2.5" />
        <rect x="13" y="3" width="8" height="8" rx="2.5" opacity=".45" />
        <rect x="3" y="13" width="8" height="8" rx="2.5" opacity=".45" />
        <rect x="13" y="13" width="8" height="8" rx="2.5" />
      </>
    ),
  },
  bass: {
    label: 'Bass',
    words: /bass|sub/i,
    line: 'M3 14c3-8 6-8 9 0s6 8 9 0',
    blocks: blocks([2.5, 12.5, 19, 7.5], [2.5, 5, 8, 5.5]),
    solid: <path fillRule="evenodd" d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm0 4.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z" />,
  },
  guitar: {
    label: 'Guitar',
    words: /guitar|pick|strum|acoustic/i,
    line: 'M7 4v16M12 4v16M17 4v16M4 9h16',
    blocks: blocks([3, 3, 3.5, 18], [10.25, 3, 3.5, 18], [17.5, 3, 3.5, 18]),
    solid: <path d="M12 21.5c-1.2 0-2.3-1-3.3-2.5C6.2 15.5 3 10.5 3 7.3 3 4 7 2.8 12 2.8s9 1.2 9 4.5c0 3.2-3.2 8.2-5.7 11.7-1 1.5-2.1 2.5-3.3 2.5z" />,
  },
  keys: {
    label: 'Keys',
    words: /key|piano|organ|pad|rhodes/i,
    line: 'M4 5h16v14H4zM9 5v8M15 5v8',
    blocks: blocks([2.5, 4, 5.5, 16], [9.25, 4, 5.5, 9], [16, 4, 5.5, 16]),
    solid: <path fillRule="evenodd" d="M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4zM7.3 4v8.5h2.9V4zM13.8 4v8.5h2.9V4zM8.2 14.5h1.1V20H8.2zM14.7 14.5h1.1V20h-1.1z" />,
  },
  synth: {
    label: 'Synth',
    words: /synth|arp|pluck|electro/i,
    line: 'M3 17V7l6 10V7l6 10V7l6 10',
    blocks: blocks([2.5, 13, 5.5, 7.5], [9.25, 8, 5.5, 7.5], [16, 3, 5.5, 7.5]),
    solid: (
      <>
        <path className="line" d="M5 3v18M12 3v18M19 3v18" />
        <circle cx="5" cy="15" r="3" />
        <circle cx="12" cy="8" r="3" />
        <circle cx="19" cy="13" r="3" />
      </>
    ),
  },
  strings: {
    label: 'Strings',
    words: /string|violin|cello|orchestra/i,
    line: 'M4 20C4 11 11 4 20 4M8.5 20.5c0-6.5 5.5-12 12-12M13 21c0-4.5 3.5-8 8-8',
    blocks: blocks([3, 3, 18, 3.5], [3, 10.25, 13, 3.5], [3, 17.5, 8, 3.5]),
    solid: <path className="line" d="M4 20C4 11 11 4 20 4M8.5 20.5C8.5 14 14 8.5 20.5 8.5M13 21c0-4.5 3.5-8 8-8" />,
  },
  audio: {
    label: 'Audio',
    words: /./,
    line: 'M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4',
    blocks: blocks([2, 9, 4, 6], [7.3, 4, 4, 16], [12.6, 7, 4, 10], [18, 2, 4, 20]),
    solid: blocks([2.5, 9, 3, 6], [6.5, 5, 3, 14], [10.5, 8, 3, 8], [14.5, 3, 3, 18], [18.5, 8, 3, 8]),
  },
} satisfies Record<string, { label: string; words: RegExp; line: string; solid: ReactNode; blocks: ReactNode }>

export type TrackIconName = keyof typeof TRACK_ICONS

/** The icon somebody picked, or a guess from the name of the track. */
export function trackIcon({ name, icon }: { name: string; icon?: string }): TrackIconName {
  if (icon && Object.hasOwn(TRACK_ICONS, icon)) return icon as TrackIconName
  return (Object.keys(TRACK_ICONS) as TrackIconName[]).find((key) => TRACK_ICONS[key].words.test(name)) ?? 'audio'
}

export const ICON_STYLES = { solid: 'Solid', line: 'Line', blocks: 'Blocks', dots: 'Dots' } as const
export type IconStyle = keyof typeof ICON_STYLES

export function TrackIcon({ name, style }: { name: TrackIconName; style: IconStyle }) {
  const { line, solid, blocks } = TRACK_ICONS[name]
  return (
    <svg className={style === 'line' ? 'icon' : 'icon solid'} viewBox="0 0 24 24" aria-hidden="true">
      {style === 'line' ? <path d={line} /> : style === 'solid' ? solid : style === 'blocks' ? blocks : <circle cx="12" cy="12" r="5" />}
    </svg>
  )
}
